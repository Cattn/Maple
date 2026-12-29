import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { symmetricEncrypt } from 'better-auth/crypto';
import { createArtworkLinks } from '../auth/artworkLinks.js';
import { PlaybackManager } from '../iomanager/playback.js';
import type { MapleServer, MapleSocket } from '../types/socket.js';
import { DISCORD_APP, DiscordManager, type Activity } from '../user/discord.js';
import { FriendshipManager } from '../user/friendships.js';
import { ProfileManager } from '../user/profiles.js';
import { json, next, startMaple, testEnv, verifiedAccount, type Harness } from './harness.js';

interface Shown {
	application_id?: string;
	name?: string;
	type?: number;
	platform?: string;
	details?: string;
	state?: string;
	buttons?: unknown[];
	status_display_type?: number;
	assets?: { large_image: string };
	timestamps?: { start: string; end?: string };
}

const hiddenActivity = {
	application_id: DISCORD_APP,
	name: 'Maple',
	type: 6,
	platform: 'desktop'
};

type SettingsResult = string | { status: number; body?: unknown };

const png = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
	'base64'
);
const realFetch = globalThis.fetch;
const sessions = new Map<string, Shown>();
const users = new Map<string, string>();
const statuses = new Map<string, SettingsResult>();
const expiredSessions = new Set<string>();
const discord = {
	answer: 'authorization_pending',
	issued: 0,
	posts: 0,
	creates: 0,
	updates: 0,
	deletes: 0,
	settingsCalls: 0,
	revoked: '',
	refusals: 0,
	user: 'listener',
	expiredStatus: 404,
	expiredBody: { message: 'Unknown Session', code: 10020 } as unknown
};
let harness: Harness;

function shown() {
	return [...sessions.values()];
}

function resetDiscord() {
	sessions.clear();
	users.clear();
	statuses.clear();
	expiredSessions.clear();
	discord.answer = 'authorization_pending';
	discord.issued = 0;
	discord.posts = 0;
	discord.creates = 0;
	discord.updates = 0;
	discord.deletes = 0;
	discord.settingsCalls = 0;
	discord.revoked = '';
	discord.refusals = 0;
	discord.user = 'listener';
	discord.expiredStatus = 404;
	discord.expiredBody = { message: 'Unknown Session', code: 10020 };
}

function answer(path: string, init: RequestInit): [number, unknown] {
	const authorization = new Headers(init.headers).get('authorization');
	const form = init.body instanceof URLSearchParams ? init.body : new URLSearchParams();
	if (path === '/oauth2/device/authorize') {
		assert.equal(form.get('scope'), 'openid sdk.social_layer_presence');
		const verification_uri_complete = 'https://discord.com/activate?user_code=ABCD';
		const code = { device_code: 'device', user_code: 'ABCD', verification_uri_complete };
		return [200, { ...code, interval: 0.05, expires_in: 300 }];
	}
	if (path === '/oauth2/token/revoke') {
		discord.revoked = form.get('token') ?? '';
		return [200, {}];
	}
	if (path === '/oauth2/token') {
		const renewing = form.get('grant_type') === 'refresh_token';
		const user = renewing ? users.get(form.get('refresh_token') ?? '') : discord.user;
		if (!user || (!renewing && discord.answer)) {
			return [400, { error: renewing ? 'invalid_grant' : discord.answer }];
		}
		const issued = ++discord.issued;
		const tokens = { access_token: `access-${issued}`, refresh_token: `refresh-${issued}` };
		for (const token of Object.values(tokens)) users.set(token, user);
		return [200, { ...tokens, expires_in: 604800 }];
	}
	const user = users.get(authorization?.slice('Bearer '.length) ?? '');
	if (!user) return [401, {}];
	if (path === '/users/@me') return [200, { id: `id-${user}`, username: user }];
	if (path === '/users/@me/settings') {
		assert.equal(init.method, 'PATCH');
		assert.deepEqual(JSON.parse(String(init.body)), {});
		discord.settingsCalls++;
		const configured = statuses.get(user) ?? 'dnd';
		if (typeof configured === 'string') return [200, { status: configured }];
		return [configured.status, configured.body ?? {}];
	}
	const body = JSON.parse(String(init.body)) as { token?: string; activities: Shown[] };
	if (path.endsWith('/delete')) {
		discord.deletes++;
		sessions.delete(body.token ?? '');
		return [204, undefined];
	}
	discord.posts++;
	const [activity] = body.activities;
	assert.ok(activity);
	if (body.token && expiredSessions.has(body.token)) {
		expiredSessions.delete(body.token);
		return [discord.expiredStatus, discord.expiredBody];
	}
	if (typeof activity.buttons?.[0] === 'object') return [400, { message: 'Invalid Form Body' }];
	if (discord.refusals > 0) {
		discord.refusals--;
		return [429, { retry_after: 0.1 }];
	}
	if (body.token) discord.updates++;
	else discord.creates++;
	const token = body.token ?? `${user}-${discord.posts}`;
	sessions.set(token, activity);
	return [200, { token }];
}

async function until(check: () => unknown) {
	for (let tries = 0; tries < 200; tries++) {
		if (await check()) return;
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	assert.fail(`Timed out waiting for ${check}`);
}

const dummyIO = {
	to: () => ({ emit: () => true })
} as unknown as MapleServer;

async function seedAccount(
	db: Harness['db'],
	userId: string,
	name: string,
	session: string | null = null
) {
	const now = new Date().toISOString();
	db.run('INSERT OR IGNORE INTO users (id, username) VALUES (?, ?)', [userId, userId]);
	db.run(
		'INSERT OR IGNORE INTO auth_user ("id", "name", "email", "emailVerified", "createdAt", "updatedAt", "username") VALUES (?, ?, ?, 1, ?, ?, ?)',
		[userId, userId, `${userId}@example.test`, now, now, userId]
	);
	const issued = ++discord.issued;
	const access = `access-${issued}`;
	const refresh = `refresh-${issued}`;
	users.set(access, name);
	users.set(refresh, name);
	const encrypted = await symmetricEncrypt({
		key: testEnv.BETTER_AUTH_SECRET,
		data: JSON.stringify({ access, refresh, expiresAt: Date.now() + 604800 * 1000 })
	});
	db.run(
		'INSERT INTO discord_accounts ("userId", "discordId", name, tokens, session) VALUES (?, ?, ?, ?, ?)',
		[userId, `id-${name}`, name, encrypted, session]
	);
}

function savedSession(userId: string) {
	return harness.db.all('SELECT session FROM discord_accounts WHERE "userId" = ?', [userId])[0]
		?.session;
}

function pause(ms: number) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withManager(
	name: string,
	timing: ConstructorParameters<typeof DiscordManager>[3],
	run: (manager: DiscordManager, userId: string) => Promise<void>,
	session: string | null = null
) {
	resetDiscord();
	const userId = `u-${name}`;
	const manager = new DiscordManager(harness.db, dummyIO, testEnv.BETTER_AUTH_SECRET, {
		settleMs: 20,
		...timing
	});
	try {
		await seedAccount(harness.db, userId, name, session);
		await run(manager, userId);
	} finally {
		manager.close();
		harness.db.run('DELETE FROM discord_accounts WHERE "userId" = ?', [userId]);
	}
}

async function shareThenHide(manager: DiscordManager, userId: string) {
	manager.show(userId, sampleActivity('Song'));
	await until(() => shown()[0]?.details === 'Song');
	manager.show(userId, null);
	await until(() => shown()[0]?.type === 6);
	assert.deepEqual(shown()[0], hiddenActivity);
	return [...sessions.keys()][0]!;
}

function sampleActivity(title: string): Activity {
	return {
		details: title,
		state: 'Artist',
		assets: { large_image: 'https://play.maple.music/web-app-manifest-512x512.png' },
		timestamps: { start: Date.now(), end: Date.now() + 180000 }
	};
}

before(async () => {
	globalThis.fetch = async (input, init = {}) => {
		const url = String(input);
		if (!url.startsWith('https://discord.com/')) return realFetch(input, init);
		const [status, body] = answer(url.replace('https://discord.com/api/v10', ''), init);
		if (status === 204) return new Response(null, { status });
		return Response.json(body, { status });
	};
	harness = await startMaple((config) => ({ ...config, rateLimit: false }));
});

after(async () => {
	globalThis.fetch = realFetch;
	await harness?.close();
});

test('shows playback on a connected Discord profile, keeps one session across pause and stop, until disconnected', async () => {
	resetDiscord();
	const { client, id } = await verifiedAccount(harness, 'sharer', 'sharer@example.test');
	const path = '/user/manage/me/discord';
	const names = async () => {
		const { accounts } = await json(await client.request(path));
		return (accounts as { name: string }[]).map(({ name }) => name);
	};
	const socket = client.socket();
	await next(socket, 'connect');
	const track = { playbackId: 'one', title: 'A', artist: 'Artist', album: 'Album', duration: 180 };
	const update = { playbackId: 'one', playing: true, position: 1 };
	assert.deepEqual(await socket.emitWithAck('playbackStart', track), { ok: true });
	assert.deepEqual(await names(), []);
	assert.equal((await harness.client().request(path)).status, 401);

	const denied = next(socket, 'discord');
	const signIn = await json(await client.post(path));
	assert.deepEqual(signIn, { url: 'https://discord.com/activate?user_code=ABCD', code: 'ABCD' });
	discord.answer = 'access_denied';
	assert.deepEqual(await denied, {
		accounts: [],
		error: 'Discord wasn’t connected. Try again.'
	});

	discord.answer = '';
	const connected = next(socket, 'discord');
	await client.post(path);
	const listener = { id: 'id-listener', name: 'listener' };
	assert.deepEqual(await connected, { accounts: [listener] });
	assert.deepEqual(await names(), ['listener']);
	const stored = () => String(harness.db.all('SELECT tokens FROM discord_accounts')[0]?.tokens);
	assert.equal(stored().includes('refresh-1'), false);

	await until(() => sessions.size);
	const [first] = shown();
	assert.equal(first?.details?.length, 2);
	assert.equal(first?.state, 'Artist');
	assert.equal(first?.status_display_type, 2);
	assert.deepEqual(Object.keys(first?.assets ?? {}), ['large_image']);
	assert.deepEqual(first?.buttons, ['Listen on Maple']);
	assert.equal(Number(first?.timestamps?.end) - Number(first?.timestamps?.start), 180000);
	assert.equal(discord.creates, 1);

	const upload = () => {
		const form = new FormData();
		form.append('playbackId', 'one');
		form.append('albumArt', new Blob([png], { type: 'image/png' }), 'cover');
		return client.request('/user/manage/me/albumArt', { method: 'PUT', body: form });
	};
	await upload();
	const cover = () => shown()[0]?.assets?.large_image ?? '';
	await until(() => cover().startsWith('https://api.maple.music/public/artwork/'));
	const original = cover();
	const local = (url: string) => realFetch(harness.base + new URL(url).pathname);
	assert.equal((await local(original)).status, 200);

	discord.refusals = 1;
	await upload();
	await until(() => cover() !== original);
	assert.equal(sessions.size, 1);
	const { posts } = discord;
	assert.deepEqual(await socket.emitWithAck('playbackUpdate', update), { ok: true });
	assert.equal((await local(cover())).status, 200);

	assert.equal(discord.posts, posts);
	const sessionBeforePause = [...sessions.keys()][0];
	const createsBeforePause = discord.creates;
	await socket.emitWithAck('playbackUpdate', { ...update, discord: false });
	await until(() => shown()[0]?.type === 6);
	assert.deepEqual(shown()[0], hiddenActivity);
	await socket.emitWithAck('playbackUpdate', { ...update, discord: true });
	await until(() => shown()[0]?.type === 2);
	assert.equal([...sessions.keys()][0], sessionBeforePause);
	assert.equal(discord.creates, createsBeforePause);
	assert.equal(discord.deletes, 0);

	await socket.emitWithAck('playbackUpdate', { ...update, playing: false });
	await until(() => shown()[0]?.type === 6);
	assert.equal(sessions.size, 1);
	assert.equal([...sessions.keys()][0], sessionBeforePause);
	assert.deepEqual(shown()[0], hiddenActivity);

	await socket.emitWithAck('playbackStop', { playbackId: 'one' });
	await new Promise((resolve) => setTimeout(resolve, 1800));
	assert.equal(sessions.size, 1);
	assert.equal([...sessions.keys()][0], sessionBeforePause);

	await socket.emitWithAck('playbackStart', { ...track, playbackId: 'resumed', title: 'Resumed' });
	await until(() => shown()[0]?.details === 'Resumed');
	assert.equal([...sessions.keys()][0], sessionBeforePause);
	assert.equal(discord.creates, createsBeforePause);

	socket.disconnect();
	await until(() => shown()[0]?.type === 6);
	assert.deepEqual(shown()[0], hiddenActivity);
	assert.equal([...sessions.keys()][0], sessionBeforePause);
	assert.equal(discord.deletes, 0);
	const reconnected = client.socket();
	await next(reconnected, 'connect');

	users.clear();
	const lost = next(reconnected, 'discord');
	await reconnected.emitWithAck('playbackStart', {
		...track,
		playbackId: 'two',
		title: 'Second'
	});
	assert.deepEqual(await lost, { accounts: [] });
	assert.deepEqual(await names(), []);
	sessions.clear();

	const again = next(reconnected, 'discord');
	await client.post(path);
	await again;
	await until(() => shown()[0]?.details === 'Second');

	harness.db.run('UPDATE discord_accounts SET "discordId" = name');
	const repeated = next(reconnected, 'discord');
	await client.post(path);
	assert.deepEqual(await repeated, {
		accounts: [listener],
		error: '@listener is already connected. To add another, switch accounts on Discord first.'
	});
	await until(() => harness.db.all('SELECT session FROM discord_accounts')[0]?.session);
	assert.equal(sessions.size, 1);
	const listenerToken = `refresh-${discord.issued}`;
	discord.user = 'second';
	const added = next(reconnected, 'discord');
	await client.post(path);
	assert.deepEqual(await added, { accounts: [listener, { id: 'id-second', name: 'second' }] });
	await until(() => sessions.size === 2);
	await reconnected.emitWithAck('playbackStart', {
		...track,
		playbackId: 'three',
		title: 'Third'
	});
	await until(() => shown().every(({ details }) => details === 'Third'));
	assert.equal(sessions.size, 2);

	const removed = await client.request(`${path}/id-listener`, { method: 'DELETE' });
	assert.equal(removed.status, 200);
	assert.deepEqual(await names(), ['second']);
	await until(() => sessions.size === 1 && discord.revoked === listenerToken);
	assert.ok([...sessions.keys()][0]?.startsWith('second-'));

	for (const number of [1, 2, 3, 4]) {
		harness.db.run(
			'INSERT INTO discord_accounts ("userId", "discordId", name, tokens) VALUES (?, ?, ?, ?)',
			[id, String(number), String(number), 'unreadable']
		);
	}
	assert.equal((await client.post(path)).status, 409);
	assert.equal((await client.request('/user/manage/me', { method: 'DELETE' })).status, 200);
	await until(() => sessions.size === 0);
	assert.equal(harness.db.all('SELECT 1 FROM discord_accounts WHERE "userId" = ?', [id]).length, 0);
	reconnected.close();
});

test('never creates a session when Invisible or status is unreadable, and tracks status changes', async () => {
	resetDiscord();
	statuses.set('ghost', 'invisible');
	statuses.set('broken', { status: 403, body: { message: 'Forbidden' } });
	const manager = new DiscordManager(harness.db, dummyIO, testEnv.BETTER_AUTH_SECRET, {
		settleMs: 25,
		statusCheckMs: 300,
		renewMs: 5000
	});
	try {
		await seedAccount(harness.db, 'u-status', 'ghost');
		await seedAccount(harness.db, 'u-broken', 'broken');

		manager.show('u-status', sampleActivity('Hidden Track'));
		manager.show('u-broken', sampleActivity('Unreadable Track'));
		await until(() => discord.settingsCalls >= 2);
		await new Promise((resolve) => setTimeout(resolve, 40));
		assert.equal(sessions.size, 0);
		assert.equal(discord.posts, 0);

		const checksBeforeHeartbeat = discord.settingsCalls;
		manager.show('u-status', sampleActivity('Hidden Track'));
		await new Promise((resolve) => setTimeout(resolve, 40));
		assert.equal(discord.settingsCalls, checksBeforeHeartbeat);
		assert.equal(sessions.size, 0);

		statuses.set('ghost', 'dnd');
		await until(() => sessions.size === 1);
		assert.equal(shown()[0]?.details, 'Hidden Track');
		assert.equal(discord.creates, 1);

		statuses.set('ghost', 'invisible');
		await until(() => sessions.size === 0);
		assert.equal(discord.deletes, 1);
	} finally {
		manager.close();
		harness.db.run('DELETE FROM discord_accounts WHERE "userId" IN (?, ?)', [
			'u-status',
			'u-broken'
		]);
	}
});

test('leaves a hidden session to expire without refreshing or deleting it', async () => {
	await withManager('expiry', { renewMs: 80, sessionMs: 700 }, async (manager, userId) => {
		manager.show(userId, null);
		await pause(60);
		assert.equal(discord.settingsCalls, 0);

		const token = await shareThenHide(manager, userId);
		const hiddenAt = Date.now();
		const { posts } = discord;
		await pause(300);
		manager.show(userId, null);
		assert.equal(savedSession(userId), token);

		await until(() => savedSession(userId) === null);
		assert.ok(Date.now() - hiddenAt >= 600);
		assert.equal(discord.posts, posts);
		assert.equal(discord.deletes, 0);

		manager.show(userId, sampleActivity('Later'));
		await until(() => shown().some(({ details }) => details === 'Later'));
		assert.equal(discord.creates, 2);
		assert.equal(discord.deletes, 0);
	});
});

test('expires a hidden session after 20 minutes by default', async (context) => {
	await withManager('minutes', { statusCheckMs: 60 * 60 * 1000 }, async (manager, userId) => {
		const token = await shareThenHide(manager, userId);
		await pause(50);
		const realNow = Date.now;
		let ahead = 19 * 60 * 1000;
		context.mock.method(Date, 'now', () => realNow() + ahead);
		manager.show(userId, null);
		await pause(100);
		assert.equal(savedSession(userId), token);

		ahead = 20 * 60 * 1000;
		manager.show(userId, null);
		await until(() => savedSession(userId) === null);
		assert.equal(discord.deletes, 0);
	});
});

test('renews a playing session and resumes on the same one while it is hidden', async () => {
	await withManager('resume', { renewMs: 80, sessionMs: 5000 }, async (manager, userId) => {
		const token = await shareThenHide(manager, userId);
		await pause(150);
		manager.show(userId, sampleActivity('Resumed'));
		await until(() => shown()[0]?.details === 'Resumed');
		const { updates } = discord;
		await until(() => discord.updates > updates);
		assert.deepEqual([...sessions.keys()], [token]);
		assert.equal(discord.creates, 1);
		assert.equal(discord.deletes, 0);
	});
});

test('deletes a hidden session as soon as the listener is invisible', async (context) => {
	const log = context.mock.method(console, 'log', () => {});
	await withManager('vanish', { statusCheckMs: 100 }, async (manager, userId) => {
		const token = await shareThenHide(manager, userId);
		const { settingsCalls } = discord;
		await until(() => discord.settingsCalls > settingsCalls + 1);
		assert.equal(discord.deletes, 0);
		statuses.set('vanish', 'invisible');
		await until(() => sessions.size === 0);
		await until(() => savedSession(userId) === null);
		assert.equal(discord.deletes, 1);
		const lines = log.mock.calls.map((call) => String(call.arguments[0]));
		assert.deepEqual(lines, ['[DISCORD] Deleting a session (invisible) answered 204']);
		assert.equal(lines.join().includes(token), false);
	});
});

for (const [kind, failure] of Object.entries({
	'server error': { status: 500 },
	forbidden: { status: 403 },
	'rate limit': { status: 429, body: { retry_after: 0.05 } },
	'unknown status': { status: 200, body: {} }
})) {
	test(`keeps a hidden session after one failed status check but not after four: ${kind}`, async (context) => {
		const log = context.mock.method(console, 'log', () => {});
		const name = `unread-${failure.status}`;
		const timing = { statusCheckMs: 150, retryMs: 40 };
		await withManager(name, timing, async (manager, userId) => {
			const token = await shareThenHide(manager, userId);
			let { settingsCalls } = discord;
			statuses.set(name, failure);
			await until(() => discord.settingsCalls > settingsCalls);
			statuses.set(name, 'dnd');
			await pause(400);
			assert.equal(savedSession(userId), token);
			assert.equal(discord.deletes, 0);

			settingsCalls = discord.settingsCalls;
			statuses.set(name, failure);
			await until(() => savedSession(userId) === null);
			assert.equal(discord.settingsCalls - settingsCalls, 4);
			assert.equal(discord.deletes, 1);
			assert.equal(
				log.mock.calls[0]?.arguments[0],
				'[DISCORD] Deleting a session (status unreadable) answered 204'
			);
		});
	});
}

test('hides a saved session once after a restart and keeps checking for invisible', async () => {
	const timing = { statusCheckMs: 150, sessionMs: 5000 };
	await withManager(
		'comeback',
		timing,
		async (manager, userId) => {
			sessions.set('saved', { type: 2 });
			manager.resume();
			await until(() => shown()[0]?.type === 6);
			const { settingsCalls } = discord;
			await until(() => discord.settingsCalls > settingsCalls + 1);
			assert.equal(discord.posts, 1);
			assert.equal(discord.creates, 0);
			assert.equal(discord.deletes, 0);
			assert.equal(savedSession(userId), 'saved');
			statuses.set('comeback', 'invisible');
			await until(() => savedSession(userId) === null);
			assert.equal(discord.deletes, 1);
		},
		'saved'
	);
});

test('forgets a saved session that ran out before a restart, and deletes one if invisible', async () => {
	await withManager(
		'late',
		{},
		async (manager, userId) => {
			expiredSessions.add('gone');
			manager.resume();
			await until(() => savedSession(userId) === null);
			assert.equal(discord.creates, 0);
			assert.equal(discord.deletes, 0);
		},
		'gone'
	);
	await withManager(
		'unseen',
		{},
		async (manager, userId) => {
			statuses.set('unseen', 'invisible');
			manager.resume();
			await until(() => savedSession(userId) === null);
			assert.equal(discord.posts, 0);
			assert.equal(discord.deletes, 1);
		},
		'saved'
	);
});

test('unlinking deletes a hidden session and revokes access', async () => {
	await withManager('unlink', {}, async (manager, userId) => {
		await shareThenHide(manager, userId);
		manager.disconnect(userId, 'id-unlink');
		await until(() => sessions.size === 0 && discord.revoked);
		assert.equal(discord.deletes, 1);
	});
});

test('PlaybackManager hides on pause, stop, disconnect and sharing off, and ignores a non-owner close', async () => {
	const seen: unknown[] = [];
	const mockDiscordManager = {
		show: (_userId: string, presence: unknown) => seen.push(presence),
		accounts: () => []
	} as unknown as DiscordManager;
	const profiles = new ProfileManager(harness.db);
	const friendships = new FriendshipManager(harness.db, dummyIO);
	const links = createArtworkLinks(testEnv.BETTER_AUTH_SECRET, harness.base);
	const playback = new PlaybackManager(dummyIO, profiles, friendships, links, mockDiscordManager);
	const userId = 'u-pm-map';
	const now = new Date().toISOString();
	harness.db.run('INSERT OR IGNORE INTO users (id, username) VALUES (?, ?)', [userId, userId]);
	harness.db.run(
		'INSERT OR IGNORE INTO auth_user ("id", "name", "email", "emailVerified", "createdAt", "updatedAt", "username") VALUES (?, ?, ?, 1, ?, ?, ?)',
		[userId, userId, `${userId}@example.test`, now, now, userId]
	);
	const makeSocket = () =>
		({
			data: { user: { kind: 'web', id: userId, sessionId: 's1' } },
			emit: () => true
		}) as unknown as Parameters<typeof playback.start>[0];
	const owner = makeSocket();
	const bystander = makeSocket();
	const track = {
		playbackId: 'p1',
		title: 'Title',
		artist: 'Artist',
		album: 'Album',
		duration: 120,
		playing: true,
		position: 0,
		playbackRate: 1,
		discord: true
	};
	try {
		assert.equal(playback.start(owner, track), true);
		assert.equal(typeof seen.at(-1), 'object');

		assert.equal(
			playback.update(owner, {
				playbackId: 'p1',
				playing: false,
				position: 10,
				playbackRate: 1,
				duration: 120
			}),
			true
		);
		assert.equal(seen.at(-1), null);

		playback.disconnect(bystander, 'client namespace disconnect');
		assert.equal(seen.length, 2);

		playback.disconnect(owner, 'client namespace disconnect');
		assert.equal(seen.length, 3);
		assert.equal(seen.at(-1), null);

		const owner2 = makeSocket();
		assert.equal(playback.start(owner2, { ...track, playbackId: 'p2' }), true);
		const update = { ...track, playbackId: 'p2' };
		assert.equal(playback.update(owner2, { ...update, discord: false }), true);
		assert.equal(seen.at(-1), null);
		assert.equal(playback.update(owner2, { ...update, discord: true }), true);
		assert.notEqual(seen.at(-1), null);
		assert.equal(playback.stop(owner2, { playbackId: 'p2' }), true);
		assert.equal(seen.at(-1), null);
		playback.disconnect(owner2, 'transport close');
		assert.equal(seen.length, 7);
	} finally {
		harness.db.run('DELETE FROM users WHERE id = ?', [userId]);
	}
});

test('handles expired session tokens when playing, paused, or newly Invisible', async () => {
	resetDiscord();
	statuses.set('stale', 'dnd');
	const manager = new DiscordManager(harness.db, dummyIO, testEnv.BETTER_AUTH_SECRET, {
		settleMs: 20,
		statusCheckMs: 5000,
		renewMs: 5000
	});
	try {
		await seedAccount(harness.db, 'u-stale', 'stale', 'old-session');
		expiredSessions.add('old-session');

		manager.show('u-stale', sampleActivity('After Expiry'));
		await until(() => shown()[0]?.details === 'After Expiry');
		assert.equal(sessions.size, 1);
		assert.equal(discord.creates, 1);
		assert.deepEqual(shown()[0]?.buttons, ['Listen on Maple']);

		const liveToken = [...sessions.keys()][0]!;
		expiredSessions.add(liveToken);
		sessions.delete(liveToken);
		discord.expiredStatus = 400;
		discord.expiredBody = { message: 'Invalid authentication token', code: 50014 };
		statuses.set('stale', 'invisible');

		manager.show('u-stale', sampleActivity('Should Not Recreate'));
		await until(
			() =>
				harness.db.all('SELECT session FROM discord_accounts WHERE "userId" = ?', ['u-stale'])[0]
					?.session === null
		);
		await new Promise((resolve) => setTimeout(resolve, 80));
		assert.equal(sessions.size, 0);
		assert.equal(discord.creates, 1);

		harness.db.run('UPDATE discord_accounts SET session = ? WHERE "userId" = ?', [
			'paused-expired',
			'u-stale'
		]);
		expiredSessions.add('paused-expired');
		statuses.set('stale', 'dnd');
		manager.show('u-stale', null);
		await until(
			() =>
				harness.db.all('SELECT session FROM discord_accounts WHERE "userId" = ?', ['u-stale'])[0]
					?.session === null
		);
		await new Promise((resolve) => setTimeout(resolve, 80));
		assert.equal(sessions.size, 0);
		assert.equal(discord.creates, 1);
	} finally {
		manager.close();
		harness.db.run('DELETE FROM discord_accounts WHERE "userId" = ?', ['u-stale']);
	}
});

test('handles several linked accounts with independent statuses', async () => {
	resetDiscord();
	statuses.set('acc-dnd', 'dnd');
	statuses.set('acc-inv', 'invisible');
	statuses.set('acc-on', 'online');
	const manager = new DiscordManager(harness.db, dummyIO, testEnv.BETTER_AUTH_SECRET, {
		settleMs: 20,
		statusCheckMs: 120,
		renewMs: 5000
	});
	try {
		await seedAccount(harness.db, 'u-multi', 'acc-dnd');
		await seedAccount(harness.db, 'u-multi', 'acc-inv');
		await seedAccount(harness.db, 'u-multi', 'acc-on');

		manager.show('u-multi', sampleActivity('Multi Track'));
		await until(() => sessions.size === 2);
		const keys = [...sessions.keys()];
		assert.ok(keys.some((key) => key.startsWith('acc-dnd-')));
		assert.ok(keys.some((key) => key.startsWith('acc-on-')));
		assert.equal(
			keys.some((key) => key.startsWith('acc-inv-')),
			false
		);

		const onToken = keys.find((key) => key.startsWith('acc-on-'))!;
		statuses.set('acc-dnd', 'invisible');
		statuses.set('acc-inv', 'idle');

		await until(
			() =>
				sessions.size === 2 &&
				[...sessions.keys()].some((key) => key.startsWith('acc-inv-')) &&
				![...sessions.keys()].some((key) => key.startsWith('acc-dnd-'))
		);
		assert.equal(sessions.has(onToken), true);
	} finally {
		manager.close();
		harness.db.run('DELETE FROM discord_accounts WHERE "userId" = ?', ['u-multi']);
	}
});

test('reuses persisted sessions across an API restart without creating extra sessions', async () => {
	resetDiscord();
	statuses.set('restarted', 'dnd');
	const firstManager = new DiscordManager(harness.db, dummyIO, testEnv.BETTER_AUTH_SECRET, {
		settleMs: 20,
		statusCheckMs: 5000,
		renewMs: 5000
	});
	try {
		await seedAccount(harness.db, 'u-restart', 'restarted');
		firstManager.show('u-restart', sampleActivity('Before Restart'));
		await until(() => shown()[0]?.details === 'Before Restart');
		const persistedToken = [...sessions.keys()][0]!;
		assert.equal(discord.creates, 1);
		firstManager.close();

		const secondManager = new DiscordManager(harness.db, dummyIO, testEnv.BETTER_AUTH_SECRET, {
			settleMs: 20,
			statusCheckMs: 5000,
			renewMs: 5000
		});
		try {
			secondManager.show('u-restart', sampleActivity('After Restart'));
			await until(() => shown()[0]?.details === 'After Restart');
			assert.equal(sessions.size, 1);
			assert.equal([...sessions.keys()][0], persistedToken);
			assert.equal(discord.creates, 1);
		} finally {
			secondManager.close();
		}

		statuses.set('restarted', 'invisible');
		const thirdManager = new DiscordManager(harness.db, dummyIO, testEnv.BETTER_AUTH_SECRET, {
			settleMs: 20,
			statusCheckMs: 5000,
			renewMs: 5000
		});
		try {
			thirdManager.show('u-restart', sampleActivity('Invisible After Restart'));
			await until(() => sessions.size === 0);
			assert.equal(discord.creates, 1);
			assert.equal(discord.deletes, 1);
		} finally {
			thirdManager.close();
		}
	} finally {
		harness.db.run('DELETE FROM discord_accounts WHERE "userId" = ?', ['u-restart']);
	}
});

async function withPlayback(
	name: string,
	timing: ConstructorParameters<typeof DiscordManager>[3],
	run: (context: {
		playback: PlaybackManager;
		manager: DiscordManager;
		userId: string;
		socket: () => MapleSocket;
	}) => Promise<void>
) {
	await withManager(name, timing, async (manager, userId) => {
		const playback = new PlaybackManager(
			dummyIO,
			new ProfileManager(harness.db),
			new FriendshipManager(harness.db, dummyIO),
			createArtworkLinks(testEnv.BETTER_AUTH_SECRET, harness.base),
			manager
		);
		const socket = () =>
			({
				data: { user: { kind: 'web', id: userId, sessionId: 's1' } },
				emit: () => true
			}) as unknown as MapleSocket;
		try {
			await run({ playback, manager, userId, socket });
		} finally {
			playback.end(userId);
		}
	});
}

function playing(playbackId: string, duration: number | null, position = 0) {
	return {
		playbackId,
		title: 'Dropped',
		artist: 'Artist',
		album: 'Album',
		duration,
		playing: true,
		position,
		playbackRate: 1
	};
}

test('keeps the song up after a drop until it would have ended, then hides it', async () => {
	await withPlayback('drop', {}, async ({ playback, socket }) => {
		const owner = socket();
		playback.start(owner, { ...playing('d1', 12, 8), playbackRate: 2 });
		await until(() => shown()[0]?.details === 'Dropped');
		const { posts } = discord;
		playback.disconnect(owner, 'ping timeout');
		await pause(1000);
		assert.equal(shown()[0]?.details, 'Dropped');
		assert.equal(discord.posts, posts);
		await until(() => shown()[0]?.type === 6);
		assert.equal(discord.creates, 1);
		assert.equal(discord.deletes, 0);
	});
});

test('makes no extra Discord calls when a dropped phone comes back', async () => {
	await withPlayback('return', {}, async ({ playback, socket }) => {
		const owner = socket();
		playback.start(owner, playing('r1', 180));
		await until(() => shown()[0]?.details === 'Dropped');
		const { posts } = discord;
		playback.disconnect(owner, 'transport close');
		await pause(100);
		const returned = socket();
		assert.equal(playback.start(returned, { ...playing('r1', 180, 0.1), resume: true }), true);
		playback.disconnect(owner, 'transport close');
		await pause(150);
		assert.equal(discord.posts, posts);
		assert.equal(shown()[0]?.details, 'Dropped');
		assert.equal(playback.stop(returned, { playbackId: 'r1' }), true);
		await until(() => shown()[0]?.type === 6);
	});
});

test('keeps checking for invisible while a dropped song is still up', async (context) => {
	context.mock.method(console, 'log', () => {});
	await withPlayback('dropghost', { statusCheckMs: 100 }, async ({ playback, socket }) => {
		const owner = socket();
		playback.start(owner, playing('g1', 180));
		await until(() => shown()[0]?.details === 'Dropped');
		playback.disconnect(owner, 'transport close');
		await pause(150);
		assert.equal(sessions.size, 1);
		statuses.set('dropghost', 'invisible');
		await until(() => sessions.size === 0);
		assert.equal(discord.deletes, 1);
	});
});

test('refreshing ends the session, shares the song on a new one and limits repeats', async (context) => {
	context.mock.method(console, 'log', () => {});
	await withManager('fresh', { refreshMs: 300 }, async (manager, userId) => {
		manager.show(userId, sampleActivity('Song'));
		await until(() => shown()[0]?.details === 'Song');
		const token = [...sessions.keys()][0];
		const results = await Promise.all([
			manager.refresh(userId, 'id-fresh'),
			manager.refresh(userId, 'id-fresh')
		]);
		assert.deepEqual(results, ['refreshed', 'wait']);
		assert.equal(discord.deletes, 1);
		assert.equal(discord.creates, 2);
		assert.equal(sessions.size, 1);
		assert.equal(shown()[0]?.details, 'Song');
		assert.notEqual([...sessions.keys()][0], token);
		assert.equal(await manager.refresh(userId, 'id-other'), 'missing');

		manager.show(userId, null);
		await until(() => shown()[0]?.type === 6);
		await pause(300);
		assert.equal(await manager.refresh(userId, 'id-fresh'), 'refreshed');
		assert.equal(sessions.size, 0);
		assert.equal(savedSession(userId), null);
		assert.equal(discord.creates, 2);
	});
});

test('refreshing while invisible shares nothing, and reports a failure', async (context) => {
	context.mock.method(console, 'log', () => {});
	await withManager('shy', { refreshMs: 0 }, async (manager, userId) => {
		statuses.set('shy', 'invisible');
		manager.show(userId, sampleActivity('Secret'));
		await until(() => discord.settingsCalls);
		await pause(50);
		assert.equal(await manager.refresh(userId, 'id-shy'), 'refreshed');
		assert.equal(discord.posts, 0);
		statuses.set('shy', { status: 500 });
		assert.equal(await manager.refresh(userId, 'id-shy'), 'failed');
		assert.equal(discord.posts, 0);
	});
});

test('refreshing during an update leaves exactly one session', async (context) => {
	context.mock.method(console, 'log', () => {});
	await withManager('overlap', {}, async (manager, userId) => {
		manager.show(userId, sampleActivity('Song'));
		await until(() => discord.settingsCalls);
		assert.equal(await manager.refresh(userId, 'id-overlap'), 'refreshed');
		await pause(100);
		assert.equal(sessions.size, 1);
		assert.equal(savedSession(userId), [...sessions.keys()][0]);
	});
});

test('the refresh endpoint needs a sign-in, a linked account and a pause between presses', async (context) => {
	context.mock.method(console, 'log', () => {});
	resetDiscord();
	const { client, id } = await verifiedAccount(harness, 'presser', 'presser@example.test');
	const path = '/user/manage/me/discord/id-presser/refresh';
	assert.equal((await harness.client().post(path)).status, 401);
	assert.equal((await client.post(path)).status, 404);
	await seedAccount(harness.db, id, 'presser', 'old');
	sessions.set('old', hiddenActivity);
	assert.equal((await client.post(path)).status, 200);
	assert.equal(sessions.size, 0);
	const limited = await client.post(path);
	assert.equal(limited.status, 429);
	assert.equal((await json(limited)).error, 'Wait a minute before refreshing again.');
	assert.equal(discord.deletes, 1);
	const realNow = Date.now;
	let ahead = 55 * 1000;
	context.mock.method(Date, 'now', () => realNow() + ahead);
	assert.equal((await client.post(path)).status, 429);
	ahead = 60 * 1000;
	assert.equal((await client.post(path)).status, 200);
	harness.db.run('DELETE FROM discord_accounts WHERE "userId" = ?', [id]);
});

test('re-checks status before posting on playback changes and polls faster while a session is active', async (context) => {
	context.mock.method(console, 'log', () => {});
	await withManager(
		'tight',
		{ statusCheckMs: 5000, activeStatusCheckMs: 5000 },
		async (manager, userId) => {
			manager.show(userId, sampleActivity('First'));
			await until(() => shown()[0]?.details === 'First');
			const { posts } = discord;

			statuses.set('tight', 'invisible');
			manager.show(userId, null);
			await until(() => sessions.size === 0);
			assert.equal(discord.posts, posts);
			assert.equal(discord.deletes, 1);
		}
	);

	await withManager(
		'fastpoll',
		{ statusCheckMs: 5000, activeStatusCheckMs: 120 },
		async (manager, userId) => {
			manager.show(userId, sampleActivity('Active'));
			await until(() => shown()[0]?.details === 'Active');

			statuses.set('fastpoll', 'invisible');
			await until(() => sessions.size === 0);
			assert.equal(discord.deletes, 1);

			const checksAfterDelete = discord.settingsCalls;
			await pause(300);
			assert.equal(discord.settingsCalls, checksAfterDelete);
		}
	);
});
