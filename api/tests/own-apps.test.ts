import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import test from 'node:test';
import { promisify } from 'node:util';
import { io as connect } from 'socket.io-client';
import { pruneTokens } from '../auth/links.js';
import { json, next, startMaple, testEnv, verifiedAccount, type Harness } from './harness.js';

const run = promisify(execFile);
const deviceGrant = 'urn:ietf:params:oauth:grant-type:device_code';
const png = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
	'base64'
);

type Account = Awaited<ReturnType<typeof verifiedAccount>>;

function start() {
	return startMaple((config) => ({ ...config, rateLimit: false }));
}

function put({ client }: Account, target: string, body: unknown) {
	return client.request(target, {
		method: 'PUT',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(body)
	});
}

function icon({ client }: Account, clientId: string, image: Buffer) {
	const body = new FormData();
	body.append('icon', new Blob([new Uint8Array(image)]), 'icon.png');
	return client.request(`/user/apps/${clientId}/icon`, { method: 'PUT', body });
}

function post(harness: Harness, target: string, body: Record<string, string>) {
	return fetch(new URL(target, harness.base), {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams(body)
	});
}

async function create({ client }: Account, input: object = {}) {
	const response = await client.post('/user/apps', {
		name: 'Kitchen speaker',
		website: null,
		scopes: ['connect:device'],
		...input
	});
	assert.equal(response.status, 201, await response.clone().text());
	return (await response.json()) as { clientId: string; scopes: string[]; users: number };
}

async function link(harness: Harness, { client }: Account, clientId: string, scope: string) {
	const code = await json(
		await post(harness, '/api/auth/device/code', { client_id: clientId, scope })
	);
	await client.request(`/api/auth/device?user_code=${code.user_code}`);
	await client.post('/api/auth/device/approve', { userCode: code.user_code });
	const response = await post(harness, '/api/auth/oauth2/token', {
		grant_type: deviceGrant,
		device_code: String(code.device_code),
		client_id: clientId
	});
	assert.equal(response.status, 200, await response.clone().text());
	return (await response.json()) as { access_token: string; refresh_token: string };
}

function appSocket(harness: Harness, token: string) {
	return connect(harness.base, {
		reconnection: false,
		forceNew: true,
		transports: ['websocket'],
		extraHeaders: { authorization: `Bearer ${token}` }
	});
}

test('lets a user make an app that others can link', async () => {
	const harness = await start();
	try {
		const maker = await verifiedAccount(harness, 'maker', 'maker@example.test');
		const user = await verifiedAccount(harness, 'user', 'user@example.test');
		const app = await create(maker, { website: 'https://example.com/app' });
		assert.match(app.clientId, /^[0-9a-f]{32}$/);
		await link(harness, user, app.clientId, 'offline_access connect:device');
		await link(harness, user, app.clientId, 'offline_access connect:device');
		const [listed] = (await (await maker.client.request('/user/apps')).json()) as object[];
		assert.deepEqual(
			{ ...listed, createdAt: '' },
			{
				clientId: app.clientId,
				name: 'Kitchen speaker',
				icon: null,
				website: 'https://example.com/app',
				scopes: ['connect:device'],
				users: 1,
				blocked: false,
				createdAt: '',
				token: null
			}
		);
		const refused = await post(harness, '/api/auth/device/code', {
			client_id: app.clientId,
			scope: 'offline_access connect:remote'
		});
		assert.equal((await json(refused)).error, 'invalid_scope');
	} finally {
		await harness.close();
	}
});

test('checks names, websites, permissions and the app limit', async () => {
	const harness = await start();
	try {
		const maker = await verifiedAccount(harness, 'rules', 'rules@example.test');
		for (const input of [
			{ name: '' },
			{ name: 'Maple' },
			{ name: ' m a p l e Radio' },
			{ name: 'Ｍáple Connect' },
			{ name: 'Speaker\u202e' },
			{ name: 'x'.repeat(41) },
			{ website: 'http://example.com' },
			{ website: 'javascript:alert(1)' },
			{ website: 'example.com' },
			{ scopes: ['transfers:send'] }
		]) {
			const body = { name: 'Fine', website: null, scopes: [], ...input };
			const response = await maker.client.post('/user/apps', body);
			assert.equal(response.status, 400, JSON.stringify(input));
		}
		await create(maker, { name: 'Remote for Maple' });
		for (let i = 1; i < 10; i++) await create(maker, { name: `App ${i}` });
		const extra = await maker.client.post('/user/apps', { name: 'One', website: null, scopes: [] });
		assert.equal(extra.status, 409);
		assert.equal((await harness.client().request('/user/apps')).status, 401);
	} finally {
		await harness.close();
	}
});

test('keeps apps private to their owner and away from linked apps', async () => {
	const harness = await start();
	try {
		const maker = await verifiedAccount(harness, 'owner', 'owner@example.test');
		const other = await verifiedAccount(harness, 'other', 'other@example.test');
		const { clientId } = await create(maker);
		const body = { name: 'Stolen', website: null, scopes: [] };
		assert.deepEqual(await (await other.client.request('/user/apps')).json(), []);
		assert.equal((await other.client.request(`/user/apps/${clientId}`)).status, 404);
		assert.equal((await put(other, `/user/apps/${clientId}`, body)).status, 404);
		assert.equal((await icon(other, clientId, png)).status, 404);
		for (const target of [`/user/apps/${clientId}`, `/user/apps/${clientId}/icon`]) {
			assert.equal((await other.client.request(target, { method: 'DELETE' })).status, 404);
		}
		assert.equal((await put(maker, '/user/apps/maple-radio', body)).status, 404);

		const { access_token } = await link(harness, maker, clientId, 'offline_access');
		const asApp = await fetch(new URL('/user/apps', harness.base), {
			headers: { authorization: `Bearer ${access_token}` }
		});
		assert.equal(asApp.status, 403);
	} finally {
		await harness.close();
	}
});

test('takes removed permissions away from existing links', async () => {
	const harness = await start();
	try {
		const maker = await verifiedAccount(harness, 'narrow', 'narrow@example.test');
		const { clientId } = await create(maker, { scopes: ['listening:read', 'connect:device'] });
		const scope = 'offline_access listening:read connect:device';
		const tokens = await link(harness, maker, clientId, scope);
		const me = async (token: string) =>
			Object.keys(
				await json(
					await fetch(new URL('/get/me', harness.base), {
						headers: { authorization: `Bearer ${token}` }
					})
				)
			);
		assert.ok((await me(tokens.access_token)).includes('listening'));
		const socket = appSocket(harness, tokens.access_token);
		await next(socket, 'connect');
		const closed = next(socket, 'disconnect');
		const renamed = { name: 'Renamed', website: null, scopes: ['connect:device'] };
		assert.equal((await put(maker, `/user/apps/${clientId}`, renamed)).status, 200);
		await closed;
		assert.equal((await me(tokens.access_token)).includes('listening'), false);

		const refreshed = await post(harness, '/api/auth/oauth2/token', {
			grant_type: 'refresh_token',
			refresh_token: tokens.refresh_token,
			client_id: clientId
		});
		assert.equal(refreshed.status, 200, await refreshed.clone().text());
		assert.equal((await json(refreshed)).scope, 'offline_access connect:device');
	} finally {
		await harness.close();
	}
});

test('stores icons and unlinks everyone when an app is deleted', async () => {
	const harness = await start();
	try {
		const maker = await verifiedAccount(harness, 'icons', 'icons@example.test');
		const user = await verifiedAccount(harness, 'fan', 'fan@example.test');
		const { clientId } = await create(maker);
		assert.equal((await icon(maker, clientId, Buffer.from('<svg/>'))).status, 400);
		assert.equal((await icon(maker, clientId, Buffer.alloc(1024 * 1024 + 1))).status, 413);
		assert.equal((await icon(maker, clientId, png)).status, 200);
		const { icon: path } = await json(await maker.client.request(`/user/apps/${clientId}`));
		const image = await fetch(new URL(String(path), harness.base));
		assert.equal(image.headers.get('content-type'), 'image/png');
		assert.deepEqual(Buffer.from(await image.arrayBuffer()), png);

		const tokens = await link(harness, user, clientId, 'offline_access connect:device');
		const socket = appSocket(harness, tokens.access_token);
		await next(socket, 'connect');
		const closed = next(socket, 'disconnect');
		const deleted = await maker.client.request(`/user/apps/${clientId}`, { method: 'DELETE' });
		assert.equal(deleted.status, 200);
		await closed;
		assert.deepEqual(await (await user.client.request('/api/auth/linked-apps')).json(), []);
		assert.equal((await fetch(new URL(String(path), harness.base))).status, 404);
	} finally {
		await harness.close();
	}
});

test('gives the owner a personal token with the permissions the app has now', async () => {
	const harness = await start();
	try {
		const maker = await verifiedAccount(harness, 'self', 'self@example.test');
		const other = await verifiedAccount(harness, 'nosy', 'nosy@example.test');
		const { clientId } = await create(maker);
		const target = `/user/apps/${clientId}/token`;
		const make = async () => {
			const response = await maker.client.post(target);
			assert.equal(response.status, 201);
			return String((await json(response)).token);
		};
		const as = (token: string, path = '/get/me') =>
			fetch(new URL(path, harness.base), { headers: { authorization: `Bearer ${token}` } });
		assert.equal((await other.client.post(target)).status, 404);
		assert.equal((await maker.client.post('/user/apps/maple-radio/token')).status, 404);

		const token = await make();
		assert.match(token, /^maple_[\w-]{43}$/);
		const me = await json(await as(token));
		assert.equal(me.id, maker.id);
		assert.equal('listening' in me, false);
		assert.equal((await as(token, '/user/apps')).status, 403);
		assert.equal((await as(token, '/api/auth/list-sessions')).status, 401);
		assert.equal((await as(`${token}x`)).status, 401);
		assert.equal(
			JSON.stringify(harness.db.all('SELECT * FROM auth_app_link')).includes(token),
			false
		);

		const app = (await json(await maker.client.request(`/user/apps/${clientId}`))) as {
			users: number;
			token: { lastUsedAt: string | null };
		};
		assert.equal(app.users, 0);
		assert.notEqual(app.token.lastUsedAt, null);
		const [linked] = (await (await maker.client.request('/api/auth/linked-apps')).json()) as {
			id: string;
			personal: boolean;
			scopes: string[];
		}[];
		assert.equal(linked?.personal, true);
		assert.deepEqual(linked?.scopes, ['connect:device']);

		const socket = appSocket(harness, token);
		await next(socket, 'connect');
		const registration = {
			id: crypto.randomUUID(),
			name: 'Script',
			capabilities: { control: true }
		};
		assert.equal((await socket.emitWithAck('peer:register', registration)).ok, true);
		const narrowed = next(socket, 'disconnect');
		const scopes = ['listening:read'];
		await put(maker, `/user/apps/${clientId}`, { name: 'Renamed', website: null, scopes });
		await narrowed;
		assert.equal('listening' in (await json(await as(token))), true);

		const again = appSocket(harness, token);
		await next(again, 'connect');
		const replaced = next(again, 'disconnect');
		const second = await make();
		await replaced;
		assert.equal((await as(token)).status, 401);
		assert.equal((await as(second)).status, 200);
		assert.equal(harness.db.all('SELECT id FROM auth_app_link').length, 1);

		const removed = await maker.client.request(target, { method: 'DELETE' });
		assert.equal(removed.status, 200);
		assert.equal((await maker.client.request(target, { method: 'DELETE' })).status, 404);
		assert.equal((await as(second)).status, 401);
	} finally {
		await harness.close();
	}
});

test('keeps personal tokens and links apart', async () => {
	const harness = await start();
	try {
		const maker = await verifiedAccount(harness, 'both', 'both@example.test');
		const { clientId } = await create(maker);
		const created = await maker.client.post(`/user/apps/${clientId}/token`);
		const token = String((await json(created)).token);
		const linked = await link(harness, maker, clientId, 'offline_access connect:device');
		const as = async (value: string) =>
			(
				await fetch(new URL('/get/me', harness.base), {
					headers: { authorization: `Bearer ${value}` }
				})
			).status;
		pruneTokens(harness.db);
		const list = async () =>
			(await (await maker.client.request('/api/auth/linked-apps')).json()) as {
				id: string;
				personal: boolean;
			}[];
		assert.deepEqual((await list()).map(({ personal }) => personal).sort(), [false, true]);
		const personal = (await list()).find((entry) => entry.personal);
		await maker.client.post('/api/auth/linked-apps/remove', { id: personal?.id });
		assert.deepEqual([await as(token), await as(linked.access_token)], [401, 200]);

		const next = String(
			(await json(await maker.client.post(`/user/apps/${clientId}/token`))).token
		);
		await maker.client.request(`/user/apps/${clientId}`, { method: 'DELETE' });
		assert.deepEqual([await as(next), await as(linked.access_token)], [401, 401]);
	} finally {
		await harness.close();
	}
});

test('blocks and verifies apps from the command line', async () => {
	const harness = await start();
	try {
		const maker = await verifiedAccount(harness, 'admin', 'admin@example.test');
		const { clientId } = await create(maker);
		const tokens = await link(harness, maker, clientId, 'offline_access connect:device');
		const file = String(harness.db.all('PRAGMA database_list')[0]?.file);
		const apps = (...args: string[]) =>
			run(process.execPath, ['--import', 'tsx', 'scripts/apps.ts', ...args], {
				env: { ...process.env, ...testEnv, SQLITE_PATH: file }
			});
		assert.match((await apps('list')).stdout, /Kitchen speaker/);
		await apps('verify', clientId);
		const details = () =>
			maker.client.request(`/api/auth/linked-apps/details?client_id=${clientId}`);
		assert.equal((await json(await details())).verified, true);

		const own = String((await json(await maker.client.post(`/user/apps/${clientId}/token`))).token);
		await apps('block', clientId);
		assert.equal((await details()).status, 404);
		const blocked = await fetch(new URL('/get/me', harness.base), {
			headers: { authorization: `Bearer ${own}` }
		});
		assert.equal(blocked.status, 401);
		const me = await fetch(new URL('/get/me', harness.base), {
			headers: { authorization: `Bearer ${tokens.access_token}` }
		});
		assert.equal(me.status, 401);
		const app = await json(await maker.client.request(`/user/apps/${clientId}`));
		assert.equal(app.blocked, true);
		const code = { client_id: clientId, scope: 'offline_access' };
		assert.equal((await post(harness, '/api/auth/device/code', code)).status, 400);
		await apps('unblock', clientId);
		assert.equal((await post(harness, '/api/auth/device/code', code)).status, 200);
		await assert.rejects(apps('block', 'nobody'), /No app has the client ID/);
	} finally {
		await harness.close();
	}
});

test('limits how often codes can be requested', async () => {
	const harness = await startMaple((config) => ({ ...config, rateLimit: true }));
	try {
		const statuses: number[] = [];
		for (let i = 0; i < 11; i++) {
			const response = await post(harness, '/api/auth/device/code', {
				client_id: 'maple-radio',
				scope: 'offline_access'
			});
			statuses.push(response.status);
		}
		assert.deepEqual(statuses, [...Array<number>(10).fill(200), 429]);
	} finally {
		await harness.close();
	}
});
