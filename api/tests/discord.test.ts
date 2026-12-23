import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { json, next, startMaple, verifiedAccount, type Harness } from './harness.js';

interface Shown {
	details: string;
	state?: string;
	buttons?: unknown[];
	assets: { large_image: string };
	timestamps: { start: string; end?: string };
}

const png = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
	'base64'
);
const realFetch = globalThis.fetch;
const sessions = new Map<string, Shown>();
const discord = { answer: 'authorization_pending', issued: 0, posts: 0, revoked: '', refusals: 0 };
let harness: Harness;

function shown() {
	return [...sessions.values()];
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
		if (renewing ? form.get('refresh_token') !== `refresh-${discord.issued}` : discord.answer) {
			return [400, { error: renewing ? 'invalid_grant' : discord.answer }];
		}
		const issued = ++discord.issued;
		const tokens = { access_token: `access-${issued}`, refresh_token: `refresh-${issued}` };
		return [200, { ...tokens, expires_in: 604800 }];
	}
	if (authorization !== `Bearer access-${discord.issued}`) return [401, {}];
	if (path === '/users/@me') return [200, { username: 'listener' }];
	const body = JSON.parse(String(init.body)) as { token?: string; activities: Shown[] };
	if (path.endsWith('/delete')) {
		sessions.delete(body.token ?? '');
		return [200, {}];
	}
	discord.posts++;
	const [activity] = body.activities;
	assert.ok(activity);
	if (typeof activity.buttons?.[0] === 'object') return [400, { message: 'Invalid Form Body' }];
	if (discord.refusals > 0) {
		discord.refusals--;
		return [429, { retry_after: 0.1 }];
	}
	const token = body.token ?? `session-${discord.posts}`;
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

before(async () => {
	globalThis.fetch = async (input, init = {}) => {
		const url = String(input);
		if (!url.startsWith('https://discord.com/')) return realFetch(input, init);
		const [status, body] = answer(url.replace('https://discord.com/api/v10', ''), init);
		return Response.json(body, { status });
	};
	harness = await startMaple((config) => ({ ...config, rateLimit: false }));
});

after(async () => {
	globalThis.fetch = realFetch;
	await harness?.close();
});

test('shows playback on a connected Discord profile until it is disconnected', async () => {
	const { client, id } = await verifiedAccount(harness, 'sharer', 'sharer@example.test');
	const path = '/user/manage/me/discord';
	const name = async () => (await json(await client.request(path))).name;
	const socket = client.socket();
	await next(socket, 'connect');
	const track = { playbackId: 'one', title: 'A', artist: 'Artist', album: 'Album', duration: 180 };
	const update = { playbackId: 'one', playing: true, position: 1 };
	assert.deepEqual(await socket.emitWithAck('playbackStart', track), { ok: true });
	assert.equal(await name(), null);
	assert.equal((await harness.client().request(path)).status, 401);

	const denied = next(socket, 'discord');
	const signIn = await json(await client.post(path));
	assert.deepEqual(signIn, { url: 'https://discord.com/activate?user_code=ABCD', code: 'ABCD' });
	discord.answer = 'access_denied';
	assert.deepEqual(await denied, { name: null, error: 'Discord wasn’t connected. Try again.' });

	discord.answer = '';
	const connected = next(socket, 'discord');
	await client.post(path);
	assert.deepEqual(await connected, { name: 'listener' });
	assert.equal(await name(), 'listener');
	const stored = () => String(harness.db.all('SELECT tokens FROM discord_accounts')[0]?.tokens);
	assert.equal(stored().includes('refresh-1'), false);

	await until(() => sessions.size);
	const [first] = shown();
	assert.equal(first?.details.length, 2);
	assert.equal(first?.state, 'Artist');
	assert.deepEqual(Object.keys(first?.assets ?? {}), ['large_image']);
	assert.deepEqual(first?.buttons, ['Listen on Maple']);
	assert.equal(Number(first?.timestamps.end) - Number(first?.timestamps.start), 180000);

	const upload = () => {
		const form = new FormData();
		form.append('playbackId', 'one');
		form.append('albumArt', new Blob([png], { type: 'image/png' }), 'cover');
		return client.request('/user/manage/me/albumArt', { method: 'PUT', body: form });
	};
	await upload();
	const cover = () => shown()[0]?.assets.large_image ?? '';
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

	await socket.emitWithAck('playbackUpdate', { ...update, discord: false });
	await until(() => sessions.size === 0);
	assert.equal(discord.posts, posts);
	await socket.emitWithAck('playbackUpdate', { ...update, discord: true });
	await until(() => sessions.size === 1);
	await socket.emitWithAck('playbackUpdate', { ...update, playing: false });
	await until(() => sessions.size === 0);

	discord.issued++;
	const lost = next(socket, 'discord');
	await socket.emitWithAck('playbackStart', { ...track, playbackId: 'two', title: 'Second' });
	assert.deepEqual(await lost, { name: null });
	assert.equal(await name(), null);

	const again = next(socket, 'discord');
	await client.post(path);
	await again;
	await until(() => shown()[0]?.details === 'Second');
	assert.equal((await client.request(path, { method: 'DELETE' })).status, 200);
	assert.equal(await name(), null);
	await until(() => sessions.size === 0 && discord.revoked === `refresh-${discord.issued}`);

	await client.post(path);
	await until(() => sessions.size === 1);
	assert.equal((await client.request('/user/manage/me', { method: 'DELETE' })).status, 200);
	await until(() => sessions.size === 0);
	assert.equal(harness.db.all('SELECT 1 FROM discord_accounts WHERE "userId" = ?', [id]).length, 0);
});
