import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import http from 'node:http';
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
import { parseArgs } from 'node:util';
import {
	freePorts,
	host,
	main,
	onCleanup,
	pickTests,
	recorder,
	saveReport,
	startChild,
	tempDirectory,
	wholeNumber
} from './lib/stack.mjs';

const available = ['login', 'http', 'load', 'playback', 'connect', 'reconnect'];
const { values } = parseArgs({
	options: {
		tests: { type: 'string', default: 'all' },
		runs: { type: 'string', default: '100' },
		friends: { type: 'string', default: '100' },
		users: { type: 'string', default: '400' },
		'photo-kb': { type: 'string', default: '1024' },
		out: { type: 'string', default: 'benchmarks/results-api.json' }
	}
});
const tests = pickTests(values.tests, available);
const runs = wholeNumber('runs', values.runs, 1);
const friends = wholeNumber('friends', values.friends, 20);
const others = Math.max(0, wholeNumber('users', values.users, 0) - friends - 1);
const photoKB = wholeNumber('photo-kb', values['photo-kb'], 50);
const requireAPI = createRequire(new URL('../api/package.json', import.meta.url));
const { io } = requireAPI('socket.io-client');
const now = () => performance.now();
const selected = (name) => tests.includes(name);

await main(async () => {
	const directory = tempDirectory();
	const [port, webPort] = await freePorts(2);
	const api = `http://${host}:${port}`;
	const origin = `http://${host}:${webPort}`;
	const { ids } = await startChild('api-child.mjs', {
		directory,
		port,
		host,
		origin,
		friends,
		others,
		photoKB
	});
	const { samples, add } = recorder();
	const sockets = new Set();
	onCleanup(() => sockets.forEach((socket) => socket.disconnect()));

	async function login(username) {
		const response = await fetch(api + '/api/auth/sign-in/username', {
			method: 'POST',
			headers: { origin, 'content-type': 'application/json' },
			body: JSON.stringify({ username, password: 'guest' })
		});
		if (!response.ok) throw Error(`Sign in failed with HTTP ${response.status}`);
		await response.arrayBuffer();
		return response.headers
			.getSetCookie()
			.map((cookie) => cookie.split(';')[0])
			.join('; ');
	}

	const agent = new http.Agent({ keepAlive: true, noDelay: true });
	onCleanup(() => agent.destroy());

	function request(path, cookie) {
		return new Promise((resolve, reject) => {
			const started = now();
			const headers = { origin, cookie, 'accept-encoding': 'gzip, br' };
			http
				.get(api + path, { agent, headers }, (response) => {
					let bytes = 0;
					response.on('data', (chunk) => (bytes += chunk.length));
					response.on('error', reject);
					response.on('end', () => {
						if (response.statusCode !== 200)
							return reject(Error(`${path} returned HTTP ${response.statusCode}`));
						resolve({ ms: now() - started, bytes });
					});
				})
				.on('error', reject);
		});
	}

	async function open(cookie, device) {
		const socket = io(api, {
			transports: ['websocket'],
			forceNew: true,
			reconnection: false,
			extraHeaders: { cookie, origin }
		});
		sockets.add(socket);
		await new Promise((resolve, reject) => {
			socket.once('connect', resolve);
			socket.once('connect_error', reject);
		});
		if (device) await ask(socket, 'peer:register', device);
		return socket;
	}

	async function ask(socket, name, data) {
		const answer = await socket.timeout(10000).emitWithAck(name, data);
		if (!answer?.ok) throw Error(`${name}: ${answer?.error ?? 'failed'}`);
		return answer;
	}

	function close(socket) {
		socket.disconnect();
		sockets.delete(socket);
	}

	const device = (deviceType) => ({
		id: randomUUID(),
		name: 'Benchmark ' + deviceType,
		deviceType,
		protocol: 1,
		capabilities: { receive: true, control: true }
	});
	const track = (i) => ({
		id: randomUUID(),
		title: `Track ${i} with a typical title`,
		artist: 'Benchmark Artist',
		album: 'Benchmark Album',
		duration: 180
	});

	const guest = await login('guest');
	const endpoints = {
		session: '/api/auth/get-session',
		me: '/get/me',
		meHash: '/get/me?pfp=hash',
		friends: '/user/friends/me',
		requests: '/user/friends/me/requests',
		photo: `/public/get/pfp/${ids[0]}`
	};

	if (selected('login')) {
		await login('friend0');
		for (let i = 0; i < Math.min(runs, 20); i++) {
			const started = now();
			await login('friend0');
			add({ loginMs: now() - started });
		}
	}

	if (selected('http')) {
		for (const [name, path] of Object.entries(endpoints)) {
			for (let i = 0; i < 20; i++) await request(path, guest);
			for (let i = 0; i < runs; i++) {
				const { ms, bytes } = await request(path, guest);
				add({ [`${name}Ms`]: ms });
				if (i === 0) add({ [`${name}KB`]: bytes / 1024 });
			}
		}
	}

	if (selected('load')) {
		for (const name of ['session', 'me', 'meHash', 'friends']) {
			for (let round = 0; round < 3; round++) {
				const latencies = [];
				const started = now();
				const until = started + 1500;
				await Promise.all(
					Array.from({ length: 32 }, async () => {
						while (now() < until) latencies.push((await request(endpoints[name], guest)).ms);
					})
				);
				const elapsed = now() - started;
				latencies.sort((a, b) => a - b);
				add({
					[`${name}LoadRps`]: (latencies.length * 1000) / elapsed,
					[`${name}LoadP95Ms`]: latencies[Math.ceil(latencies.length * 0.95) - 1]
				});
			}
		}
	}

	if (selected('playback')) {
		const player = await open(guest, device('desktop'));
		const listeners = [];
		for (let i = 0; i < 20; i++) listeners.push(await open(await login('friend' + i)));
		for (let i = -5; i < runs; i++) {
			const playbackId = randomUUID();
			const title = 'Playback ' + i;
			const received = Promise.all(
				listeners.map(
					(socket) =>
						new Promise((resolve, reject) => {
							const timer = setTimeout(() => {
								socket.off('listening', check);
								reject(Error('A friend never received the update.'));
							}, 10000);
							function check({ listening }) {
								if (listening?.current?.title !== title) return;
								clearTimeout(timer);
								socket.off('listening', check);
								resolve();
							}
							socket.on('listening', check);
						})
				)
			);
			const started = now();
			const acknowledged = ask(player, 'playbackStart', {
				playbackId,
				title,
				artist: 'Artist',
				album: 'Album',
				duration: 180
			}).then(() => now() - started);
			await received;
			const fanout = now() - started;
			const ack = await acknowledged;
			if (i >= 0) add({ playbackStartMs: ack, playbackFanoutMs: fanout });
		}
		[player, ...listeners].forEach(close);
	}

	if (selected('connect')) {
		const [desktop, mobile] = [device('desktop'), device('mobile')];
		const player = await open(guest, desktop);
		const remote = await open(guest, mobile);
		player.on('connect:command', (_, reply) => reply({ ok: true }));
		const state = {
			track: { ...track(0), artwork: 'data:image/jpeg;base64,' + 'A'.repeat(60000) },
			playing: true,
			position: 0,
			duration: 180,
			shuffle: false,
			loop: 'off',
			volume: 50,
			source: { type: 'tracks', label: 'Library' },
			queue: Array.from({ length: 50 }, (_, i) => track(i))
		};
		add({ remoteStateKB: Buffer.byteLength(JSON.stringify(state)) / 1024 });
		for (let i = -10; i < runs; i++) {
			const position = Math.abs(i) + (i < 0 ? 1000 : 0);
			const received = once(remote, 'connect:state');
			let started = now();
			player.emit('connect:state', { ...state, position });
			const [update] = await received;
			const relay = now() - started;
			if (update.state?.position !== position) throw Error('Unexpected remote state.');
			started = now();
			await ask(remote, 'connect:command', {
				targetDeviceId: desktop.id,
				command: { type: 'toggle' }
			});
			if (i >= 0) add({ remoteStateMs: relay, remoteCommandMs: now() - started });
		}
		[player, remote].forEach(close);
	}

	if (selected('reconnect')) {
		const cookies = [];
		for (let i = 0; i < 20; i++) cookies.push(await login('friend' + i));
		for (let round = -1; round < 5; round++) {
			const started = now();
			const opened = await Promise.all(
				Array.from({ length: 100 }, (_, i) => open(cookies[i % 20], device('desktop')))
			);
			if (round >= 0) add({ reconnect100Ms: now() - started });
			opened.forEach(close);
			await new Promise((resolve) => setTimeout(resolve, 200));
		}
	}

	saveReport(
		values.out,
		{ suite: 'api', tests, runs, users: friends + others + 1, friends, photoKB },
		samples
	);
}, 300000);
