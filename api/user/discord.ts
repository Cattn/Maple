import { setTimeout as sleep } from 'node:timers/promises';
import { symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto';
import { accountRoom } from '../iomanager/io.js';
import type { Database } from '../storage/sqlite.js';
import type { DiscordSignIn } from '../types/discord.js';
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

interface Share {
	activity: Activity | null;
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
	private readonly shares = new Map<string, Share>();

	constructor(
		private readonly db: Database,
		private readonly io: MapleServer,
		private readonly secret: string
	) {}

	name(id: string) {
		return this.row(id)?.name ?? null;
	}

	async connect(id: string): Promise<DiscordSignIn | undefined> {
		const scope = 'openid sdk.social_layer_presence';
		const { reply } = await oauth('/device/authorize', { scope });
		const device = field(reply, 'device_code');
		const url = field(reply, 'verification_uri_complete');
		if (typeof device !== 'string' || typeof url !== 'string') return undefined;
		const signIn = Symbol(id);
		this.signIns.set(id, signIn);
		const interval = Number(field(reply, 'interval') ?? 5) * 1000;
		const expiresAt = Date.now() + Number(field(reply, 'expires_in')) * 1000;
		void this.finish(id, signIn, device, interval, expiresAt).catch((error: unknown) => {
			console.error('[DISCORD] Sign-in failed:', error);
			this.notify(id, 'Could not connect Discord. Try again.');
		});
		return { url, code: String(field(reply, 'user_code')) };
	}

	disconnect(id: string) {
		this.signIns.delete(id);
		const row = this.row(id);
		this.db.run('DELETE FROM discord_accounts WHERE "userId" = ?', [id]);
		this.notify(id);
		if (row) void this.revoke(row).catch(() => console.error('[DISCORD] Revoking access failed'));
	}

	show(id: string, activity: Activity | null) {
		const share = this.shares.get(id) ?? {
			activity,
			sentAt: 0,
			running: false,
			buttons: 0,
			failures: 0
		};
		share.activity = activity;
		this.shares.set(id, share);
		void this.sync(id, share);
	}

	private row(id: string) {
		const row = this.db.all(
			'SELECT name, tokens, session FROM discord_accounts WHERE "userId" = ?',
			[id]
		)[0];
		return (
			row && {
				name: String(row.name),
				tokens: String(row.tokens),
				session: typeof row.session === 'string' ? row.session : null
			}
		);
	}

	private notify(id: string, error?: string) {
		this.io.to(accountRoom(id)).emit('discord', { name: this.name(id), error });
	}

	private encrypt(tokens: Tokens) {
		return symmetricEncrypt({ key: this.secret, data: JSON.stringify(tokens) });
	}

	private async decrypt(tokens: string) {
		return JSON.parse(await symmetricDecrypt({ key: this.secret, data: tokens })) as Tokens;
	}

	private async finish(
		id: string,
		signIn: symbol,
		device: string,
		interval: number,
		expiresAt: number
	) {
		while (Date.now() < expiresAt) {
			await sleep(interval, undefined, { ref: false });
			if (this.signIns.get(id) !== signIn) return;
			const { reply } = await oauth('/token', { grant_type: DEVICE_GRANT, device_code: device });
			const tokens = toTokens(reply);
			if (tokens) {
				const { reply: user } = await call('/users/@me', undefined, tokens.access);
				const encrypted = await this.encrypt(tokens);
				if (this.signIns.get(id) !== signIn) return;
				this.signIns.delete(id);
				this.db.run('INSERT OR REPLACE INTO discord_accounts VALUES (?, ?, ?, NULL)', [
					id,
					String(field(user, 'username')),
					encrypted
				]);
				this.notify(id);
				const share = this.shares.get(id);
				if (share) {
					share.sent = undefined;
					void this.sync(id, share);
				}
				return;
			}
			const error = field(reply, 'error');
			if (error === 'slow_down') interval += 5000;
			else if (error !== 'authorization_pending') break;
		}
		this.signIns.delete(id);
		this.notify(id, 'Discord wasn’t connected. Try again.');
	}

	private async revoke({ tokens, session }: { tokens: string; session: string | null }) {
		const { access, refresh } = await this.decrypt(tokens);
		if (session) await call('/users/@me/headless-sessions/delete', { token: session }, access);
		await oauth('/token/revoke', { token: refresh, token_type_hint: 'refresh_token' });
	}

	private async accessToken(id: string, encrypted: string) {
		const tokens = await this.decrypt(encrypted);
		if (tokens.expiresAt - EXPIRY_MARGIN_MS > Date.now()) return tokens.access;
		const { reply } = await oauth('/token', {
			grant_type: 'refresh_token',
			refresh_token: tokens.refresh
		});
		const renewed = toTokens(reply);
		if (renewed) {
			this.db.run('UPDATE discord_accounts SET tokens = ? WHERE "userId" = ? AND tokens = ?', [
				await this.encrypt(renewed),
				id,
				encrypted
			]);
			return renewed.access;
		}
		if (field(reply, 'error') !== 'invalid_grant') throw new Error('Refreshing access failed');
		this.db.run('DELETE FROM discord_accounts WHERE "userId" = ? AND tokens = ?', [id, encrypted]);
		this.notify(id);
	}

	private due(id: string, { activity, sent, sentAt }: Share) {
		const row = this.row(id);
		if (!row) return false;
		if (!activity) return row.session !== null;
		return !sent || changed(sent, activity) || Date.now() - sentAt > RENEW_MS;
	}

	private async sync(id: string, share: Share) {
		if (share.running) return;
		share.running = true;
		try {
			let wait = SETTLE_MS;
			while (this.due(id, share)) {
				await sleep(wait, undefined, { ref: false });
				if (!this.due(id, share)) break;
				const retryAfter = await this.push(id, share).catch((error: unknown) => {
					console.error('[DISCORD] Updating a profile failed:', error);
					return Math.min(MAX_BACKOFF_MS, 5000 * 2 ** Math.min(share.failures++, 4));
				});
				wait = Math.max(SETTLE_MS, retryAfter ?? 0);
			}
		} catch (error) {
			console.error('[DISCORD] Sharing playback failed:', error);
		} finally {
			share.running = false;
			if (!share.activity) this.shares.delete(id);
		}
	}

	private async push(id: string, share: Share) {
		const { activity } = share;
		const row = this.row(id);
		const token = row && (await this.accessToken(id, row.tokens));
		if (!row || !token) return;
		const save = (session: string | null) =>
			this.db.run('UPDATE discord_accounts SET session = ? WHERE "userId" = ?', [session, id]);
		if (!activity) {
			save(null);
			share.sent = undefined;
			await call('/users/@me/headless-sessions/delete', { token: row.session }, token);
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
				token: row.session ?? undefined
			},
			token
		);
		const session = field(reply, 'token');
		if (status === 200 && typeof session === 'string') {
			save(session);
			share.failures = 0;
		} else if (status === 429) return Number(field(reply, 'retry_after') ?? 5) * 1000;
		else if (status === 401) {
			const tokens = await this.decrypt(row.tokens);
			this.db.run('UPDATE discord_accounts SET tokens = ? WHERE "userId" = ? AND tokens = ?', [
				await this.encrypt({ ...tokens, expiresAt: 0 }),
				id,
				row.tokens
			]);
			throw new Error('Access was refused');
		} else if (status < 400 || status >= 500) throw new Error(`Discord answered ${status}`);
		else if (status === 400 && share.buttons < buttonFormats.length - 1) {
			share.buttons++;
			return;
		} else if (row.session) {
			save(null);
			return;
		} else console.warn(`[DISCORD] An activity was refused (${status}):`, reply);
		share.sent = activity;
		share.sentAt = Date.now();
	}
}
