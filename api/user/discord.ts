import { setTimeout as sleep } from 'node:timers/promises';
import { symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto';
import { accountRoom } from '../iomanager/io.js';
import type { Database } from '../storage/sqlite.js';
import type { DiscordAccount, DiscordSignIn } from '../types/discord.js';
import { field } from '../types/record.js';
import type { MapleServer } from '../types/socket.js';

const API = 'https://discord.com/api/v10';
const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
const SETTLE_MS = 1500;
const MAX_BACKOFF_MS = 60 * 1000;
const RENEW_MS = 10 * 60 * 1000;
const EXPIRY_MARGIN_MS = 60 * 1000;
const TIMESTAMP_SLACK_MS = 2000;

export const DISCORD_APP = '1360456499263963156';
export const MAX_DISCORD_ACCOUNTS = 5;

export interface Activity {
	details: string;
	state?: string;
	assets: { large_image: string };
	timestamps: { start: number; end?: number };
}

interface Tokens {
	access: string;
	refresh: string;
	expiresAt: number;
}

interface Account extends DiscordAccount {
	tokens: string;
	session: string | null;
}

interface Share {
	sent?: Activity;
	sentAt: number;
	running: boolean;
	buttons: number;
	failures: number;
}

const button = { label: 'Listen on Maple', url: 'https://play.maple.music' };
const buttonFormats = [
	{ buttons: [button] },
	{ buttons: [button.label], metadata: { button_urls: [button.url] } },
	{}
];

async function call(path: string, body?: URLSearchParams | object, token?: string) {
	const form = body instanceof URLSearchParams;
	const response = await fetch(API + path, {
		method: body ? 'POST' : 'GET',
		headers: {
			'User-Agent': 'Maple (https://maple.music, 1.0)',
			...(body && !form ? { 'Content-Type': 'application/json' } : {}),
			...(token ? { Authorization: `Bearer ${token}` } : {})
		},
		body: form ? body : body && JSON.stringify(body),
		signal: AbortSignal.timeout(15000)
	});
	const reply: unknown = await response.json().catch(() => undefined);
	return { status: response.status, reply };
}

function oauth(path: string, fields: Record<string, string>) {
	return call(`/oauth2${path}`, new URLSearchParams({ client_id: DISCORD_APP, ...fields }));
}

function toTokens(reply: unknown): Tokens | undefined {
	const access = field(reply, 'access_token');
	const refresh = field(reply, 'refresh_token');
	if (typeof access !== 'string' || typeof refresh !== 'string') return undefined;
	return { access, refresh, expiresAt: Date.now() + Number(field(reply, 'expires_in')) * 1000 };
}

function changed({ timestamps: a, ...before }: Activity, { timestamps: b, ...after }: Activity) {
	return (
		JSON.stringify(before) !== JSON.stringify(after) ||
		Math.abs(a.start - b.start) > TIMESTAMP_SLACK_MS ||
		Math.abs((a.end ?? 0) - (b.end ?? 0)) > TIMESTAMP_SLACK_MS
	);
}

export class DiscordManager {
	private readonly signIns = new Map<string, symbol>();
	private readonly activities = new Map<string, Activity>();
	private readonly shares = new Map<string, Share>();

	constructor(
		private readonly db: Database,
		private readonly io: MapleServer,
		private readonly secret: string
	) {}

	accounts(userId: string): DiscordAccount[] {
		return this.rows(userId).map(({ id, name }) => ({ id, name }));
	}

	async connect(userId: string): Promise<DiscordSignIn | undefined> {
		const scope = 'openid sdk.social_layer_presence';
		const { reply } = await oauth('/device/authorize', { scope });
		const device = field(reply, 'device_code');
		const url = field(reply, 'verification_uri_complete');
		if (typeof device !== 'string' || typeof url !== 'string') return undefined;
		const signIn = Symbol(userId);
		this.signIns.set(userId, signIn);
		const interval = Number(field(reply, 'interval') ?? 5) * 1000;
		const expiresAt = Date.now() + Number(field(reply, 'expires_in')) * 1000;
		void this.finish(userId, signIn, device, interval, expiresAt).catch((error: unknown) => {
			console.error('[DISCORD] Sign-in failed:', error);
			this.notify(userId, 'Could not connect Discord. Try again.');
		});
		return { url, code: String(field(reply, 'user_code')) };
	}

	disconnect(userId: string, id?: string) {
		if (!id) this.signIns.delete(userId);
		for (const account of this.rows(userId)) {
			if (id && account.id !== id) continue;
			this.db.run('DELETE FROM discord_accounts WHERE "userId" = ? AND "discordId" = ?', [
				userId,
				account.id
			]);
			void this.revoke(account).catch(() => console.error('[DISCORD] Revoking access failed'));
		}
		this.notify(userId);
	}

	show(userId: string, activity: Activity | null) {
		if (activity) this.activities.set(userId, activity);
		else this.activities.delete(userId);
		for (const { id } of this.rows(userId)) void this.sync(userId, id);
	}

	private rows(userId: string): Account[] {
		return this.db
			.all('SELECT * FROM discord_accounts WHERE "userId" = ? ORDER BY rowid', [userId])
			.map((row) => ({
				id: String(row.discordId),
				name: String(row.name),
				tokens: String(row.tokens),
				session: typeof row.session === 'string' ? row.session : null
			}));
	}

	private account(userId: string, id: string) {
		return this.rows(userId).find((account) => account.id === id);
	}

	private notify(userId: string, error?: string) {
		this.io.to(accountRoom(userId)).emit('discord', { accounts: this.accounts(userId), error });
	}

	private encrypt(tokens: Tokens) {
		return symmetricEncrypt({ key: this.secret, data: JSON.stringify(tokens) });
	}

	private async decrypt(tokens: string) {
		return JSON.parse(await symmetricDecrypt({ key: this.secret, data: tokens })) as Tokens;
	}

	private async finish(
		userId: string,
		signIn: symbol,
		device: string,
		interval: number,
		expiresAt: number
	) {
		while (Date.now() < expiresAt) {
			await sleep(interval, undefined, { ref: false });
			if (this.signIns.get(userId) !== signIn) return;
			const { reply } = await oauth('/token', { grant_type: DEVICE_GRANT, device_code: device });
			const tokens = toTokens(reply);
			if (tokens) {
				const { reply: user } = await call('/users/@me', undefined, tokens.access);
				const encrypted = await this.encrypt(tokens);
				if (this.signIns.get(userId) !== signIn) return;
				this.signIns.delete(userId);
				const id = field(user, 'id');
				const name = field(user, 'username');
				if (typeof id !== 'string' || typeof name !== 'string') break;
				this.db.run(
					'UPDATE discord_accounts SET "discordId" = ? WHERE "userId" = ? AND "discordId" = ?',
					[id, userId, name]
				);
				const known = this.account(userId, id);
				this.db.run(
					'INSERT INTO discord_accounts ("userId", "discordId", name, tokens) VALUES (?, ?, ?, ?) ' +
						'ON CONFLICT DO UPDATE SET name = excluded.name, tokens = excluded.tokens',
					[userId, id, name, encrypted]
				);
				this.notify(
					userId,
					known &&
						`@${name} is already connected. To add another, switch accounts on Discord first.`
				);
				void this.sync(userId, id);
				return;
			}
			const error = field(reply, 'error');
			if (error === 'slow_down') interval += 5000;
			else if (error !== 'authorization_pending') break;
		}
		this.signIns.delete(userId);
		this.notify(userId, 'Discord wasn’t connected. Try again.');
	}

	private async revoke({ tokens, session }: Account) {
		const { access, refresh } = await this.decrypt(tokens);
		if (session) await call('/users/@me/headless-sessions/delete', { token: session }, access);
		await oauth('/token/revoke', { token: refresh, token_type_hint: 'refresh_token' });
	}

	private async accessToken(userId: string, { id, tokens: encrypted }: Account) {
		const tokens = await this.decrypt(encrypted);
		if (tokens.expiresAt - EXPIRY_MARGIN_MS > Date.now()) return tokens.access;
		const { reply } = await oauth('/token', {
			grant_type: 'refresh_token',
			refresh_token: tokens.refresh
		});
		const renewed = toTokens(reply);
		if (renewed) {
			await this.replaceTokens(userId, id, encrypted, renewed);
			return renewed.access;
		}
		if (field(reply, 'error') !== 'invalid_grant') throw new Error('Refreshing access failed');
		this.db.run(
			'DELETE FROM discord_accounts WHERE "userId" = ? AND "discordId" = ? AND tokens = ?',
			[userId, id, encrypted]
		);
		this.notify(userId);
	}

	private async replaceTokens(userId: string, id: string, previous: string, tokens: Tokens) {
		this.db.run(
			'UPDATE discord_accounts SET tokens = ? WHERE "userId" = ? AND "discordId" = ? AND tokens = ?',
			[await this.encrypt(tokens), userId, id, previous]
		);
	}

	private due(userId: string, id: string, { sent, sentAt }: Share) {
		const account = this.account(userId, id);
		if (!account) return false;
		const activity = this.activities.get(userId);
		if (!activity) return account.session !== null;
		return !sent || changed(sent, activity) || Date.now() - sentAt > RENEW_MS;
	}

	private async sync(userId: string, id: string) {
		const key = `${userId}:${id}`;
		const share = this.shares.get(key) ?? { sentAt: 0, running: false, buttons: 0, failures: 0 };
		if (share.running) return;
		share.running = true;
		this.shares.set(key, share);
		try {
			let wait = SETTLE_MS;
			while (this.due(userId, id, share)) {
				await sleep(wait, undefined, { ref: false });
				if (!this.due(userId, id, share)) break;
				const retryAfter = await this.push(userId, id, share).catch((error: unknown) => {
					console.error('[DISCORD] Updating a profile failed:', error);
					return Math.min(MAX_BACKOFF_MS, 5000 * 2 ** Math.min(share.failures++, 4));
				});
				wait = Math.max(SETTLE_MS, retryAfter ?? 0);
			}
		} catch (error) {
			console.error('[DISCORD] Sharing playback failed:', error);
		} finally {
			share.running = false;
			if (!this.activities.has(userId) || !this.account(userId, id)) this.shares.delete(key);
		}
	}

	private async push(userId: string, id: string, share: Share) {
		const activity = this.activities.get(userId);
		const account = this.account(userId, id);
		const token = account && (await this.accessToken(userId, account));
		if (!account || !token) return;
		const save = (session: string | null) =>
			this.db.run(
				'UPDATE discord_accounts SET session = ? WHERE "userId" = ? AND "discordId" = ?',
				[session, userId, id]
			);
		if (!activity) {
			save(null);
			share.sent = undefined;
			await call('/users/@me/headless-sessions/delete', { token: account.session }, token);
			return;
		}
		const { timestamps, ...shown } = activity;
		const { status, reply } = await call(
			'/users/@me/headless-sessions',
			{
				activities: [
					{
						...shown,
						...buttonFormats[share.buttons],
						application_id: DISCORD_APP,
						name: 'Maple',
						type: 2,
						platform: 'desktop',
						status_display_type: 2,
						timestamps: {
							start: String(timestamps.start),
							end: timestamps.end && String(timestamps.end)
						}
					}
				],
				token: account.session ?? undefined
			},
			token
		);
		const session = field(reply, 'token');
		if (status === 200 && typeof session === 'string') {
			save(session);
			share.failures = 0;
		} else if (status === 429) return Number(field(reply, 'retry_after') ?? 5) * 1000;
		else if (status === 401) {
			const tokens = await this.decrypt(account.tokens);
			await this.replaceTokens(userId, id, account.tokens, { ...tokens, expiresAt: 0 });
			throw new Error('Access was refused');
		} else if (status < 400 || status >= 500) throw new Error(`Discord answered ${status}`);
		else if (status === 400 && share.buttons < buttonFormats.length - 1) {
			share.buttons++;
			return;
		} else if (account.session) {
			save(null);
			return;
		} else console.warn(`[DISCORD] An activity was refused (${status}):`, reply);
		share.sent = activity;
		share.sentAt = Date.now();
	}
}
