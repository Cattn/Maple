import { setTimeout as sleep } from 'node:timers/promises';
import { symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto';
import { accountRoom } from '../iomanager/io.js';
import type { Database } from '../storage/sqlite.js';
import type { DiscordAccount, DiscordSignIn } from '../types/discord.js';
import { field } from '../types/record.js';
import type { MapleServer } from '../types/socket.js';

const API = 'https://discord.com/api/v10';
const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
const EXPIRY_MARGIN_MS = 60 * 1000;
const TIMESTAMP_SLACK_MS = 2000;
const MAX_UNREADABLE_CHECKS = 4;
const VISIBLE_STATUSES = new Set<unknown>(['online', 'idle', 'dnd']);
const INVISIBLE_STATUSES = new Set<unknown>(['invisible', 'offline']);
const INVALID_SESSION_CODES = new Set([10020, 50014]);

export const DISCORD_APP = '1360456499263963156';
export const MAX_DISCORD_ACCOUNTS = 5;

export interface Activity {
	details: string;
	state?: string;
	assets: { large_image: string };
	timestamps: { start: number; end?: number };
}

const TIMING = {
	settleMs: 1500,
	renewMs: 10 * 60 * 1000,
	statusCheckMs: 60 * 1000,
	activeStatusCheckMs: 20 * 1000,
	sessionMs: 20 * 60 * 1000,
	retryMs: 5000,
	maxBackoffMs: 60 * 1000,
	refreshMs: 60 * 1000
};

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
	sent?: Activity | 'hidden';
	sentAt: number;
	checkedAt: number;
	visible?: boolean;
	running: boolean;
	refreshing: boolean;
	pushing?: Promise<number | void>;
	buttons: number;
	failures: number;
	unreadable: number;
	timer?: NodeJS.Timeout;
}

const HIDDEN_ACTIVITY = {
	application_id: DISCORD_APP,
	name: 'Maple',
	type: 6,
	platform: 'desktop'
};

const button = { label: 'Listen on Maple', url: 'https://play.maple.music' };
const buttonFormats = [
	{ buttons: [button] },
	{ buttons: [button.label], metadata: { button_urls: [button.url] } },
	{}
];

async function call(
	path: string,
	body?: URLSearchParams | object,
	token?: string,
	method: 'GET' | 'POST' | 'PATCH' = body ? 'POST' : 'GET'
) {
	const form = body instanceof URLSearchParams;
	const response = await fetch(API + path, {
		method,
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

function listening({ timestamps, ...shown }: Activity, buttons: number) {
	return {
		...shown,
		...buttonFormats[buttons],
		application_id: DISCORD_APP,
		name: 'Maple',
		type: 2,
		platform: 'desktop',
		status_display_type: 2,
		timestamps: {
			start: String(timestamps.start),
			end: timestamps.end && String(timestamps.end)
		}
	};
}

function changed({ timestamps: a, ...before }: Activity, { timestamps: b, ...after }: Activity) {
	return (
		JSON.stringify(before) !== JSON.stringify(after) ||
		Math.abs(a.start - b.start) > TIMESTAMP_SLACK_MS ||
		Math.abs((a.end ?? 0) - (b.end ?? 0)) > TIMESTAMP_SLACK_MS
	);
}

function invalidSession(status: number, reply: unknown) {
	if (status === 404) return true;
	const code = field(reply, 'code');
	return status === 400 && typeof code === 'number' && INVALID_SESSION_CODES.has(code);
}

function retryAfterMs(reply: unknown) {
	return Number(field(reply, 'retry_after') ?? 5) * 1000;
}

async function deleteSession(session: string, access: string, reason: string) {
	const answer = await call('/users/@me/headless-sessions/delete', { token: session }, access);
	console.log(`[DISCORD] Deleting a session (${reason}) answered ${answer.status}`);
	return answer;
}

export class DiscordManager {
	private readonly signIns = new Map<string, symbol>();
	private readonly activities = new Map<string, Activity>();
	private readonly shares = new Map<string, Share>();
	private readonly refreshes = new Map<string, number>();
	private readonly timing: typeof TIMING;
	private closed = false;

	constructor(
		private readonly db: Database,
		private readonly io: MapleServer,
		private readonly secret: string,
		timing: Partial<typeof TIMING> = {}
	) {
		this.timing = { ...TIMING, ...timing };
	}

	resume() {
		const saved = this.db.all(
			'SELECT "userId", "discordId" FROM discord_accounts WHERE session IS NOT NULL'
		);
		for (const row of saved) void this.sync(String(row.userId), String(row.discordId));
	}

	close() {
		this.closed = true;
		this.signIns.clear();
		for (const share of this.shares.values()) {
			if (share.timer) clearTimeout(share.timer);
			share.timer = undefined;
		}
		this.shares.clear();
	}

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
		if (!id) {
			this.signIns.delete(userId);
			this.activities.delete(userId);
		}
		for (const account of this.rows(userId)) {
			if (id && account.id !== id) continue;
			this.db.run('DELETE FROM discord_accounts WHERE "userId" = ? AND "discordId" = ?', [
				userId,
				account.id
			]);
			const key = `${userId}:${account.id}`;
			const share = this.shares.get(key);
			if (share?.timer) clearTimeout(share.timer);
			this.shares.delete(key);
			this.refreshes.delete(key);
			void this.revoke(account).catch(() => console.error('[DISCORD] Revoking access failed'));
		}
		this.notify(userId);
	}

	show(userId: string, activity: Activity | null) {
		if (this.closed) return;
		if (activity) this.activities.set(userId, activity);
		else this.activities.delete(userId);
		for (const { id } of this.rows(userId)) void this.sync(userId, id);
	}

	async refresh(userId: string, id: string): Promise<'refreshed' | 'failed' | 'wait' | 'missing'> {
		if (!this.account(userId, id)) return 'missing';
		const key = `${userId}:${id}`;
		if (this.shares.get(key)?.refreshing) return 'wait';
		if (Date.now() < (this.refreshes.get(key) ?? 0) + this.timing.refreshMs) return 'wait';
		this.refreshes.set(key, Date.now());
		const share = this.share(key);
		share.refreshing = true;
		clearTimeout(share.timer);
		share.timer = undefined;
		try {
			return (await this.renew(userId, id, share)) ? 'refreshed' : 'failed';
		} catch (error) {
			console.error('[DISCORD] Refreshing a session failed:', error);
			return 'failed';
		} finally {
			share.refreshing = false;
			void this.sync(userId, id);
		}
	}

	private async renew(userId: string, id: string, share: Share) {
		await share.pushing;
		const account = this.account(userId, id);
		if (!account) return false;
		if (account.session) {
			const token = await this.accessToken(userId, account);
			if (!token) return false;
			const retryAfter = await this.endSession(userId, account, share, token, 'refreshed');
			if (retryAfter !== undefined) return false;
		} else this.saveSession(userId, id, share, null);
		share.checkedAt = 0;
		while (this.dueAt(userId, id, share) <= Date.now()) {
			if ((await this.push(userId, id, share)) !== undefined) return false;
		}
		const renewed = this.account(userId, id);
		if (!renewed) return false;
		if (renewed.session || !this.activities.has(userId)) return true;
		return share.visible === false && share.unreadable === 0;
	}

	private share(key: string) {
		const share = this.shares.get(key) ?? {
			sentAt: 0,
			checkedAt: 0,
			running: false,
			refreshing: false,
			buttons: 0,
			failures: 0,
			unreadable: 0
		};
		this.shares.set(key, share);
		return share;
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
			if (this.closed || this.signIns.get(userId) !== signIn) return;
			const { reply } = await oauth('/token', { grant_type: DEVICE_GRANT, device_code: device });
			const tokens = toTokens(reply);
			if (tokens) {
				const { reply: user } = await call('/users/@me', undefined, tokens.access);
				const encrypted = await this.encrypt(tokens);
				if (this.closed || this.signIns.get(userId) !== signIn) return;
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
		if (session) await deleteSession(session, access, 'unlinked');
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

	private async expireAccess(userId: string, account: Account) {
		const tokens = await this.decrypt(account.tokens);
		await this.replaceTokens(userId, account.id, account.tokens, { ...tokens, expiresAt: 0 });
	}

	private needsPost(account: Account, share: Share, activity: Activity | undefined) {
		if (!activity) return account.session !== null && share.sent !== 'hidden';
		if (!share.sent || share.sent === 'hidden' || changed(share.sent, activity)) return true;
		return account.session !== null && Date.now() >= share.sentAt + this.timing.renewMs;
	}

	private expired(account: Account, share: Share) {
		return (
			account.session !== null &&
			share.sentAt > 0 &&
			Date.now() >= share.sentAt + this.timing.sessionMs
		);
	}

	private statusInterval(account: Account) {
		return account.session
			? Math.min(this.timing.statusCheckMs, this.timing.activeStatusCheckMs)
			: this.timing.statusCheckMs;
	}

	private dueAt(userId: string, id: string, share: Share) {
		const account = this.account(userId, id);
		const activity = this.activities.get(userId);
		if (this.closed || !account || (!account.session && !activity)) return Infinity;
		const checkAt = share.checkedAt + this.statusInterval(account);
		if (!share.visible) return account.session ? 0 : checkAt;
		if (this.needsPost(account, share, activity)) return 0;
		if (!account.session) return checkAt;
		const { renewMs, sessionMs } = this.timing;
		return Math.min(checkAt, share.sentAt + (activity ? renewMs : sessionMs));
	}

	private schedule(userId: string, id: string, share: Share) {
		const dueAt = this.dueAt(userId, id, share);
		if (dueAt === Infinity) {
			this.shares.delete(`${userId}:${id}`);
			return;
		}
		share.timer = setTimeout(() => void this.sync(userId, id), Math.max(0, dueAt - Date.now()));
		share.timer.unref();
	}

	private async sync(userId: string, id: string) {
		if (this.closed) return;
		const share = this.share(`${userId}:${id}`);
		if (share.timer) {
			clearTimeout(share.timer);
			share.timer = undefined;
		}
		if (share.running || share.refreshing) return;
		share.running = true;
		try {
			let wait = this.timing.settleMs;
			while (this.dueAt(userId, id, share) <= Date.now()) {
				await sleep(wait, undefined, { ref: false });
				if (share.refreshing || this.dueAt(userId, id, share) > Date.now()) break;
				share.pushing = this.push(userId, id, share).catch((error: unknown) => {
					console.error('[DISCORD] Updating a profile failed:', error);
					return this.backoff(share.failures++);
				});
				wait = Math.max(this.timing.settleMs, (await share.pushing) ?? 0);
			}
		} catch (error) {
			console.error('[DISCORD] Sharing playback failed:', error);
		} finally {
			share.running = false;
			if (!share.refreshing) this.schedule(userId, id, share);
		}
	}

	private backoff(failures: number) {
		return Math.min(this.timing.maxBackoffMs, this.timing.retryMs * 2 ** Math.min(failures, 4));
	}

	private saveSession(userId: string, id: string, share: Share, session: string | null) {
		this.db.run('UPDATE discord_accounts SET session = ? WHERE "userId" = ? AND "discordId" = ?', [
			session,
			userId,
			id
		]);
		share.failures = 0;
		if (session) return;
		share.sent = undefined;
		share.sentAt = 0;
	}

	private async checkStatus(userId: string, account: Account, share: Share, token: string) {
		const { status, reply } = await call('/users/@me/settings', {}, token, 'PATCH').catch(() => ({
			status: 0,
			reply: undefined
		}));
		const userStatus = status === 200 ? field(reply, 'status') : undefined;
		const visible = VISIBLE_STATUSES.has(userStatus);
		if (visible || INVISIBLE_STATUSES.has(userStatus)) {
			share.visible = visible;
			share.checkedAt = Date.now();
			share.unreadable = 0;
			return;
		}
		if (status === 401) await this.expireAccess(userId, account);
		share.unreadable++;
		if (share.visible !== false && share.unreadable < MAX_UNREADABLE_CHECKS) {
			if (status !== 429) return this.backoff(share.unreadable - 1);
			return Math.min(this.timing.maxBackoffMs, retryAfterMs(reply));
		}
		share.visible = false;
		share.checkedAt = Date.now();
	}

	private async endSession(
		userId: string,
		account: Account,
		share: Share,
		token: string,
		reason: string
	): Promise<number | undefined> {
		if (!account.session) return;
		const { status, reply } = await deleteSession(account.session, token, reason);
		if (status === 429) return retryAfterMs(reply);
		if (status === 401) {
			await this.expireAccess(userId, account);
			throw new Error('Access was refused');
		}
		if (status >= 500) throw new Error(`Discord answered ${status}`);
		this.saveSession(userId, account.id, share, null);
		return;
	}

	private async push(userId: string, id: string, share: Share) {
		const account = this.account(userId, id);
		if (!account) return;
		if (this.expired(account, share)) return this.saveSession(userId, id, share, null);
		const token = await this.accessToken(userId, account);
		if (!token) return;
		const willPost =
			share.visible === true && this.needsPost(account, share, this.activities.get(userId));
		if (willPost || Date.now() >= share.checkedAt + this.statusInterval(account)) {
			const retryAfter = await this.checkStatus(userId, account, share, token);
			if (retryAfter !== undefined) return retryAfter;
		}
		if (!share.visible) {
			share.sent = undefined;
			if (!account.session) return;
			const reason = share.unreadable < MAX_UNREADABLE_CHECKS ? 'invisible' : 'status unreadable';
			return this.endSession(userId, account, share, token, reason);
		}
		const activity = this.activities.get(userId);
		if (this.expired(account, share) || !this.needsPost(account, share, activity)) return;
		const { status, reply } = await call(
			'/users/@me/headless-sessions',
			{
				activities: [activity ? listening(activity, share.buttons) : HIDDEN_ACTIVITY],
				token: account.session ?? undefined
			},
			token
		);
		const session = field(reply, 'token');
		if (status === 200 && typeof session === 'string') {
			this.saveSession(userId, id, share, session);
		} else if (status === 429) return retryAfterMs(reply);
		else if (status === 401) {
			await this.expireAccess(userId, account);
			throw new Error('Access was refused');
		} else if (status < 400 || status >= 500) throw new Error(`Discord answered ${status}`);
		else if (
			activity &&
			status === 400 &&
			share.buttons < buttonFormats.length - 1 &&
			!(account.session && invalidSession(status, reply))
		) {
			share.buttons++;
			return;
		} else if (account.session) {
			const code = Number(field(reply, 'code') ?? 0);
			console.warn(`[DISCORD] A session was refused (${status}, code ${code})`);
			this.saveSession(userId, id, share, null);
			share.checkedAt = 0;
			return;
		} else console.warn(`[DISCORD] An activity was refused (${status}):`, reply);
		share.sent = activity ?? 'hidden';
		share.sentAt = Date.now();
	}
}
