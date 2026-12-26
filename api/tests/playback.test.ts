import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Socket } from 'socket.io-client';
import { createArtworkLinks } from '../auth/artworkLinks.js';
import { field, isRecord } from '../types/record.js';
import {
	json,
	next,
	startMaple,
	strongPassword,
	testEnv,
	verifiedAccount,
	type Client,
	type Harness
} from './harness.js';

interface Account {
	client: Client;
	id: string;
}

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7]);
const gif = Buffer.concat([Buffer.from('GIF89a'), Buffer.from([9, 9])]);

let harness: Harness;
let alice: Account;
let bob: Account;
const sockets: Socket[] = [];

before(async () => {
	harness = await startMaple((config) => ({ ...config, rateLimit: false }));
	alice = await verifiedAccount(harness, 'alice', 'alice@example.test');
	bob = await verifiedAccount(harness, 'bob', 'bob@example.test');
	await alice.client.request(`/user/friends/me/requests/${bob.id}`, { method: 'POST' });
	await bob.client.request(`/user/friends/me/requests/${alice.id}/accept`, { method: 'POST' });
});

after(async () => {
	for (const socket of sockets) socket.close();
	await harness?.close();
});

async function connected(client: Client) {
	const socket = client.socket();
	sockets.push(socket);
	await next(socket, 'listening');
	return socket;
}

async function session(username: string) {
	const client = harness.client();
	const response = await client.post('/api/auth/sign-in/username', {
		username,
		password: strongPassword
	});
	assert.equal(response.status, 200);
	return client;
}

function track(playbackId: string, title: string) {
	return { playbackId, title, artist: 'Artist', album: 'Album', duration: 180 };
}

function update(playbackId: string, position: number, playing = true) {
	return { playbackId, position, playing, playbackRate: 1 };
}

function silent(socket: Socket, event: string, ms = 150) {
	return new Promise<void>((resolve, reject) => {
		const fail = () => reject(new Error(`Unexpected ${event}`));
		socket.once(event, fail);
		setTimeout(() => {
			socket.off(event, fail);
			resolve();
		}, ms);
	});
}

function uploadArt(account: Account, playbackId: string, image: Buffer) {
	const form = new FormData();
	form.append('playbackId', playbackId);
	form.append('albumArt', new Blob([image], { type: 'image/png' }), 'cover');
	return account.client.request('/user/manage/me/albumArt', { method: 'PUT', body: form });
}

function setVisibility(account: Account, visibility: unknown) {
	return account.client.request('/user/manage/me/listening', {
		method: 'PATCH',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ visibility })
	});
}

function stored() {
	const row = harness.db.all('SELECT * FROM live_status WHERE user_id = ?', [alice.id])[0];
	assert.ok(row);
	return row;
}

async function publicListening(id: string, client?: Client) {
	const path = `/public/get/user/id/${id}`;
	const response = client ? await client.request(path) : await fetch(`${harness.base}${path}`);
	return (await json(response)).listening;
}

test('the newest track start owns playback and stale reports cannot reclaim it', async () => {
	const first = await connected(alice.client);
	const secondClient = await session('alice');
	const second = await connected(secondClient);
	const friend = await connected(bob.client);

	const shown = next(friend, 'listening');
	assert.deepEqual(await first.emitWithAck('playbackStart', track('one', 'First')), { ok: true });
	const firstListening = await shown;
	assert.ok(isRecord(firstListening) && isRecord(firstListening.listening));
	assert.equal(firstListening.id, alice.id);
	assert.equal(field(firstListening.listening.current, 'title'), 'First');

	const handoff = next(first, 'playbackOwnership');
	assert.deepEqual(await second.emitWithAck('playbackStart', track('two', 'Second')), {
		ok: true
	});
	assert.deepEqual(await handoff, { playbackId: 'two' });
	const played = stored().playing;

	const stale = { ok: false, error: 'Playback is no longer current.' };
	assert.deepEqual(await first.emitWithAck('playbackUpdate', update('one', 50, false)), stale);
	assert.deepEqual(await first.emitWithAck('playbackUpdate', update('two', 50, false)), stale);
	assert.deepEqual(await first.emitWithAck('playbackStop', { playbackId: 'two' }), stale);
	const heartbeat = silent(friend, 'listening');
	assert.deepEqual(await second.emitWithAck('playbackUpdate', update('two', 0.5)), { ok: true });
	await heartbeat;
	assert.equal(stored().playing, played);

	const late = await uploadArt(alice, 'one', png);
	assert.equal(late.status, 409);
	assert.equal(stored().albumArt, null);
	assert.equal(stored().artwork_id, null);
	assert.equal((await uploadArt(alice, 'two', png)).status, 409);
	assert.equal((await uploadArt({ ...alice, client: secondClient }, 'two', png)).status, 200);
	const artwork = stored().artwork_id;
	assert.ok(typeof artwork === 'string');

	const listening = await publicListening(alice.id);
	assert.ok(isRecord(listening));
	assert.equal(field(listening.current, 'title'), 'Second');
	assert.equal(field(listening.current, 'artwork'), artwork);
	assert.equal(field(listening.lastPlayed, 'title'), 'Second');

	const ended = next(friend, 'listening');
	const gone = next(second, 'disconnect');
	second.disconnect();
	await gone;
	const cleared = await ended;
	assert.ok(isRecord(cleared) && isRecord(cleared.listening));
	assert.equal(cleared.listening.current, null);
	assert.equal(field(cleared.listening.lastPlayed, 'title'), 'Second');
	assert.deepEqual(await first.emitWithAck('playbackUpdate', update('two', 1)), stale);
});

test('invalid playback payloads are rejected without changing state', async () => {
	const socket = await connected(alice.client);
	for (const payload of [
		null,
		{ playbackId: 'bad id', title: 'x', artist: '', album: '' },
		{ ...track('ok', 'x'), duration: -5 },
		{ ...track('ok', 'x'), position: '1' },
		{ ...track('ok', 'x'), playbackRate: 0 },
		{ ...track('ok', 'x'), discord: 'yes' }
	]) {
		const reply = await socket.emitWithAck('playbackStart', payload);
		assert.equal(reply.ok, false);
	}
	assert.equal(field(await publicListening(alice.id), 'current'), null);
});

test('private listening is only visible to the owner over HTTP and sockets', async () => {
	const owner = await connected(alice.client);
	const friend = await connected(bob.client);
	assert.deepEqual(await owner.emitWithAck('playbackStart', track('three', 'Third')), {
		ok: true
	});
	assert.equal((await uploadArt(alice, 'three', gif)).status, 200);
	const art = `${harness.base}/public/get/albumArt/${alice.id}/${stored().artwork_id}`;
	assert.equal((await fetch(art)).headers.get('content-type'), 'image/gif');

	assert.equal((await setVisibility(alice, 'friends')).status, 400);
	const cleared = next(friend, 'listening');
	assert.equal((await setVisibility(alice, 'private')).status, 200);
	assert.deepEqual(await cleared, { id: alice.id, listening: null });

	assert.equal(await publicListening(alice.id), null);
	assert.equal(await publicListening(alice.id, bob.client), null);
	assert.equal(field(await publicListening(alice.id, alice.client), 'lastPlayed') !== null, true);
	const friends: unknown = await (await bob.client.request('/user/friends/me')).json();
	assert.deepEqual(friends, [{ id: alice.id, username: 'alice', name: null, listening: null }]);
	assert.equal((await fetch(art)).status, 404);
	assert.equal((await bob.client.request(art)).status, 404);
	assert.equal((await alice.client.request(art)).status, 200);
	const me = await json(await alice.client.request('/get/me'));
	assert.equal(me.listeningVisibility, 'private');
	assert.equal(field(field(me.listening, 'current'), 'title'), 'Third');

	const quiet = silent(friend, 'listening');
	const own = next(owner, 'listening');
	assert.deepEqual(await owner.emitWithAck('playbackUpdate', update('three', 90, false)), {
		ok: true
	});
	await quiet;
	assert.equal(field(field(await own, 'listening'), 'current') !== null, true);

	const shown = next(friend, 'listening');
	assert.equal((await setVisibility(alice, 'public')).status, 200);
	const visible = await shown;
	assert.equal(field(field(field(visible, 'listening'), 'current'), 'playing'), false);
	assert.deepEqual(await owner.emitWithAck('playbackStop', { playbackId: 'three' }), { ok: true });
});

test('signed artwork links are scoped, tamper-proof and expiring', async (context) => {
	const owner = await connected(alice.client);
	assert.deepEqual(await owner.emitWithAck('playbackStart', track('four', 'Fourth')), { ok: true });
	assert.equal((await uploadArt(alice, 'four', png)).status, 200);
	const artwork = String(stored().artwork_id);
	const links = createArtworkLinks(testEnv.BETTER_AUTH_SECRET, harness.base);
	const now = Date.now();
	const link = links.url(alice.id, artwork, now);
	assert.equal((await fetch(link)).status, 404);
	context.mock.method(harness.maple.discord, 'accounts', () => [{ id: '1', name: 'listener' }]);

	const response = await fetch(link);
	assert.equal(response.status, 200);
	assert.equal(response.headers.get('content-type'), 'image/png');
	assert.equal(response.headers.get('cache-control'), 'private, no-store');
	assert.deepEqual(Buffer.from(await response.arrayBuffer()), png);

	const [id, artworkId, expires, signature] = new URL(link).pathname.split('/').slice(3);
	const variants = [
		[bob.id, artworkId, expires, signature],
		[id, 'three', expires, signature],
		[id, artworkId, String(Number(expires) + 1), signature],
		[id, artworkId, expires, `${signature?.slice(0, -1)}${signature?.endsWith('A') ? 'B' : 'A'}`],
		[id, artworkId, `${expires}.0`, signature]
	];
	for (const parts of variants) {
		const tampered = `${harness.base}/public/artwork/${parts.join('/')}`;
		assert.equal((await fetch(tampered)).status, 404, parts.join('/'));
	}
	const twoHours = 2 * 60 * 60 * 1000;
	assert.equal((await fetch(links.url(alice.id, artwork, now - twoHours))).status, 404);
	assert.equal((await fetch(links.url(alice.id, artwork, now + twoHours))).status, 404);
	const other = createArtworkLinks('another-secret-that-is-long-enough-for-tests', harness.base);
	assert.equal((await fetch(other.url(alice.id, artwork))).status, 404);

	assert.equal((await uploadArt(alice, 'four', gif)).status, 200);
	assert.equal((await fetch(link)).status, 404);
	const replacement = links.url(alice.id, String(stored().artwork_id));
	assert.equal((await fetch(replacement)).status, 200);
	assert.deepEqual(await owner.emitWithAck('playbackStop', { playbackId: 'four' }), { ok: true });
	assert.equal((await fetch(replacement)).status, 404);
});

test('expired, revoked and deleted sessions stop stale sockets', async () => {
	const expiring = await session('alice');
	const socket = await connected(expiring);
	assert.deepEqual(await socket.emitWithAck('playbackStart', track('six', 'Sixth')), { ok: true });
	const sessionId = harness.db.all(
		'SELECT id FROM auth_session WHERE "userId" = ? ORDER BY "createdAt" DESC',
		[alice.id]
	)[0]?.id;
	harness.db.run('UPDATE auth_session SET "expiresAt" = ? WHERE id = ?', [
		new Date(Date.now() - 1000).toISOString(),
		String(sessionId)
	]);
	const gone = next(socket, 'disconnect');
	socket.emit('playbackUpdate', update('six', 3, false));
	assert.equal(await gone, 'io server disconnect');
	assert.equal(field(await publicListening(alice.id), 'current'), null);

	const revoked = await session('bob');
	const revokedSocket = await connected(revoked);
	assert.deepEqual(await revokedSocket.emitWithAck('playbackStart', track('seven', 'Seventh')), {
		ok: true
	});
	const revokedGone = next(revokedSocket, 'disconnect');
	assert.equal((await revoked.post('/api/auth/sign-out')).status, 200);
	assert.equal(await revokedGone, 'io server disconnect');
	assert.equal(field(await publicListening(bob.id), 'current'), null);

	const leaver = await verifiedAccount(harness, 'leaver', 'leaver@example.test');
	await bob.client.request(`/user/friends/me/requests/${leaver.id}`, { method: 'POST' });
	await leaver.client.request(`/user/friends/me/requests/${bob.id}/accept`, { method: 'POST' });
	const friend = await connected(bob.client);
	const leaving = await connected(leaver.client);
	assert.deepEqual(await leaving.emitWithAck('playbackStart', track('leaving', 'Leaving')), {
		ok: true
	});
	const removed = next(friend, 'friendRemoved');
	const leavingGone = next(leaving, 'disconnect');
	assert.equal((await leaver.client.request('/user/manage/me', { method: 'DELETE' })).status, 200);
	assert.equal(await leavingGone, 'io server disconnect');
	assert.deepEqual(await removed, { id: leaver.id });
});

async function drop(socket: Socket) {
	const gone = next(socket, 'disconnect');
	socket.io.engine.close();
	await gone;
	await new Promise((resolve) => setTimeout(resolve, 100));
}

async function current(id = alice.id) {
	return field(await publicListening(id), 'current');
}

test('a lease running out keeps the song until its end, or three minutes if the length is unknown', async (context) => {
	const owner = await connected(alice.client);
	const friend = await connected(bob.client);
	context.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
	try {
		for (const [duration, end] of [
			[120, 120000],
			[null, 180000]
		] as const) {
			const leased = { ...track('leased', 'Leased'), duration };
			assert.deepEqual(await owner.emitWithAck('playbackStart', leased), { ok: true });
			context.mock.timers.tick(90001);
			assert.equal(field(await current(), 'title'), 'Leased');
			context.mock.timers.tick(end - 90001 - 1000);
			assert.equal(field(await current(), 'title'), 'Leased');
			const ended = next(friend, 'listening');
			context.mock.timers.tick(1001);
			assert.equal(field(field(await ended, 'listening'), 'lastPlayed') !== null, true);
			assert.equal(await current(), null);
			assert.equal((await owner.emitWithAck('playbackUpdate', update('leased', 1))).ok, false);
		}

		assert.deepEqual(await owner.emitWithAck('playbackStart', track('idle', 'Idle')), { ok: true });
		assert.deepEqual(await owner.emitWithAck('playbackUpdate', update('idle', 5, false)), {
			ok: true
		});
		context.mock.timers.tick(90001);
		assert.equal(await current(), null);
	} finally {
		context.mock.timers.reset();
	}
});

test('a dropped owner resumes the same play, quietly and with its artwork', async () => {
	const owner = await connected(alice.client);
	const friend = await connected(bob.client);
	await owner.emitWithAck('playbackStart', track('drop', 'Drop'));
	assert.equal((await uploadArt(alice, 'drop', png)).status, 200);
	const before = stored();
	const quiet = silent(friend, 'listening', 400);
	await drop(owner);
	assert.equal(field(await current(), 'title'), 'Drop');

	const socket = alice.client.socket();
	sockets.push(socket);
	assert.deepEqual(await next(socket, 'playbackOwnership'), { playbackId: 'drop' });
	const resume = { ...track('drop', 'Drop'), position: 0.3, resume: true };
	assert.deepEqual(await socket.emitWithAck('playbackStart', resume), { ok: true });
	await quiet;
	assert.deepEqual(stored(), before);

	assert.deepEqual(await socket.emitWithAck('playbackStop', { playbackId: 'drop' }), { ok: true });
	assert.equal(await current(), null);
	assert.deepEqual(await socket.emitWithAck('playbackStart', resume), { ok: true });
	assert.equal(field(await current(), 'artwork'), before.artwork_id);
	assert.deepEqual(stored(), before);
	await socket.emitWithAck('playbackStop', { playbackId: 'drop' });
});

test('resuming never takes over from a device that claimed in the meantime', async () => {
	const owner = await connected(alice.client);
	await owner.emitWithAck('playbackStart', track('phone', 'Phone'));
	await drop(owner);
	const other = await connected(await session('alice'));
	assert.equal(
		(await other.emitWithAck('playbackStart', { ...track('phone', 'Phone'), resume: true })).ok,
		false
	);
	assert.deepEqual(await other.emitWithAck('playbackStart', track('laptop', 'Laptop')), {
		ok: true
	});
	const back = await connected(alice.client);
	const resume = { ...track('phone', 'Phone'), resume: true };
	assert.equal((await back.emitWithAck('playbackStart', resume)).ok, false);
	assert.equal(field(await current(), 'title'), 'Laptop');
	await other.emitWithAck('playbackStop', { playbackId: 'laptop' });
	assert.equal((await back.emitWithAck('playbackStart', resume)).ok, false);
	assert.equal(await current(), null);
});

test('a stop right before a close, a clean disconnect and a paused drop hide right away', async () => {
	const closing = await connected(alice.client);
	await closing.emitWithAck('playbackStart', track('closing', 'Closing'));
	closing.emit('playbackStop', { playbackId: 'closing' });
	await drop(closing);
	assert.equal(await current(), null);

	const leaving = await connected(alice.client);
	await leaving.emitWithAck('playbackStart', track('leave', 'Leave'));
	leaving.disconnect();
	await new Promise((resolve) => setTimeout(resolve, 100));
	assert.equal(await current(), null);

	const paused = await connected(alice.client);
	await paused.emitWithAck('playbackStart', track('paused', 'Paused'));
	await paused.emitWithAck('playbackUpdate', update('paused', 5, false));
	await drop(paused);
	assert.equal(await current(), null);
});

test('a returning tab can stop a song it dropped, and signing out ends a dropped one', async () => {
	const owner = await connected(alice.client);
	await owner.emitWithAck('playbackStart', track('ended', 'Ended'));
	await drop(owner);
	const back = await connected(alice.client);
	assert.deepEqual(await back.emitWithAck('playbackStop', { playbackId: 'ended' }), { ok: true });
	assert.equal(await current(), null);

	const client = await session('alice');
	const phone = await connected(client);
	await phone.emitWithAck('playbackStart', track('signout', 'Signout'));
	await drop(phone);
	assert.equal(field(await current(), 'title'), 'Signout');
	assert.equal((await client.post('/api/auth/sign-out')).status, 200);
	await new Promise((resolve) => setTimeout(resolve, 50));
	assert.equal(await current(), null);
});

test('an idle socket disconnects when its session expires', async () => {
	const account = await verifiedAccount(harness, 'idle', 'idle@example.test');
	harness.db.run('UPDATE auth_session SET "expiresAt" = ? WHERE "userId" = ?', [
		new Date(Date.now() + 1000).toISOString(),
		account.id
	]);
	const socket = await connected(account.client);
	assert.equal(await next(socket, 'disconnect'), 'io server disconnect');
});

test('restarting the server keeps last played but never resurrects live playback', async () => {
	const restarted = await startMaple(undefined, (db) => {
		db.run("INSERT INTO users (id, username) VALUES ('legacy', 'legacy')");
		db.run('INSERT INTO live_status (user_id, playing, albumArt) VALUES (?, ?, ?)', [
			'legacy',
			JSON.stringify({ title: 'Old', artist: 'Band', album: 'LP', timePlayed: '2020-01-01' }),
			png
		]);
	});
	try {
		const response = await fetch(`${restarted.base}/public/get/user/id/legacy`);
		assert.deepEqual((await json(response)).listening, {
			current: null,
			lastPlayed: {
				title: 'Old',
				artist: 'Band',
				album: 'LP',
				duration: null,
				playedAt: '2020-01-01',
				artwork: null
			}
		});
		const art = await fetch(`${restarted.base}/public/get/albumArt/legacy/1`);
		assert.equal(art.headers.get('content-type'), 'image/png');
	} finally {
		await restarted.close();
	}
});
