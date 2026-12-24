import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createIceServers } from '../iomanager/ice.js';
import type { IceServer } from '../types/peer.js';
import { loadConfig } from '../config.js';
import { next, startMaple, testEnv, turnEnv, verifiedAccount } from './harness.js';

const turn = loadConfig({ ...testEnv, ...turnEnv }, false).turn;
assert.ok(turn);
const stun = { urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] };
// What coturn's `use-auth-secret` expects for `turnEnv.TURN_SECRET`, computed outside this code
// with Python's hmac and Perl's Digest::SHA.
const vectors = [
	{
		accountId: 'account-1',
		now: 1_800_000_000_999,
		username: '1800000600:955b39d42c12b461174f3823c90c2aa0',
		credential: 'NBZBNC2JTOKXfXVn4euolGnky74='
	},
	{
		accountId: 'account-2',
		now: 1_900_000_000_000,
		username: '1900000600:d0b68d36797cd9980a222140bfa131d9',
		credential: 'vznFkvl+n2jV+OoPwD1P24AMy48='
	}
];

test('TURN credentials expire, are signed and hide the account and secret', () => {
	for (const { accountId, now, username, credential } of vectors) {
		const servers = createIceServers(turn, accountId, now);
		assert.deepEqual(servers, [stun, { urls: turn.urls, username, credential }]);
		const sent = JSON.stringify(servers);
		assert.equal(sent.includes(accountId) || sent.includes(turn.secret), false);
	}

	const now = 1_800_000_000_999;
	const user = (id: string, at = now) => createIceServers(turn, id, at)[1]?.username?.split(':')[1];
	assert.equal(user('account-1'), user('account-1', now + 60_000));
	assert.notEqual(user('account-1'), user('account-2'));
});

async function transferBetween(env: Record<string, string>, accepted: boolean) {
	const harness = await startMaple((config) => ({
		...config,
		turn: loadConfig({ ...testEnv, ...env }, false).turn
	}));
	const { client, id: accountId } = await verifiedAccount(harness, 'owner', 'owner@example.test');
	const [phone, laptop, bystander] = [client.socket(), client.socket(), client.socket()];
	try {
		await Promise.all([phone, laptop, bystander].map((socket) => next(socket, 'connect')));
		const heard: unknown[] = [];
		bystander.onAny((...event) => heard.push(event));
		const register = (socket: typeof phone, name: string) =>
			socket.emitWithAck('peer:register', {
				id: randomUUID(),
				name,
				capabilities: { receive: true, control: false }
			});
		await register(phone, 'Phone');
		const { id: targetDeviceId } = await register(laptop, 'Laptop');
		await register(bystander, 'Tablet');

		const incoming = next(laptop, 'peer:incoming');
		const file = { name: 'song.mp3', size: 10, type: 'audio/mpeg' };
		const offered = await phone.emitWithAck('peer:offer', { targetDeviceId, file });
		const { transferId } = offered;
		const offer = await incoming;
		const refused = await bystander.emitWithAck('peer:respond', { transferId, accepted: true });
		assert.equal(refused.ok, false);

		const deciding = next(phone, 'peer:decision');
		const reply = await laptop.emitWithAck('peer:respond', { transferId, accepted });
		const decision = await deciding;
		// Nothing outside the accepted transfer may carry credentials.
		assert.doesNotMatch(JSON.stringify([offered, offer, refused, heard]), /iceServers|credential/);
		return { accountId, transferId, reply, decision };
	} finally {
		for (const socket of [phone, laptop, bystander]) socket.close();
		await harness.close();
	}
}

test('gives both sides of an accepted transfer TURN credentials', async () => {
	const { accountId, transferId, reply, decision } = await transferBetween(turnEnv, true);
	const sent = decision as { iceServers: IceServer[] };
	assert.deepEqual(reply, { ok: true, transferId, iceServers: reply.iceServers });
	assert.deepEqual(decision, { transferId, accepted: true, iceServers: sent.iceServers });
	for (const servers of [reply.iceServers as IceServer[], sent.iceServers]) {
		const expiry = Number(servers[1]?.username?.split(':')[0]);
		const left = expiry - Date.now() / 1000;
		assert.ok(left > 570 && left <= 600, `expires in ${left}s`);
		const issuedAt: number = (expiry - turn.ttlSeconds) * 1000;
		assert.deepEqual(servers, createIceServers(turn, accountId, issuedAt));
	}
});

test('sends no ICE servers for a declined offer or without a TURN server', async () => {
	for (const [env, accepted] of [
		[turnEnv, false],
		[{}, true]
	] as const) {
		const { transferId, reply, decision } = await transferBetween(env, accepted);
		assert.deepEqual(reply, { ok: true, transferId });
		assert.deepEqual(decision, { transferId, accepted });
	}
});
