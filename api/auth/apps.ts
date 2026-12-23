import * as z from 'zod';
import type { BetterAuthPlugin } from 'better-auth';
import {
	APIError,
	createAuthEndpoint,
	createAuthMiddleware,
	sessionMiddleware
} from 'better-auth/api';
import { oauthDeviceAuthorization, oauthProvider } from '@better-auth/oauth-provider';
import type { Database } from '../storage/sqlite.js';
import { field } from '../types/record.js';
import { clientColumns } from './clients.js';
import { appDetails, hashToken, linkedApps, removeLink, removeReplayedLink } from './links.js';
import { appScopes, refreshScope, type Scope } from './scopes.js';

const DAY_SECONDS = 24 * 60 * 60;
const openPaths = ['/oauth2/token', '/oauth2/revoke'];

interface BuiltInApp {
	clientId: string;
	name: string;
	scopes: Scope[];
	separateLinks?: boolean;
}

const builtInApps: BuiltInApp[] = [
	{ clientId: 'maple-radio', name: 'Maple Radio', scopes: ['listening:write', 'connect:device'] },
	{ clientId: 'maple-rpc', name: 'MapleRPC', scopes: ['listening:read'], separateLinks: true }
];
const separateApps = builtInApps.filter((app) => app.separateLinks).map((app) => app.clientId);

export function seedApps(db: Database) {
	const now = new Date().toISOString();
	for (const app of builtInApps) {
		db.run(
			'INSERT INTO auth_oauth_client (id, "clientId", name, scopes, "grantTypes", "redirectUris", ' +
				'"tokenEndpointAuthMethod", "applicationType", metadata, "createdAt", "updatedAt") ' +
				'VALUES (?, ?, ?, ?, ?, ?, ?, ?, \'{"verified":true}\', ?, ?) ' +
				'ON CONFLICT ("clientId") DO UPDATE SET name = excluded.name, scopes = excluded.scopes, ' +
				'"grantTypes" = excluded."grantTypes"',
			[...clientColumns(app), now, now]
		);
	}
}

export interface AppOptions {
	db: Database;
	frontendURL: string;
	onLinksChanged: () => void;
}

export function createAppPlugins({ db, frontendURL, onLinksChanged }: AppOptions) {
	const provider = oauthProvider({
		loginPage: `${frontendURL}/login`,
		consentPage: `${frontendURL}/link`,
		scopes: [refreshScope, ...appScopes],
		grantTypes: ['authorization_code', 'refresh_token'],
		disableJwtPlugin: true,
		accessTokenExpiresIn: 60 * 60,
		refreshTokenExpiresIn: 365 * DAY_SECONDS,
		refreshTokenReuseInterval: 5 * 60,
		storeTokens: { hash: async (token) => hashToken(token) },
		clientPrivileges: () => false,
		resourcePrivileges: () => false,
		rateLimit: { token: { window: 60, max: 120 } },
		schema: {
			oauthClient: { modelName: 'auth_oauth_client' },
			oauthResource: { modelName: 'auth_oauth_resource' },
			oauthClientResource: { modelName: 'auth_oauth_client_resource' },
			oauthRefreshToken: { modelName: 'auth_oauth_refresh_token' },
			oauthAccessToken: { modelName: 'auth_oauth_access_token' },
			oauthConsent: { modelName: 'auth_oauth_consent' },
			oauthClientAssertion: { modelName: 'auth_oauth_client_assertion' }
		}
	});
	const deviceFlow = oauthDeviceAuthorization({
		expiresIn: '15m',
		interval: '5s',
		verificationUri: `${frontendURL}/link`,
		schema: { deviceCode: { modelName: 'auth_device_code' } },
		onDeviceAuthRequest: (clientId, scope) => {
			if (scope?.split(' ').includes(refreshScope)) return;
			throw new APIError('BAD_REQUEST', {
				error: 'invalid_scope',
				error_description: `Request the ${refreshScope} scope to link an app.`
			});
		}
	});
	const closedPaths = [
		...Object.values(provider.endpoints)
			.map(({ path }) => String(path))
			.filter((path) => !openPaths.includes(path)),
		'/device/token'
	];
	return {
		plugins: [provider, deviceFlow, linkedAppsPlugin(db, onLinksChanged)] as const,
		closedPaths
	};
}

function linkedAppsPlugin(db: Database, onLinksChanged: () => void) {
	return {
		id: 'linked-apps',
		endpoints: {
			listLinkedApps: createAuthEndpoint(
				'/linked-apps',
				{ method: 'GET', use: [sessionMiddleware], requireHeaders: true },
				async (ctx) => ctx.json(linkedApps(db, ctx.context.session.user.id))
			),
			getAppDetails: createAuthEndpoint(
				'/linked-apps/details',
				{
					method: 'GET',
					query: z.object({ client_id: z.string().min(1).max(191) }),
					use: [sessionMiddleware],
					requireHeaders: true
				},
				async (ctx) => {
					const app = appDetails(db, ctx.query.client_id);
					if (app) return ctx.json(app);
					throw APIError.from('NOT_FOUND', {
						code: 'APP_NOT_FOUND',
						message: 'That app no longer exists.'
					});
				}
			),
			removeLinkedApp: createAuthEndpoint(
				'/linked-apps/remove',
				{
					method: 'POST',
					body: z.object({ id: z.string().min(1).max(128) }),
					use: [sessionMiddleware],
					requireHeaders: true
				},
				async (ctx) => {
					if (!removeLink(db, ctx.context.session.user.id, ctx.body.id)) {
						throw APIError.from('NOT_FOUND', {
							code: 'LINKED_APP_NOT_FOUND',
							message: 'That app is no longer linked.'
						});
					}
					onLinksChanged();
					return ctx.json({ status: true });
				}
			)
		},
		hooks: {
			before: [
				{
					matcher: (ctx) =>
						separateApps.includes(String(field(ctx.body, 'client_id'))) &&
						(ctx.path === '/oauth2/revoke' ||
							(ctx.path === '/oauth2/token' && field(ctx.body, 'grant_type') === 'refresh_token')),
					handler: createAuthMiddleware(async (ctx) => {
						const revoking = ctx.path === '/oauth2/revoke';
						const token = field(ctx.body, revoking ? 'token' : 'refresh_token');
						if (typeof token !== 'string') return;
						removeReplayedLink(db, String(field(ctx.body, 'client_id')), token, revoking);
					})
				}
			],
			after: [
				{
					matcher: (ctx) =>
						ctx.path === '/oauth2/revoke' ||
						(ctx.path === '/oauth2/token' && field(ctx.body, 'grant_type') === 'refresh_token'),
					handler: createAuthMiddleware(async () => onLinksChanged())
				}
			]
		}
	} satisfies BetterAuthPlugin;
}
