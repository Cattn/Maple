import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { isRecord } from '../types/record.js';
import { FriendshipManager } from '../user/friendships.js';
import { ProfileManager } from '../user/profiles.js';
import { json, next, startMaple, verifiedAccount, type Client, type Harness } from './harness.js';

interface Account {
	client: Client;
	id: string;
}

let harness: Harness;
let alice: Account;
let bob: Account;
let carol: Account;

before(async () => {
	harness = await startMaple();
	alice = await verifiedAccount(harness, 'alice', 'alice@example.test');
	bob = await verifiedAccount(harness, 'bob', 'bob@example.test');
	carol = await verifiedAccount(harness, 'carol', 'carol@example.test');
});

after(async () => {
	await harness?.close();
});

function send(account: Account, path: string, method = 'POST') {
	return account.client.request(path, { method });
}

async function list(account: Account, path: string) {
	const response = await account.client.request(path);
	assert.equal(response.status, 200);
	const body: unknown = await response.json();
	return body;
}

function count(table: string) {
	return harness.db.all(`SELECT 1 FROM ${table}`).length;
}

test('friend requests run in the right direction and notify after commit', async () => {
	const untrusted = await alice.client.request(`/user/friends/me/requests/${bob.id}`, {
		method: 'POST',
		headers: { origin: 'https://untrusted.example' }
	});
	assert.equal(untrusted.status, 403);
	assert.equal(count('pending_requests'), 0);
	const missing = await send(alice, '/user/friends/me/requests/nobody');
	assert.equal(missing.status, 404);
	const self = await send(alice, `/user/friends/me/requests/${alice.id.toUpperCase()}`);
	assert.equal(self.status, 400);

	const bobSocket = bob.client.socket();
	const aliceSocket = alice.client.socket();
	await Promise.all([next(bobSocket, 'connect'), next(aliceSocket, 'connect')]);

	const notified = next(bobSocket, 'friendRequest');
	assert.equal((await send(alice, `/user/friends/me/requests/${bob.id}`)).status, 200);
	assert.deepEqual(await notified, { id: alice.id });
	assert.equal((await send(alice, `/user/friends/me/requests/${bob.id}`)).status, 409);
	const reverse = await send(bob, `/user/friends/me/requests/${alice.id}`);
	assert.equal(reverse.status, 409);
	assert.equal((await json(reverse)).error, 'This user already sent you a friend request.');
	assert.equal((await send(alice, `/user/friends/me/requests/${bob.id}/accept`)).status, 404);

	const aliceProfile = { id: alice.id, username: 'alice', name: null };
	const bobProfile = { id: bob.id, username: 'bob', name: null };
	assert.deepEqual(await list(bob, '/user/friends/me/requests'), {
		incoming: [aliceProfile],
		outgoing: []
	});
	assert.deepEqual(await list(alice, '/user/friends/me/requests'), {
		incoming: [],
		outgoing: [bobProfile]
	});

	const accepted = next(aliceSocket, 'requestAccepted');
	const acceptedRequest = next(bobSocket, 'acceptedRequest');
	assert.equal((await send(bob, `/user/friends/me/requests/${alice.id}/accept`)).status, 200);
	const message = 'Friend request accepted!';
	assert.deepEqual(await accepted, { id: bob.id, message });
	assert.deepEqual(await acceptedRequest, { id: alice.id, message });

	assert.equal((await send(bob, `/user/friends/me/requests/${alice.id}/accept`)).status, 409);
	assert.deepEqual(await list(alice, '/user/friends/me'), [
		{ ...bobProfile, listening: { current: null, lastPlayed: null } }
	]);
	assert.deepEqual(await list(bob, '/user/friends/me'), [
		{ ...aliceProfile, listening: { current: null, lastPlayed: null } }
	]);
	assert.deepEqual(await list(bob, '/user/friends/me/requests'), { incoming: [], outgoing: [] });

	const bobRemoved = next(bobSocket, 'friendRemoved');
	const aliceRemoved = next(aliceSocket, 'friendRemoved');
	assert.equal((await send(alice, `/user/friends/me/${bob.id}`, 'DELETE')).status, 200);
	assert.deepEqual(await bobRemoved, { id: alice.id });
	assert.deepEqual(await aliceRemoved, { id: bob.id });
	bobSocket.close();
	aliceSocket.close();
	assert.equal((await send(alice, `/user/friends/me/${bob.id}`, 'DELETE')).status, 404);
	assert.deepEqual(await list(bob, '/user/friends/me'), []);
});

test('requests can be declined by the receiver or cancelled by the sender', async () => {
	assert.equal((await send(alice, `/user/friends/me/requests/${carol.id}`)).status, 200);
	assert.equal((await send(carol, `/user/friends/me/requests/${alice.id}`, 'DELETE')).status, 200);
	assert.equal((await send(carol, `/user/friends/me/requests/${alice.id}`, 'DELETE')).status, 404);

	assert.equal((await send(alice, `/user/friends/me/requests/${carol.id}`)).status, 200);
	assert.equal((await send(alice, `/user/friends/me/requests/${carol.id}`, 'DELETE')).status, 200);
	assert.deepEqual(await list(carol, '/user/friends/me/requests'), { incoming: [], outgoing: [] });
});

test('legacy duplicate relationship rows are listed once and left in place', async () => {
	for (let copy = 0; copy < 2; copy++) {
		harness.db.run('INSERT INTO friends_db (user_id, friend_id) VALUES (?, ?)', [bob.id, carol.id]);
	}
	harness.db.run('INSERT INTO friends_db (user_id, friend_id) VALUES (?, ?)', [carol.id, bob.id]);
	harness.db.run('INSERT INTO pending_requests (user_id, friend_id) VALUES (?, ?)', [
		bob.id,
		carol.id
	]);
	const friends = count('friends_db');
	const requests = count('pending_requests');

	const listed = await list(carol, '/user/friends/me');
	assert.ok(Array.isArray(listed));
	assert.deepEqual(
		listed.map((friend: unknown) => isRecord(friend) && friend.id),
		[bob.id]
	);
	assert.equal((await send(carol, `/user/friends/me/requests/${bob.id}/accept`)).status, 409);
	assert.equal(count('friends_db'), friends);
	assert.equal(count('pending_requests'), requests);
});

test('profiles are read and updated through the session account only', async () => {
	const invalidJson = await alice.client.request('/user/manage/me', {
		method: 'PATCH',
		headers: { 'content-type': 'application/json' },
		body: '{'
	});
	assert.equal(invalidJson.status, 400);
	assert.equal((await json(invalidJson)).error, 'Invalid JSON body');
	const largeJson = await alice.client.request('/user/manage/me', {
		method: 'PATCH',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ displayName: 'x'.repeat(110 * 1024) })
	});
	assert.equal(largeJson.status, 413);
	const rename = (displayName: unknown) =>
		alice.client.request('/user/manage/me', {
			method: 'PATCH',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ displayName })
		});
	assert.equal((await rename('   ')).status, 400);
	assert.equal((await rename('x'.repeat(65))).status, 400);
	assert.equal((await rename(' Alice ')).status, 200);
	assert.deepEqual(await json(await alice.client.request('/get/me')), {
		id: alice.id,
		username: 'alice',
		name: 'Alice',
		pfp: null,
		listeningVisibility: 'public',
		listening: { current: null, lastPlayed: null }
	});
	const found = await fetch(`${harness.base}/public/get/user/ALICE`);
	assert.deepEqual(await json(found), { id: alice.id, username: 'alice', name: 'Alice' });

	const gif = Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(4, 1)]);
	const upload = (type: string, image: Buffer) => {
		const form = new FormData();
		form.append('pfp', new Blob([image], { type }), 'pfp');
		return alice.client.request('/user/manage/me/pfp', { method: 'PUT', body: form });
	};
	assert.equal((await upload('text/plain', gif)).status, 400);
	assert.equal((await upload('image/png', Buffer.alloc(10, 1))).status, 400);
	const tooLarge = await upload('image/png', Buffer.alloc(3 * 1024 * 1024 + 1, 1));
	assert.equal(tooLarge.status, 413);
	assert.equal((await json(tooLarge)).error, 'File size exceeds 3MB limit.');
	assert.equal((await upload('image/png', gif)).status, 200);
	const pfp = await fetch(`${harness.base}/public/get/pfp/${alice.id}`);
	assert.equal(pfp.headers.get('content-type'), 'image/gif');
	assert.deepEqual(Buffer.from(await pfp.arrayBuffer()), gif);
});

test('profile pictures are identified by hash, revalidated and cached', async () => {
	const { base } = harness;
	const upload = async (account: typeof alice, image: Buffer) => {
		const form = new FormData();
		form.append('pfp', new Blob([image], { type: 'image/gif' }), 'pfp');
		const response = await account.client.request('/user/manage/me/pfp', {
			method: 'PUT',
			body: form
		});
		assert.equal(response.status, 200);
	};
	const me = async (query = '') => json(await alice.client.request(`/get/me${query}`));
	const picture = (query = '', headers: Record<string, string> = {}) =>
		fetch(`${base}/public/get/pfp/${alice.id}${query}`, { headers });
	const gif = (fill: number) => Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(5000, fill)]);
	const immutable = 'public, max-age=31536000, immutable';
	const revalidate = 'public, max-age=0, must-revalidate';

	assert.equal((await json(await bob.client.request('/get/me?pfp=hash'))).pfp, null);
	assert.equal((await fetch(`${base}/public/get/pfp/${bob.id}`)).status, 404);
	assert.equal((await fetch(`${base}/public/get/pfp/missing`)).status, 404);

	await upload(alice, gif(1));
	const { pfp: first, ...hashed } = await me('?pfp=hash');
	assert.match(String(first), /^[0-9a-f]{16}$/);
	const { pfp: encoded, ...full } = await me();
	assert.equal(encoded, gif(1).toString('base64'));
	assert.deepEqual(hashed, full);
	assert.equal((await me('?pfp=other')).pfp, encoded);

	const current = await picture(`?v=${String(first)}`);
	assert.equal(current.headers.get('cache-control'), immutable);
	assert.equal(current.headers.get('etag'), `"${String(first)}"`);
	assert.deepEqual(Buffer.from(await current.arrayBuffer()), gif(1));
	for (const query of ['', '?v=stale']) {
		const response = await picture(query);
		assert.equal(response.status, 200);
		assert.equal(response.headers.get('cache-control'), revalidate);
		await response.arrayBuffer();
	}

	const matching = { 'if-none-match': `"${String(first)}"`, 'cache-control': 'max-age=0' };
	const unchanged = await picture('', matching);
	assert.equal(unchanged.status, 304);
	assert.equal(unchanged.headers.get('etag'), `"${String(first)}"`);
	assert.equal((await unchanged.arrayBuffer()).byteLength, 0);

	await upload(alice, gif(2));
	const second = (await me('?pfp=hash')).pfp;
	assert.notEqual(second, first);
	const changed = await picture(`?v=${String(first)}`, matching);
	assert.equal(changed.status, 200);
	assert.equal(changed.headers.get('etag'), `"${String(second)}"`);
	assert.equal(changed.headers.get('cache-control'), revalidate);
	assert.deepEqual(Buffer.from(await changed.arrayBuffer()), gif(2));
});

test('deleting an account removes its relationships', async () => {
	assert.equal((await send(carol, `/user/friends/me/requests/${alice.id}`)).status, 200);
	assert.equal((await carol.client.request('/user/manage/me', { method: 'DELETE' })).status, 200);
	for (const table of ['friends_db', 'pending_requests']) {
		const rows = `SELECT 1 FROM ${table} WHERE user_id = ? OR friend_id = ?`;
		assert.equal(harness.db.all(rows, [carol.id, carol.id]).length, 0);
	}
	assert.deepEqual(await list(bob, '/user/friends/me'), []);
	assert.deepEqual(await list(alice, '/user/friends/me/requests'), { incoming: [], outgoing: [] });
});

test('profile queries never read rows that hold image data', () => {
	const { db } = harness;
	const queries: string[] = [];
	const recording = {
		...db,
		all: (sql: string, parameters?: Parameters<typeof db.all>[1]) => {
			queries.push(sql);
			return db.all(sql, parameters);
		}
	};
	const friendships = new FriendshipManager(recording, harness.maple.io);
	const profiles = new ProfileManager(recording);
	friendships.friends(alice.id);
	friendships.requests(alice.id);
	profiles.byId(alice.id);
	profiles.ownWithListening(alice.id, 'hash');
	assert.equal(queries.length, 6);
	for (const sql of queries) {
		const parameters = Array.from(sql.matchAll(/\?/g), () => alice.id);
		const plan = db.all(`EXPLAIN QUERY PLAN ${sql}`, parameters).map((row) => String(row.detail));
		const reads = plan.filter((detail) => /(SEARCH|SCAN) (users|live_status)\b/.test(detail));
		assert.ok(reads.length > 0, plan.join('\n'));
		for (const detail of reads) {
			assert.match(detail, /SEARCH .* USING COVERING INDEX (users_profile|live_status_listening)/);
		}
	}
});
