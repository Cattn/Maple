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
const STATUS_CHECK_MS = 60 * 1000;
const IDLE_MS = 15 * 60 * 1000;
const DISCONNECT_GRACE_MS = 60 * 1000;
const STOP_GRACE_MS = 20 * 1000;
const EXPIRY_MARGIN_MS = 60 * 1000;
const TIMESTAMP_SLACK_MS = 2000;
const VISIBLE_STATUSES = new Set(['online', 'idle', 'dnd']);
const INVALID_SESSION_CODES = new Set([10020, 50014]);

export const DISCORD_APP = '1360456499263963156';
export const MAX_DISCORD_ACCOUNTS = 5;

export interface Activity {
	details: string;
	state?: string;
	assets: { large_image: string };
	timestamps: { start: number; end?: number };
}

export type HoldReason = 'paused' | 'disconnected' | 'stopped';
export type Presence = Activity | HoldReason | null;

export interface DiscordTiming {
	settleMs?: number;
	renewMs?: number;
	statusCheckMs?: number;
	idleMs?: number;
	disconnectGraceMs?: number;
	stopGraceMs?: number;
	maxBackoffMs?: number;
}

interface Timing {
	settleMs: number;
	renewMs: number;
	statusCheckMs: number;
	idleMs: number;
	disconnectGraceMs: number;
	stopGraceMs: number;
	maxBackoffMs: number;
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

interface Hold {
	reason: HoldReason;
	endAt: number;
	pauseEndAt?: number;
}

interface Desired {
	activity?: Activity;
	hold?: Hold;
}

type Sent = Activity | 'hidden';

interface Share {
	sent?: Sent;
	sentAt: number;
	checkedAt: number;
	visible: boolean;
	running: boolean;
	buttons: number;
	failures: number;
	timer?: NodeJS.Timeout;
}

type Plan =
	| { kind: 'none' }
	| { kind: 'delete' }
	| { kind: 'show'; activity: Activity }
	| { kind: 'hold' };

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

export class DiscordManager {
	private readonly signIns = new Map<string, symbol>();
	private readonly states = new Map<string, Desired>();
	private readonly shares = new Map<string, Share>();
	private readonly timing: Timing;
	private closed = false;

	constructor(
		private readonly db: Database,
		private readonly io: MapleServer,
		private readonly secret: string,
		timing: DiscordTiming = {}
	) {
		this.timing = {
			settleMs: timing.settleMs ?? SETTLE_MS,
			renewMs: timing.renewMs ?? RENEW_MS,
			statusCheckMs: timing.statusCheckMs ?? STATUS_CHECK_MS,
			idleMs: timing.idleMs ?? IDLE_MS,
			disconnectGraceMs: timing.disconnectGraceMs ?? DISCONNECT_GRACE_MS,
			stopGraceMs: timing.stopGraceMs ?? STOP_GRACE_MS,
			maxBackoffMs: timing.maxBackoffMs ?? MAX_BACKOFF_MS
		};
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
			this.states.delete(userId);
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
			void this.revoke(account).catch(() => console.error('[DISCORD] Revoking access failed'));
		}
		this.notify(userId);
	}

	show(userId: string, presence: Presence) {
		if (this.closed) return;
		const accounts = this.rows(userId);
		if (presence === null) {
			this.states.delete(userId);
		} else if (typeof presence === 'string') {
			const previous = this.states.get(userId);
			const now = Date.now();
			const grace = this.graceMs(presence);
			if (previous?.hold) {
				if (previous.hold.reason !== presence) {
					if (presence === 'paused') {
						const endAt = now + grace;
						this.states.set(userId, { hold: { reason: presence, endAt, pauseEndAt: endAt } });
					} else if (presence === 'disconnected' && previous.hold.reason === 'stopped') {
						const limit = previous.hold.pauseEndAt ?? Infinity;
						this.states.set(userId, {
							hold: {
								reason: presence,
								endAt: Math.min(limit, now + grace),
								pauseEndAt: previous.hold.pauseEndAt
							}
						});
					} else {
						this.states.set(userId, {
							hold: {
								reason: presence,
								endAt: Math.min(previous.hold.endAt, now + grace),
								pauseEndAt: previous.hold.pauseEndAt
							}
						});
					}
				}
			} else if (previous?.activity || accounts.some((account) => account.session !== null)) {
				const endAt = now + grace;
				this.states.set(userId, {
					hold: {
						reason: presence,
						endAt,
						pauseEndAt: presence === 'paused' ? endAt : undefined
					}
				});
			} else {
				this.states.delete(userId);
			}
		} else {
			this.states.set(userId, { activity: presence });
		}
		for (const { id } of accounts) void this.sync(userId, id);
	}

	private graceMs(reason: HoldReason) {
		if (reason === 'paused') return this.timing.idleMs;
		if (reason === 'disconnected') return this.timing.disconnectGraceMs;
		return this.timing.stopGraceMs;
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

	private async expireAccess(userId: string, account: Account) {
		const tokens = await this.decrypt(account.tokens);
		await this.replaceTokens(userId, account.id, account.tokens, { ...tokens, expiresAt: 0 });
	}

	private plan(userId: string, account: Account, now: number): Plan {
		const state = this.states.get(userId);
		if (!state) return account.session ? { kind: 'delete' } : { kind: 'none' };
		if (state.activity) return { kind: 'show', activity: state.activity };
		if (!state.hold) return { kind: 'none' };
		if (!account.session) return { kind: 'none' };
		if (now >= state.hold.endAt) return { kind: 'delete' };
		return { kind: 'hold' };
	}

	private statusStale(share: Share, now: number) {
		return share.checkedAt === 0 || now - share.checkedAt >= this.timing.statusCheckMs;
	}

	private needsPost(account: Account, share: Share, target: Sent, now: number) {
		if (account.session !== null && now - share.sentAt >= this.timing.renewMs) return true;
		if (target === 'hidden') return share.sent !== 'hidden';
		return !share.sent || share.sent === 'hidden' || changed(share.sent, target);
	}

	private due(userId: string, id: string, share: Share) {
		if (this.closed) return false;
		const account = this.account(userId, id);
		if (!account) return false;
		const now = Date.now();
		const plan = this.plan(userId, account, now);
		if (plan.kind === 'none') return false;
		if (plan.kind === 'delete') return true;
		if (this.statusStale(share, now)) return true;
		if (!share.visible) return account.session !== null;
		if (!account.session && plan.kind === 'hold') return false;
		return this.needsPost(account, share, plan.kind === 'hold' ? 'hidden' : plan.activity, now);
	}

	private schedule(userId: string, id: string, share: Share) {
		if (share.timer) {
			clearTimeout(share.timer);
			share.timer = undefined;
		}
		const key = `${userId}:${id}`;
		if (this.closed) {
			this.shares.delete(key);
			return;
		}
		const account = this.account(userId, id);
		if (!account) {
			this.shares.delete(key);
			return;
		}
		const now = Date.now();
		const plan = this.plan(userId, account, now);
		if (plan.kind === 'none') {
			this.shares.delete(key);
			const state = this.states.get(userId);
			if (state?.hold && this.rows(userId).every((row) => row.session === null)) {
				this.states.delete(userId);
			}
			return;
		}
		const state = this.states.get(userId);
		const delays: number[] = [];
		if (plan.kind === 'delete') {
			delays.push(0);
		} else {
			if (share.checkedAt > 0) {
				delays.push(Math.max(0, share.checkedAt + this.timing.statusCheckMs - now));
			}
			if (account.session !== null && share.visible && share.sentAt > 0) {
				delays.push(Math.max(0, share.sentAt + this.timing.renewMs - now));
			}
			if (state?.hold && account.session !== null) {
				delays.push(Math.max(0, state.hold.endAt - now));
			}
		}
		if (delays.length === 0) return;
		const wait = Math.min(...delays);
		share.timer = setTimeout(() => {
			share.timer = undefined;
			void this.sync(userId, id);
		}, wait);
		share.timer.unref();
	}

	private async sync(userId: string, id: string) {
		if (this.closed) return;
		const key = `${userId}:${id}`;
		const share = this.shares.get(key) ?? {
			sentAt: 0,
			checkedAt: 0,
			visible: false,
			running: false,
			buttons: 0,
			failures: 0
		};
		if (share.timer) {
			clearTimeout(share.timer);
			share.timer = undefined;
		}
		if (share.running) return;
		share.running = true;
		this.shares.set(key, share);
		try {
			let wait = this.timing.settleMs;
			while (this.due(userId, id, share)) {
				await sleep(wait, undefined, { ref: false });
				if (!this.due(userId, id, share)) break;
				const retryAfter = await this.push(userId, id, share).catch((error: unknown) => {
					console.error('[DISCORD] Updating a profile failed:', error);
					return Math.min(this.timing.maxBackoffMs, 5000 * 2 ** Math.min(share.failures++, 4));
				});
				wait = Math.max(this.timing.settleMs, retryAfter ?? 0);
			}
		} catch (error) {
			console.error('[DISCORD] Sharing playback failed:', error);
		} finally {
			share.running = false;
			this.schedule(userId, id, share);
		}
	}

	private async deleteSession(
		userId: string,
		account: Account,
		share: Share,
		token: string,
		save: (session: string | null) => void
	) {
		const session = account.session;
		if (!session) return;
		const { status, reply } = await call(
			'/users/@me/headless-sessions/delete',
			{ token: session },
			token
		);
		if (status === 429) return Number(field(reply, 'retry_after') ?? 5) * 1000;
		if (status === 401) {
			await this.expireAccess(userId, account);
			throw new Error('Access was refused');
		}
		save(null);
		share.sent = undefined;
		share.sentAt = 0;
		share.failures = 0;
		return;
	}

	private async checkStatus(
		userId: string,
		account: Account,
		share: Share,
		token: string
	): Promise<{ done: true; retryAfter?: number } | { done: false }> {
		const { status, reply } = await call('/users/@me/settings', {}, token, 'PATCH');
		if (status === 429) {
			return { done: true, retryAfter: Number(field(reply, 'retry_after') ?? 5) * 1000 };
		}
		if (status === 401) {
			await this.expireAccess(userId, account);
			throw new Error('Access was refused');
		}
		if (status === 200) {
			const userStatus = field(reply, 'status');
			share.visible = typeof userStatus === 'string' && VISIBLE_STATUSES.has(userStatus);
			share.checkedAt = Date.now();
			share.failures = 0;
			return { done: false };
		}
		if (status >= 400 && status < 500) {
			share.visible = false;
			share.checkedAt = Date.now();
			share.failures = 0;
			return { done: false };
		}
		share.visible = false;
		throw new Error(`Discord settings answered ${status}`);
	}

	private async push(userId: string, id: string, share: Share) {
		const account = this.account(userId, id);
		const token = account && (await this.accessToken(userId, account));
		if (!account || !token) return;
		const save = (session: string | null) =>
			this.db.run(
				'UPDATE discord_accounts SET session = ? WHERE "userId" = ? AND "discordId" = ?',
				[session, userId, id]
			);
		const now = Date.now();
		const plan = this.plan(userId, account, now);
		if (plan.kind === 'none') return;
		if (plan.kind === 'delete') {
			return this.deleteSession(userId, account, share, token, save);
		}
		if (this.statusStale(share, now)) {
			const checked = await this.checkStatus(userId, account, share, token);
			if (checked.done) return checked.retryAfter;
		}
		if (!share.visible) {
			if (account.session) return this.deleteSession(userId, account, share, token, save);
			share.sent = undefined;
			return;
		}
		if (!account.session && plan.kind === 'hold') return;
		const target: Sent = plan.kind === 'hold' ? 'hidden' : plan.activity;
		if (!this.needsPost(account, share, target, Date.now())) return;
		const activityBody =
			plan.kind === 'hold'
				? HIDDEN_ACTIVITY
				: (() => {
						const { timestamps, ...shown } = plan.activity;
						return {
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
						};
					})();
		const { status, reply } = await call(
			'/users/@me/headless-sessions',
			{
				activities: [activityBody],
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
			await this.expireAccess(userId, account);
			throw new Error('Access was refused');
		} else if (status < 400 || status >= 500) throw new Error(`Discord answered ${status}`);
		else if (account.session && invalidSession(status, reply)) {
			save(null);
			share.sent = undefined;
			share.checkedAt = 0;
			return;
		} else if (plan.kind === 'show' && status === 400 && share.buttons < buttonFormats.length - 1) {
			share.buttons++;
			return;
		} else if (account.session) {
			save(null);
			share.sent = undefined;
			share.checkedAt = 0;
			return;
		} else console.warn(`[DISCORD] An activity was refused (${status}):`, reply);
		share.sent = target;
		share.sentAt = Date.now();
	}
}
