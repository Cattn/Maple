import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { io as connect, type Socket } from 'socket.io-client';
import { pruneTokens } from '../auth/links.js';
import { json, next, openPeer, startMaple, verifiedAccount, type Harness } from './harness.js';

const deviceGrant = 'urn:ietf:params:oauth:grant-type:device_code';
const everything =
	'offline_access listening:read listening:write connect:device connect:remote transfer:receive transfer:automatic transfer:send transfer:add';
const track = { id: 'a', title: 'Song', artist: 'Artist', album: 'Album', duration: 60 };

type Account = Awaited<ReturnType<typeof verifiedAccount>>;
type Tokens = { access_token: string; refresh_token: string; scope: string };

function start() {
	return startMaple((config) => ({ ...config, rateLimit: false }));
}

function post(harness: Harness, target: string, body: Record<string, string>) {
	return fetch(new URL(target, harness.base), {
		method: 'POST',
		headers: { 'content-type': 'application/x-www-form-urlencoded' },
		body: new URLSearchParams(body)
	});
}

function registerApp(harness: Harness, clientId: string, scope = everything) {
	harness.db.run(
		'INSERT INTO auth_oauth_client (id, "clientId", name, scopes, "grantTypes", "redirectUris", "tokenEndpointAuthMethod") ' +
			"VALUES (?, ?, 'Test app', ?, ?, '[]', 'none')",
		[
			clientId,
			clientId,
			JSON.stringify(scope.split(' ')),
			JSON.stringify([deviceGrant, 'refresh_token'])
		]
	);
}

async function requestCode(harness: Harness, clientId: string, scope: string) {
	const response = await post(harness, '/api/auth/device/code', { client_id: clientId, scope });
	assert.equal(response.status, 200, await response.clone().text());
	const body = await json(response);
	return { device: String(body.device_code), user: String(body.user_code), body };
}

function poll(harness: Harness, clientId: string, device: string) {
	harness.db.run('UPDATE auth_device_code SET "lastPolledAt" = NULL');
	return post(harness, '/api/auth/oauth2/token', {
		grant_type: deviceGrant,
		device_code: device,
		client_id: clientId
	});
}

function refresh(harness: Harness, clientId: string, token: string) {
	return post(harness, '/api/auth/oauth2/token', {
		grant_type: 'refresh_token',
		refresh_token: token,
		client_id: clientId
	});
}

async function link(harness: Harness, { client }: Account, clientId: string, scope: string) {
	const code = await requestCode(harness, clientId, scope);
	await client.request(`/api/auth/device?user_code=${code.user}`);
	const approved = await client.post('/api/auth/device/approve', { userCode: code.user });
	assert.equal(approved.status, 200, await approved.clone().text());
	const response = await poll(harness, clientId, code.device);
	assert.equal(response.status, 200, await response.clone().text());
	return (await response.json()) as Tokens;
}

function get(harness: Harness, target: string, token: string, init: RequestInit = {}) {
	return fetch(new URL(target, harness.base), {
		...init,
		headers: { authorization: `Bearer ${token}`, ...init.headers }
	});
}

function appSocket(harness: Harness, token: string): Socket {
	return connect(harness.base, {
		reconnection: false,
		forceNew: true,
		transports: ['websocket'],
		extraHeaders: { authorization: `Bearer ${token}` }
	});
}

async function open(socket: Socket) {
	await next(socket, 'connect');
	return socket;
}

function device(id: string, name = 'App', deviceType = 'app') {
	const capabilities = { receive: true, control: true };
	return { id, name, deviceType, capabilities, protocol: 1 };
}

function ask(socket: Socket, event: string, ...args: unknown[]) {
	return socket.timeout(3000).emitWithAck(event, ...args) as Promise<Record<string, unknown>>;
}

function collect(socket: Socket) {
	const events: string[] = [];
	socket.onAny((event: string) => events.push(event));
	return events;
}

async function apps({ client }: Account) {
	const response = await client.request('/api/auth/linked-apps');
	assert.equal(response.status, 200);
	return (await response.json()) as {
		id: string;
		clientId: string;
		name: string;
		scopes: string[];
		lastUsedAt: string | null;
	}[];
}

const basics = ['toggle', 'play', 'pause', 'next', 'previous'];

const state = {
	track,
	playing: true,
	position: 1,
	duration: 60,
	shuffle: false,
	loop: 'off',
	volume: 50,
	source: { type: 'radio' },
	queue: []
};

test('links an app with a code and gives it only its scopes', async () => {
	const harness = await start();
	try {
		const account = await verifiedAccount(harness, 'linker', 'linker@example.test');
		const code = await requestCode(
			harness,
			'maple-radio',
			'offline_access listening:write connect:device'
		);
		assert.equal(code.body.verification_uri, 'https://play.maple.music/link');
		assert.equal(code.body.expires_in, 900);
		const pending = await poll(harness, 'maple-radio', code.device);
		assert.equal((await json(pending)).error, 'authorization_pending');

		const shown = await json(
			await account.client.request(`/api/auth/device?user_code=${code.user}`)
		);
		assert.equal(shown.client_id, 'maple-radio');
		assert.equal(shown.scope, 'offline_access listening:write connect:device');
		await account.client.post('/api/auth/device/approve', { userCode: code.user });
		const issued = await poll(harness, 'maple-radio', code.device);
		assert.equal(issued.status, 200);
		const tokens = (await issued.json()) as Tokens;
		assert.equal((await poll(harness, 'maple-radio', code.device)).status, 400);

		const me = await json(await get(harness, '/get/me', tokens.access_token));
		assert.deepEqual(Object.keys(me).sort(), ['id', 'name', 'pfp', 'username']);
		assert.equal(me.id, account.id);

		const [app, ...others] = await apps(account);
		assert.equal(others.length, 0);
		assert.equal(app?.name, 'Maple Radio');
		assert.deepEqual(app?.scopes, ['listening:write', 'connect:device']);
		assert.notEqual(app?.lastUsedAt, null);
		assert.equal(
			harness.db.all('SELECT token FROM auth_oauth_access_token')[0]?.token === tokens.access_token,
			false
		);
	} finally {
		await harness.close();
	}
});

test('refuses unknown apps, extra scopes and links that cannot refresh', async () => {
	const harness = await start();
	try {
		for (const [client_id, scope, error] of [
			['nobody', 'offline_access connect:device', 'invalid_client'],
			['maple-radio', 'offline_access connect:remote', 'invalid_scope'],
			['maple-radio', 'offline_access made:up', 'invalid_scope'],
			['maple-radio', 'connect:device', 'invalid_scope'],
			['maple-radio', '', 'invalid_scope']
		] as const) {
			const response = await post(harness, '/api/auth/device/code', { client_id, scope });
			assert.equal(response.status, 400);
			assert.equal((await json(response)).error, error, `${client_id} ${scope}`);
		}

		const account = await verifiedAccount(harness, 'denier', 'denier@example.test');
		const code = await requestCode(harness, 'maple-radio', 'offline_access connect:device');
		await account.client.request(`/api/auth/device?user_code=${code.user}`);
		await account.client.post('/api/auth/device/deny', { userCode: code.user });
		const denied = await poll(harness, 'maple-radio', code.device);
		assert.equal((await json(denied)).error, 'access_denied');
	} finally {
		await harness.close();
	}
});

test('keeps apps out of accounts and unused OAuth endpoints', async () => {
	const harness = await start();
	try {
		registerApp(harness, 'full');
		const account = await verifiedAccount(harness, 'owner', 'owner@example.test');
		const { access_token } = await link(harness, account, 'full', everything);
		const send = (method: string, target: string, body?: unknown) =>
			get(harness, target, access_token, {
				method,
				headers: { 'content-type': 'application/json' },
				...(body ? { body: JSON.stringify(body) } : {})
			});

		assert.equal(await (await send('GET', '/api/auth/get-session')).json(), null);
		const code = await requestCode(harness, 'full', everything);
		for (const [method, target, body] of [
			['GET', '/api/auth/list-sessions'],
			['GET', '/api/auth/linked-apps'],
			['POST', '/api/auth/linked-apps/remove', { id: 'x' }],
			['POST', '/api/auth/revoke-sessions', {}],
			['POST', '/api/auth/change-email', { newEmail: 'thief@example.test' }],
			['GET', '/api/auth/passkey/generate-register-options'],
			['POST', '/api/auth/device/approve', { userCode: code.user }]
		] as const) {
			assert.equal((await send(method, target, body)).status, 401, target);
		}
		for (const [method, target] of [
			['PATCH', '/user/manage/me'],
			['PATCH', '/user/manage/me/listening'],
			['PUT', '/user/manage/me/pfp'],
			['DELETE', '/user/manage/me'],
			['GET', '/user/friends/me']
		] as const) {
			assert.equal((await send(method, target)).status, 403, target);
		}
		for (const [method, target] of [
			['POST', '/api/auth/device/token'],
			['GET', '/api/auth/oauth2/authorize'],
			['POST', '/api/auth/oauth2/register'],
			['POST', '/api/auth/oauth2/create-client'],
			['POST', '/api/auth/oauth2/consent'],
			['GET', '/api/auth/oauth2/userinfo'],
			['GET', '/api/auth/admin/oauth2/resources']
		] as const) {
			assert.equal((await account.client.request(target, { method })).status, 404, target);
		}
		assert.equal((await account.client.request('/api/auth/get-session')).status, 200);
		assert.equal((await get(harness, '/get/me', 'made-up')).status, 401);
	} finally {
		await harness.close();
	}
});

test('checks scopes on routes and socket events', async () => {
	const harness = await start();
	try {
		registerApp(harness, 'reader', 'offline_access listening:read');
		registerApp(harness, 'nothing', 'offline_access');
		const account = await verifiedAccount(harness, 'scoped', 'scoped@example.test');
		const radio = await link(
			harness,
			account,
			'maple-radio',
			'offline_access listening:write connect:device'
		);
		const reader = await link(harness, account, 'reader', 'offline_access listening:read');
		const nothing = await link(harness, account, 'nothing', 'offline_access');

		const refused = await get(harness, '/user/manage/me/albumArt', reader.access_token, {
			method: 'PUT'
		});
		assert.equal(refused.status, 403);
		assert.deepEqual(await refused.json(), {
			error: 'insufficient_scope',
			scope: 'listening:write'
		});
		assert.equal(
			(await get(harness, '/user/manage/me/albumArt', radio.access_token, { method: 'PUT' }))
				.status,
			400
		);
		const me = await json(await get(harness, '/get/me', reader.access_token));
		assert.ok('listening' in me);

		const web = await open(account.client.socket());
		const radioSocket = appSocket(harness, radio.access_token);
		const readerSocket = appSocket(harness, reader.access_token);
		const nothingSocket = appSocket(harness, nothing.access_token);
		const heard = collect(radioSocket);
		const silent = collect(nothingSocket);
		await Promise.all([radioSocket, readerSocket, nothingSocket].map(open));

		const listening = new Promise<void>((resolve) => {
			readerSocket.on('listening', (update: { listening: { current: unknown } }) => {
				if (update.listening.current) resolve();
			});
		});
		const playback = {
			playbackId: randomUUID(),
			title: 'Song',
			artist: 'Artist',
			album: 'Album',
			duration: 60,
			playing: true,
			position: 0,
			playbackRate: 1,
			discord: true
		};
		assert.deepEqual(await ask(radioSocket, 'playbackStart', playback), { ok: true });
		await listening;
		assert.equal((await ask(readerSocket, 'playbackStart', playback)).ok, false);

		const registered = await ask(radioSocket, 'peer:register', device(randomUUID(), 'Radio'));
		assert.equal(registered.ok, true);
		assert.equal((await ask(nothingSocket, 'peer:register', device(randomUUID()))).ok, false);
		for (const [event, body] of [
			['connect:command', { targetDeviceId: 'x', command: { type: 'play' } }],
			['connect:query', { targetDeviceId: 'x', query: { type: 'library' } }],
			['peer:manifest', { targetDeviceId: 'x' }],
			['peer:offer', {}],
			['peer:respond', {}],
			['constructor', {}],
			['made:up', {}]
		] as const) {
			assert.equal((await ask(radioSocket, event, body)).ok, false, event);
		}
		assert.equal((await ask(radioSocket, 'connect:sync')).ok, false);

		web.emit('peer:register', { ...device(randomUUID(), 'Laptop', 'desktop') });
		await next(web, 'peer:devices');
		await ask(radioSocket, 'connect:sync');
		assert.deepEqual([...new Set(heard)], ['playbackOwnership']);
		assert.deepEqual(silent, []);
	} finally {
		await harness.close();
	}
});

test('lets a remote app control devices but not move songs', async () => {
	const harness = await start();
	try {
		registerApp(harness, 'remote', 'offline_access connect:remote');
		const account = await verifiedAccount(harness, 'remote', 'remote@example.test');
		const radio = await link(harness, account, 'maple-radio', 'offline_access connect:device');
		const remote = await link(harness, account, 'remote', 'offline_access connect:remote');
		const speaker = await open(appSocket(harness, radio.access_token));
		const controller = await open(appSocket(harness, remote.access_token));
		const { id } = await ask(speaker, 'peer:register', device(randomUUID(), 'Kitchen Echo'));
		const devices = next(controller, 'peer:devices');
		await ask(controller, 'peer:register', device(randomUUID(), 'Watch'));
		const listed = (await devices) as { name: string; deviceType: string; capabilities: unknown }[];
		assert.deepEqual(
			listed.map(({ name, deviceType, capabilities }) => [name, deviceType, capabilities]),
			[
				[
					'Kitchen Echo',
					'app',
					{ receive: false, control: true, commands: basics, library: false }
				],
				['Watch', 'app', { receive: false, control: false, commands: [], library: false }]
			]
		);

		const shown = next(controller, 'connect:state') as Promise<{ deviceId: string }>;
		speaker.emit('connect:state', state);
		assert.equal((await shown).deviceId, id);
		assert.equal(((await ask(controller, 'connect:sync')) as unknown as unknown[]).length, 1);

		speaker.on('connect:command', (request, reply) => reply({ ok: true }));
		const command = (command: unknown) =>
			ask(controller, 'connect:command', { targetDeviceId: id, command });
		assert.deepEqual(await command({ type: 'pause' }), { ok: true });
		for (const transfer of [
			{ type: 'sendTracks', trackIds: ['a'], targetDeviceId: 'x' },
			{ type: 'expectFrom', deviceId: 'x' }
		]) {
			assert.deepEqual(await command(transfer), {
				ok: false,
				error: 'Apps cannot start transfers.'
			});
		}
	} finally {
		await harness.close();
	}
});

test('only sends an app the controls it declared', async () => {
	const harness = await start();
	try {
		const account = await verifiedAccount(harness, 'controls', 'controls@example.test');
		const radio = await link(harness, account, 'maple-radio', 'offline_access connect:device');
		const web = await open(account.client.socket());
		const speaker = await open(appSocket(harness, radio.access_token));
		await ask(web, 'peer:register', device(randomUUID(), 'Laptop', 'desktop'));
		const devices = next(web, 'peer:devices');
		const { id } = await ask(speaker, 'peer:register', {
			id: randomUUID(),
			name: 'Speaker',
			capabilities: { control: true, commands: ['volume', 'sendTracks'] }
		});
		const listed = (await devices) as { id: string; app?: unknown; capabilities: unknown }[];
		const shown = listed.find((entry) => entry.id === id);
		assert.deepEqual(shown?.app, { clientId: 'maple-radio', name: 'Maple Radio', icon: null });
		assert.deepEqual(shown?.capabilities, {
			receive: false,
			control: true,
			commands: ['toggle', 'play', 'pause', 'next', 'previous', 'volume'],
			library: false
		});

		const received: string[] = [];
		speaker.on('connect:command', ({ command }, reply) => {
			received.push(command.type);
			reply({ ok: true });
		});
		const command = (command: unknown) =>
			ask(web, 'connect:command', { targetDeviceId: id, command });
		assert.deepEqual(await command({ type: 'volume', volume: 20 }), { ok: true });
		assert.deepEqual(await command({ type: 'seek', position: 5 }), {
			ok: false,
			error: "Speaker can't do that."
		});
		const query = { targetDeviceId: id, query: { type: 'library' } };
		assert.equal((await ask(web, 'connect:query', query)).ok, false);
		assert.deepEqual(received, ['volume']);
	} finally {
		await harness.close();
	}
});

test('lets an app receive songs but not send or list them', async () => {
	const harness = await start();
	try {
		registerApp(harness, 'backup', 'offline_access transfer:receive');
		const account = await verifiedAccount(harness, 'owner', 'owner@example.test');
		const friend = await verifiedAccount(harness, 'friend', 'friend@example.test');
		const befriend = `/user/friends/me/requests/${friend.id}`;
		assert.equal((await account.client.request(befriend, { method: 'POST' })).status, 200);
		const accept = `/user/friends/me/requests/${account.id}/accept`;
		assert.equal((await friend.client.request(accept, { method: 'POST' })).status, 200);

		const backup = await link(harness, account, 'backup', 'offline_access transfer:receive');
		const radio = await link(harness, account, 'maple-radio', 'offline_access connect:device');
		const web = await open(account.client.socket());
		const laptop = await ask(web, 'peer:register', device(randomUUID(), 'Laptop', 'desktop'));
		const app = await open(appSocket(harness, backup.access_token));
		const speaker = await open(appSocket(harness, radio.access_token));
		const devices = next(web, 'peer:devices');
		const { id } = await ask(app, 'peer:register', device(randomUUID(), 'Backup'));
		const listed = (await devices) as { id: string; capabilities: Record<string, unknown> }[];
		const shown = listed.find((entry) => entry.id === id)?.capabilities;
		assert.deepEqual([shown?.receive, shown?.control], [true, false]);
		const { id: speakerId } = await ask(speaker, 'peer:register', device(randomUUID(), 'Speaker'));

		const file = { name: 'song.mp3', size: 10, type: 'audio/mpeg' };
		const offer = (targetDeviceId: unknown) => ask(web, 'peer:offer', { targetDeviceId, file });
		assert.equal((await offer(speakerId)).ok, false);
		for (const [event, body] of [
			['peer:offer', { targetDeviceId: laptop.id, file }],
			['peer:manifest', { targetDeviceId: laptop.id }],
			['connect:command', { targetDeviceId: laptop.id, command: { type: 'play' } }]
		] as const) {
			assert.equal((await ask(app, event, body)).ok, false, event);
		}
		assert.equal((await ask(speaker, 'peer:request', { trackIds: ['a'] })).ok, false);

		const incoming = next(app, 'peer:incoming') as Promise<{ id: string }>;
		const { transferId } = await offer(id);
		assert.equal((await incoming).id, transferId);
		const decision = next(web, 'peer:decision');
		assert.equal((await ask(app, 'peer:respond', { transferId, accepted: true })).ok, true);
		assert.deepEqual(await decision, { transferId, accepted: true });
		const connecting = next(web, 'peer:connect');
		const receiver = await openPeer(harness.base, String(transferId));
		assert.equal(receiver.type, 'OPEN');
		assert.deepEqual(await connecting, { transferId });
		const ended = next(web, 'peer:ended');
		assert.equal((await ask(app, 'peer:finish', { transferId, outcome: 'completed' })).ok, true);
		assert.deepEqual(await ended, { transferId, reason: 'completed' });

		const friendSocket = await open(friend.client.socket());
		await ask(friendSocket, 'peer:register', device(randomUUID(), 'Phone', 'mobile'));
		const heard = collect(app);
		const received = next(web, 'peer:incoming');
		assert.equal((await ask(friendSocket, 'peer:offer', { friendId: account.id, file })).ok, true);
		await received;
		assert.deepEqual(heard, []);
	} finally {
		await harness.close();
	}
});

test('only sends songs without asking from a queue played on the app', async () => {
	const harness = await start();
	try {
		const player = 'offline_access connect:device connect:remote transfer:receive';
		registerApp(harness, 'player', `${player} transfer:automatic`);
		const account = await verifiedAccount(harness, 'queue', 'queue@example.test');
		const both = await link(harness, account, 'player', `${player} transfer:automatic`);
		const asks = await link(harness, account, 'player', player);
		const web = await open(account.client.socket());
		await ask(web, 'peer:register', device(randomUUID(), 'Laptop', 'desktop'));
		const phone = await open(account.client.socket());
		await ask(phone, 'peer:register', device(randomUUID(), 'Phone', 'mobile'));

		const requests: { from: string; automatic: boolean; trackIds: string[] }[] = [];
		let answer: Record<string, unknown> = { ok: true };
		for (const [from, socket] of [
			['web', web],
			['phone', phone]
		] as const) {
			socket.on('peer:request', ({ automatic, trackIds }, reply) => {
				requests.push({ from, automatic, trackIds });
				reply(from === 'web' ? answer : { ok: false, error: 'Not here.', missing: true });
			});
		}

		const capabilities = { receive: true, control: true, commands: ['continue', 'enqueue'] };
		const connectPlayer = async ({ access_token }: Tokens) => {
			const socket = await open(appSocket(harness, access_token));
			socket.on('connect:command', (_request, reply) => reply({ ok: true }));
			const registration = { id: randomUUID(), name: 'Player', capabilities };
			const { id } = await ask(socket, 'peer:register', registration);
			return { socket, id };
		};
		const play = (from: Socket, targetDeviceId: unknown, ids: string[]) => {
			const [current, ...queue] = ids.map((id) => ({ ...track, id }));
			const { playing, position, shuffle, loop, source } = state;
			const snapshot = { current, queue, playing, position, shuffle, loop, source };
			return ask(from, 'connect:command', {
				targetDeviceId,
				command: { type: 'continue', snapshot }
			});
		};
		const request = async (socket: Socket, trackIds: string[]) => {
			requests.length = 0;
			const reply = await ask(socket, 'peer:request', { trackIds });
			return { reply, requests: requests.map(({ from, automatic }) => [from, automatic]) };
		};

		const quiet = await connectPlayer(both);
		const prompting = await connectPlayer(asks);
		assert.deepEqual(await request(quiet.socket, ['a']), {
			reply: { ok: true },
			requests: [
				['phone', false],
				['web', false]
			]
		});

		for (const { id } of [quiet, prompting]) {
			assert.deepEqual(await play(web, id, ['a', 'b']), { ok: true });
		}
		assert.deepEqual((await request(quiet.socket, ['a', 'b'])).requests, [['web', true]]);
		assert.deepEqual((await request(quiet.socket, ['a', 'c'])).requests, [['web', false]]);
		assert.deepEqual((await request(prompting.socket, ['a'])).requests, [['web', false]]);

		assert.equal((await play(prompting.socket, quiet.id, ['c'])).ok, true);
		assert.deepEqual((await request(quiet.socket, ['c'])).requests, [['web', false]]);

		const enqueue = (from: Socket, ids: string[]) => {
			const tracks = ids.map((id) => ({ ...track, id }));
			return ask(from, 'connect:command', {
				targetDeviceId: quiet.id,
				command: { type: 'enqueue', tracks }
			});
		};
		assert.equal((await enqueue(web, [])).ok, false);
		assert.deepEqual(await enqueue(web, ['d']), { ok: true });
		assert.deepEqual((await request(quiet.socket, ['a', 'd'])).requests, [['web', true]]);
		assert.equal((await enqueue(prompting.socket, ['c'])).ok, true);
		assert.deepEqual((await request(quiet.socket, ['c'])).requests, [['web', false]]);
		assert.deepEqual(await play(web, quiet.id, ['a', 'b']), { ok: true });
		assert.deepEqual((await request(quiet.socket, ['d'])).requests, [['web', false]]);

		answer = { ok: false, error: 'The request was declined.' };
		assert.deepEqual(await request(quiet.socket, ['c']), {
			reply: answer,
			requests: [['web', false]]
		});
		answer = { ok: false, error: 'Not here.', missing: true };
		assert.deepEqual(await request(quiet.socket, ['a']), {
			reply: { ok: false, error: 'No device with these songs is online.' },
			requests: [
				['web', true],
				['phone', true]
			]
		});
		assert.equal((await ask(quiet.socket, 'peer:request', { trackIds: [] })).ok, false);
	} finally {
		await harness.close();
	}
});

test('lets an app send songs to Maple, asking unless it may add them', async () => {
	const harness = await start();
	try {
		const send = 'offline_access connect:remote transfer:send';
		registerApp(harness, 'sender', `${send} transfer:add transfer:receive`);
		const account = await verifiedAccount(harness, 'inbox', 'inbox@example.test');
		const connectApp = async (scope: string, name: string) => {
			const { access_token } = await link(harness, account, 'sender', scope);
			const socket = await open(appSocket(harness, access_token));
			const { id } = await ask(socket, 'peer:register', device(randomUUID(), name));
			return { socket, id };
		};
		const asking = await connectApp(send, 'Asking');
		const adding = await connectApp(`${send} transfer:add`, 'Adding');
		const speaker = await connectApp('offline_access transfer:receive', 'Speaker');
		const file = { name: 'song.mp3', size: 10, type: 'audio/mpeg' };
		assert.equal((await ask(asking.socket, 'peer:offer', { file })).ok, false);

		const web = await open(account.client.socket());
		const laptop = await ask(web, 'peer:register', device(randomUUID(), 'Laptop', 'desktop'));
		const phone = await open(account.client.socket());
		await ask(phone, 'peer:register', device(randomUUID(), 'Phone', 'mobile'));
		const offers: [string, unknown][] = [];
		web.on('peer:incoming', ({ automatic }) => offers.push(['web', automatic]));
		phone.on('peer:incoming', ({ automatic }) => offers.push(['phone', automatic]));
		const speakerHeard = collect(speaker.socket);

		const offer = async (from: Socket, body: Record<string, unknown> = {}) => {
			offers.length = 0;
			const reply = await ask(from, 'peer:offer', { file, ...body });
			await Promise.all([ask(web, 'connect:sync'), ask(phone, 'connect:sync')]);
			return { reply, offers: [...offers].sort() };
		};
		const cancel = (from: Socket, { transferId }: Record<string, unknown>) =>
			ask(from, 'peer:cancel', { transferId });

		const everywhere = await offer(asking.socket);
		assert.deepEqual(everywhere.offers, [
			['phone', undefined],
			['web', undefined]
		]);
		const { transferId } = everywhere.reply;
		const answered = next(phone, 'peer:answered');
		const decision = next(asking.socket, 'peer:decision');
		assert.equal((await ask(web, 'peer:respond', { transferId, accepted: true })).ok, true);
		assert.deepEqual(await answered, { transferId });
		assert.deepEqual(await decision, { transferId, accepted: true });
		const connecting = next(asking.socket, 'peer:connect');
		await openPeer(harness.base, String(transferId));
		assert.deepEqual(await connecting, { transferId });
		assert.equal((await cancel(asking.socket, everywhere.reply)).ok, true);

		const added = await offer(adding.socket);
		assert.deepEqual(added.offers, [['phone', true]]);
		await cancel(adding.socket, added.reply);
		const chosen = await offer(adding.socket, { targetDeviceId: laptop.id });
		assert.deepEqual(chosen.offers, [['web', true]]);
		await cancel(adding.socket, chosen.reply);

		for (const body of [{ friendId: account.id }, { targetDeviceId: speaker.id }]) {
			const refused = await offer(adding.socket, body);
			assert.deepEqual([refused.reply.ok, refused.offers], [false, []]);
		}
		assert.deepEqual(speakerHeard, []);
	} finally {
		await harness.close();
	}
});

test('shows who made an app to signed-in users only', async () => {
	const harness = await start();
	try {
		const account = await verifiedAccount(harness, 'maker', 'maker@example.test');
		registerApp(harness, 'homemade');
		harness.db.run('UPDATE auth_oauth_client SET "userId" = ?, uri = ? WHERE "clientId" = ?', [
			account.id,
			'https://example.com',
			'homemade'
		]);
		const details = (id: string) =>
			account.client.request(`/api/auth/linked-apps/details?client_id=${id}`);
		assert.deepEqual(await (await details('homemade')).json(), {
			clientId: 'homemade',
			name: 'Test app',
			icon: null,
			website: 'https://example.com',
			owner: 'maker',
			verified: false
		});
		assert.equal((await json(await details('maple-radio'))).verified, true);
		assert.equal((await details('nobody')).status, 404);
		const anonymous = harness.client();
		const refused = await anonymous.request('/api/auth/linked-apps/details?client_id=homemade');
		assert.equal(refused.status, 401);
	} finally {
		await harness.close();
	}
});

test('stops an app from taking over another device', async () => {
	const harness = await start();
	try {
		registerApp(harness, 'copycat', 'offline_access connect:device connect:remote');
		const account = await verifiedAccount(harness, 'devices', 'devices@example.test');
		const laptop = randomUUID();
		const web = await open(account.client.socket());
		assert.deepEqual(await ask(web, 'peer:register', device(laptop, 'Laptop', 'desktop')), {
			ok: true,
			id: laptop
		});

		const first = await link(
			harness,
			account,
			'copycat',
			'offline_access connect:device connect:remote'
		);
		const second = await link(
			harness,
			account,
			'copycat',
			'offline_access connect:device connect:remote'
		);
		const one = await open(appSocket(harness, first.access_token));
		const two = await open(appSocket(harness, second.access_token));
		const oneId = String((await ask(one, 'peer:register', device(laptop, 'One'))).id);
		const twoId = String((await ask(two, 'peer:register', device(laptop, 'Two'))).id);
		assert.equal(new Set([laptop, oneId, twoId]).size, 3);

		web.on('connect:command', (request, reply) => reply({ ok: true }));
		one.on('connect:command', () => assert.fail('The app received the command'));
		two.on('connect:command', () => assert.fail('The app received the command'));
		const answer = await ask(two, 'connect:command', {
			targetDeviceId: laptop,
			command: { type: 'pause' }
		});
		assert.deepEqual(answer, { ok: true });

		one.disconnect();
		const renewed = (await (
			await refresh(harness, 'copycat', first.refresh_token)
		).json()) as Tokens;
		const again = await open(appSocket(harness, renewed.access_token));
		assert.equal((await ask(again, 'peer:register', device(laptop, 'One'))).id, oneId);
	} finally {
		await harness.close();
	}
});

test('removes one install immediately and leaves the other alone', async () => {
	const harness = await start();
	try {
		const scope = 'offline_access connect:device';
		const account = await verifiedAccount(harness, 'twopcs', 'twopcs@example.test');
		const stranger = await verifiedAccount(harness, 'stranger', 'stranger@example.test');
		const kept = await link(harness, account, 'maple-radio', scope);
		const [keptApp] = await apps(account);
		const removed = await link(harness, account, 'maple-radio', scope);
		const removedApp = (await apps(account)).find(({ id }) => id !== keptApp?.id);
		assert.ok(keptApp && removedApp);
		const keptSocket = await open(appSocket(harness, kept.access_token));
		const removedSocket = await open(appSocket(harness, removed.access_token));

		const remove = (who: Account, id: string) =>
			who.client.post('/api/auth/linked-apps/remove', { id });
		assert.equal((await remove(stranger, removedApp.id)).status, 404);
		const closed = next(removedSocket, 'disconnect');
		assert.equal((await remove(account, removedApp.id)).status, 200);
		await closed;
		assert.equal((await get(harness, '/get/me', removed.access_token)).status, 401);
		assert.equal((await refresh(harness, 'maple-radio', removed.refresh_token)).status, 400);
		const refused = appSocket(harness, removed.access_token);
		assert.match(((await next(refused, 'connect_error')) as Error).message, /Invalid session/);

		assert.equal(keptSocket.connected, true);
		assert.equal((await get(harness, '/get/me', kept.access_token)).status, 200);
		assert.equal((await refresh(harness, 'maple-radio', kept.refresh_token)).status, 200);
		assert.deepEqual(
			(await apps(account)).map(({ id }) => id),
			[keptApp.id]
		);
	} finally {
		await harness.close();
	}
});

test('lets one install unlink itself without touching the other', async () => {
	const harness = await start();
	try {
		const scope = 'offline_access connect:device';
		const account = await verifiedAccount(harness, 'unlinker', 'unlinker@example.test');
		const kept = await link(harness, account, 'maple-radio', scope);
		const leaving = await link(harness, account, 'maple-radio', scope);
		const keptSocket = await open(appSocket(harness, kept.access_token));
		const leavingSocket = await open(appSocket(harness, leaving.access_token));
		const closed = next(leavingSocket, 'disconnect');
		const revoked = await post(harness, '/api/auth/oauth2/revoke', {
			token: leaving.refresh_token,
			token_type_hint: 'refresh_token',
			client_id: 'maple-radio'
		});
		assert.equal(revoked.status, 200);
		await closed;
		assert.equal((await get(harness, '/get/me', leaving.access_token)).status, 401);
		assert.equal(keptSocket.connected, true);
		assert.equal((await get(harness, '/get/me', kept.access_token)).status, 200);
		assert.equal((await apps(account)).length, 1);
	} finally {
		await harness.close();
	}
});

test('survives a lost refresh reply and drops links on a later replay', async () => {
	const harness = await start();
	try {
		const scope = 'offline_access connect:device';
		const account = await verifiedAccount(harness, 'refresher', 'refresher@example.test');
		const original = await link(harness, account, 'maple-radio', scope);
		const [before] = await apps(account);
		const socket = await open(appSocket(harness, original.access_token));

		const lost = (await (
			await refresh(harness, 'maple-radio', original.refresh_token)
		).json()) as Tokens;
		const retried = (await (
			await refresh(harness, 'maple-radio', original.refresh_token)
		).json()) as Tokens;
		assert.equal(retried.refresh_token, lost.refresh_token);
		assert.equal(retried.access_token, lost.access_token);
		assert.equal(socket.connected, true);
		assert.deepEqual(
			(await apps(account)).map(({ id }) => id),
			[before?.id]
		);
		harness.db.run('UPDATE auth_oauth_access_token SET "expiresAt" = ?', [
			'2020-01-01T00:00:00.000Z'
		]);
		assert.equal((await get(harness, '/get/me', lost.access_token)).status, 401);
		assert.equal(harness.maple.io.sockets.sockets.size, 1);

		harness.db.run('UPDATE auth_oauth_refresh_token SET "rotationReplayExpiresAt" = ?', [
			'2020-01-01T00:00:00.000Z'
		]);
		const closed = next(socket, 'disconnect');
		assert.equal((await refresh(harness, 'maple-radio', original.refresh_token)).status, 400);
		await closed;
		assert.deepEqual(await apps(account), []);
	} finally {
		await harness.close();
	}
});

test('keeps MapleRPC links separate when one uses an old token', async () => {
	const harness = await start();
	try {
		const scope = 'offline_access listening:read';
		const account = await verifiedAccount(harness, 'discord', 'discord@example.test');
		const kept = await link(harness, account, 'maple-rpc', scope);
		const [keptApp] = await apps(account);
		const socket = await open(appSocket(harness, kept.access_token));
		const stale = await link(harness, account, 'maple-rpc', scope);
		const unlinked = await link(harness, account, 'maple-rpc', scope);
		assert.equal((await apps(account)).length, 3);

		const renewed = (await (
			await refresh(harness, 'maple-rpc', stale.refresh_token)
		).json()) as Tokens;
		const retried = (await (
			await refresh(harness, 'maple-rpc', stale.refresh_token)
		).json()) as Tokens;
		assert.equal(retried.refresh_token, renewed.refresh_token);
		assert.equal((await apps(account)).length, 3);
		harness.db.run(
			'UPDATE auth_oauth_refresh_token SET "rotationReplayExpiresAt" = ? WHERE "rotatedAt" IS NOT NULL',
			['2020-01-01T00:00:00.000Z']
		);
		const staleSocket = await open(appSocket(harness, renewed.access_token));
		const closed = next(staleSocket, 'disconnect');
		const replayed = await refresh(harness, 'maple-rpc', stale.refresh_token);
		assert.equal((await json(replayed)).error, 'invalid_grant');
		await closed;
		assert.equal((await refresh(harness, 'maple-rpc', renewed.refresh_token)).status, 400);
		assert.equal((await apps(account)).length, 2);

		await refresh(harness, 'maple-rpc', unlinked.refresh_token);
		await post(harness, '/api/auth/oauth2/revoke', {
			token: unlinked.refresh_token,
			token_type_hint: 'refresh_token',
			client_id: 'maple-rpc'
		});
		assert.deepEqual(
			(await apps(account)).map(({ id }) => id),
			[keptApp?.id]
		);
		assert.equal(socket.connected, true);
		assert.equal((await refresh(harness, 'maple-rpc', kept.refresh_token)).status, 200);
	} finally {
		await harness.close();
	}
});

test('cleans up expired tokens, blocked apps and deleted accounts', async () => {
	const harness = await start();
	try {
		const scope = 'offline_access connect:device';
		const account = await verifiedAccount(harness, 'leaver', 'leaver@example.test');
		const first = await link(harness, account, 'maple-radio', scope);
		const rows = (table: string) => harness.db.all(`SELECT id FROM ${table}`).length;
		await refresh(harness, 'maple-radio', first.refresh_token);
		assert.equal(rows('auth_oauth_refresh_token'), 2);
		pruneTokens(harness.db);
		assert.equal(rows('auth_oauth_refresh_token'), 2);
		harness.db.run(
			'UPDATE auth_oauth_refresh_token SET "rotatedAt" = ? WHERE "rotatedAt" IS NOT NULL',
			['2020-01-01T00:00:00.000Z']
		);
		pruneTokens(harness.db);
		assert.equal(rows('auth_oauth_refresh_token'), 1);
		assert.equal(rows('auth_app_link'), 1);
		harness.db.run('UPDATE auth_oauth_refresh_token SET "expiresAt" = ?', [
			'2020-01-01T00:00:00.000Z'
		]);
		pruneTokens(harness.db);
		assert.equal(rows('auth_app_link'), 0);

		const blocked = await link(harness, account, 'maple-radio', scope);
		harness.db.run('UPDATE auth_oauth_client SET disabled = 1');
		assert.equal((await get(harness, '/get/me', blocked.access_token)).status, 401);
		harness.db.run('UPDATE auth_oauth_client SET disabled = NULL');

		const socket = await open(appSocket(harness, blocked.access_token));
		const closed = next(socket, 'disconnect');
		assert.equal(
			(await account.client.request('/user/manage/me', { method: 'DELETE' })).status,
			200
		);
		await closed;
		for (const table of ['auth_app_link', 'auth_oauth_refresh_token', 'auth_oauth_access_token']) {
			assert.equal(rows(table), 0, table);
		}
	} finally {
		await harness.close();
	}
});
