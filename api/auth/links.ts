import { createHash, randomBytes } from 'node:crypto';
import type { Database, Row, Statements } from '../storage/sqlite.js';
import type { AppIdentity } from '../types/app.js';
import type { AppUser } from '../types/auth.js';
import { toScopes } from './scopes.js';

const USED_INTERVAL_MS = 5 * 60 * 1000;
const ROTATED_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const PERSONAL_PREFIX = 'maple_';

const activeSql =
	'JOIN auth_oauth_client client ON client."clientId" = link."clientId" AND client.disabled IS NOT 1 ' +
	'JOIN auth_user ON auth_user.id = link."userId" AND auth_user."emailVerified" = 1 ';

export function hashToken(token: string) {
	return createHash('sha256').update(token).digest('base64url');
}

function text(value: Row[string] | undefined) {
	return typeof value === 'string' && value ? value : null;
}

function identity(row: Row): AppIdentity {
	const clientId = String(row.clientId);
	return { clientId, name: text(row.name) ?? clientId, icon: text(row.icon) };
}

export function appDetails(db: Database, clientId: string) {
	const row = db.all(
		'SELECT client."clientId", client.name, client.icon, client.uri, ' +
			"json_extract(client.metadata, '$.verified') AS verified, users.username AS owner " +
			'FROM auth_oauth_client client LEFT JOIN users ON users.id = client."userId" ' +
			'WHERE client."clientId" = ? AND client.disabled IS NOT 1',
		[clientId]
	)[0];
	return (
		row && {
			...identity(row),
			website: text(row.uri),
			owner: text(row.owner),
			verified: row.verified === 1
		}
	);
}

function personalRow(db: Database, token: string) {
	return db.all(
		'SELECT link.id, link."userId", link."clientId", client.name, client.icon, client.scopes ' +
			'FROM auth_app_link link ' +
			activeSql +
			'WHERE link."tokenHash" = ? AND client."userId" = link."userId"',
		[hashToken(token)]
	)[0];
}

function linkedRow(db: Database, token: string) {
	return db.all(
		'SELECT link.id, link."userId", link."clientId", client.name, client.icon, access.scopes FROM auth_oauth_access_token access ' +
			'JOIN auth_oauth_refresh_token refresh ON refresh.id = access."refreshId" ' +
			'JOIN auth_app_link link ON link.id = refresh."referenceId" ' +
			activeSql +
			'WHERE access.token = ? AND access."expiresAt" > ? AND access.revoked IS NULL',
		[hashToken(token), new Date().toISOString()]
	)[0];
}

export function appUser(db: Database, token: string): AppUser | undefined {
	const row = token.startsWith(PERSONAL_PREFIX) ? personalRow(db, token) : linkedRow(db, token);
	if (!row) return undefined;
	const linkId = String(row.id);
	markUsed(db, linkId);
	return {
		kind: 'app',
		id: String(row.userId),
		linkId,
		app: identity(row),
		scopes: toScopes(row.scopes)
	};
}

export function linkExpiry(db: Database, { id, linkId }: AppUser) {
	const row = db.all(
		'SELECT link."tokenHash", MAX(refresh."expiresAt") AS "expiresAt" FROM auth_app_link link ' +
			'LEFT JOIN auth_oauth_refresh_token refresh ON refresh."referenceId" = link.id ' +
			activeSql +
			'WHERE link.id = ? AND link."userId" = ? GROUP BY link.id',
		[linkId, id]
	)[0];
	return row?.tokenHash ? Infinity : Date.parse(String(row?.expiresAt));
}

function markUsed(db: Database, linkId: string) {
	const now = Date.now();
	db.run(
		'UPDATE auth_app_link SET "lastUsedAt" = ? WHERE id = ? AND ("lastUsedAt" IS NULL OR "lastUsedAt" < ?)',
		[new Date(now).toISOString(), linkId, new Date(now - USED_INTERVAL_MS).toISOString()]
	);
}

export function linkedApps(db: Database, userId: string) {
	const now = new Date().toISOString();
	return db
		.all(
			'SELECT link.id, link."clientId", client.name, client.uri, client.icon, link."tokenHash", ' +
				'COALESCE(refresh.scopes, client.scopes) AS scopes, link."createdAt", link."lastUsedAt" FROM auth_app_link link ' +
				'JOIN auth_oauth_client client ON client."clientId" = link."clientId" ' +
				'LEFT JOIN auth_oauth_refresh_token refresh ON refresh."referenceId" = link.id ' +
				'AND refresh.revoked IS NULL AND refresh."expiresAt" > ? ' +
				'WHERE link."userId" = ? AND (refresh.id IS NOT NULL OR link."tokenHash" IS NOT NULL) ' +
				'ORDER BY COALESCE(link."lastUsedAt", link."createdAt") DESC',
			[now, userId]
		)
		.map((row) => ({
			id: String(row.id),
			...identity(row),
			website: text(row.uri),
			personal: row.tokenHash !== null,
			scopes: [...toScopes(row.scopes)],
			createdAt: String(row.createdAt),
			lastUsedAt: text(row.lastUsedAt)
		}));
}

export function createPersonalToken(transaction: Statements, userId: string, clientId: string) {
	const token = PERSONAL_PREFIX + randomBytes(32).toString('base64url');
	removePersonalToken(transaction, userId, clientId);
	transaction.run(
		'INSERT INTO auth_app_link (id, "clientId", "userId", "createdAt", "tokenHash") VALUES (?, ?, ?, ?, ?)',
		[randomBytes(16).toString('hex'), clientId, userId, new Date().toISOString(), hashToken(token)]
	);
	return token;
}

export function removePersonalToken(db: Statements, userId: string, clientId: string) {
	return (
		db.run(
			'DELETE FROM auth_app_link WHERE "clientId" = ? AND "userId" = ? AND "tokenHash" IS NOT NULL',
			[clientId, userId]
		) > 0
	);
}

export function removeLink(db: Database, userId: string, linkId: string) {
	return db.run('DELETE FROM auth_app_link WHERE id = ? AND "userId" = ?', [linkId, userId]) > 0;
}

export function removeReplayedLink(
	db: Database,
	clientId: string,
	token: string,
	revoking: boolean
) {
	db.run(
		'DELETE FROM auth_app_link WHERE "clientId" = ? AND id = (SELECT "referenceId" FROM auth_oauth_refresh_token ' +
			'WHERE token = ? AND "rotatedAt" IS NOT NULL AND (? OR "rotationReplayExpiresAt" IS NULL OR "rotationReplayExpiresAt" < ?))',
		[clientId, hashToken(token), Number(revoking), new Date().toISOString()]
	);
}

export function pruneTokens(db: Database) {
	const now = new Date().toISOString();
	const rotated = new Date(Date.now() - ROTATED_RETENTION_MS).toISOString();
	db.transaction((transaction) => {
		transaction.run('DELETE FROM auth_oauth_access_token WHERE "expiresAt" <= ?', [now]);
		transaction.run(
			'DELETE FROM auth_oauth_refresh_token WHERE "expiresAt" <= ? OR "rotatedAt" <= ?',
			[now, rotated]
		);
		transaction.run('DELETE FROM auth_device_code WHERE "expiresAt" <= ?', [now]);
	});
}
