import { io } from 'socket.io-client';
import * as peer from '../src/lib/peerManager.ts';

const { api, runs, warmup = 0, idle, tests } = window.settings;
const selected = (...names) => names.some((name) => tests.includes(name));
const now = () => performance.now();
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const status = document.querySelector('pre');
const samples = [];
const file = new File([new Uint8Array(8 * 1024 * 1024)], 'benchmark.bin', {
	type: 'application/octet-stream'
});
const track = {
	id: crypto.randomUUID(),
	title: 'Benchmark',
	artist: 'Maple',
	album: 'Test',
	year: 2026,
	fileName: file.name,
	duration: 180,
	trackNumber: 1,
	disk: 1,
	ext: 'bin'
};
const library = Array.from({ length: 1000 }, (_, i) => ({
	id: String(i),
	title: 'Track ' + i,
	artist: 'Maple'
}));
const device = (deviceType) => ({
	id: crypto.randomUUID(),
	name: 'Benchmark ' + deviceType,
	deviceType,
	protocol: 1,
	capabilities: { receive: true, control: true }
});
const desktop = device('desktop'),
	mobile = device('mobile');
function event(target, name) {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(Error('Timeout waiting for ' + name)), 20000);
		target.once(name, (value) => {
			clearTimeout(timer);
			resolve(value);
		});
	});
}
async function ask(socket, name, ...args) {
	const answer = await socket.timeout(12000).emitWithAck(name, ...args);
	if (!answer?.ok && !Array.isArray(answer)) throw Error(answer?.error || name + ' failed');
	return answer;
}
async function connect(socket) {
	const ready = event(socket, 'connect');
	socket.connect();
	await ready;
}
async function transfer(sender, receiver, row) {
	const start = now();
	const [offer, incoming] = await Promise.all([
		ask(sender, 'peer:offer', {
			targetDeviceId: mobile.id,
			file: { name: file.name, size: file.size, type: file.type }
		}),
		event(receiver, 'peer:incoming')
	]);
	const transferId = offer.transferId;
	if (incoming.id !== transferId) throw Error('Unexpected offer');
	await Promise.all([
		ask(receiver, 'peer:respond', { transferId, accepted: true }),
		event(sender, 'peer:decision')
	]);
	row.offerMs = now() - start;
	let source, target;
	try {
		const signal = event(sender, 'peer:connect');
		target = peer.createPeer(api + '/peerjs', transferId);
		source = peer.createPeer(api + '/peerjs', transferId + '-sender');
		await Promise.all([signal, event(target, 'open'), event(source, 'open')]);
		row.signalingMs = now() - start;
		let bytes = 0;
		const receive = async () => {
			const conn = await event(target, 'connection');
			const header = await peer.receiveStart(conn, { transferId, size: file.size }, async () => {});
			return peer.receiveChunks(conn, header, async (data) => {
				if (!bytes) row.firstChunkMs = now() - start;
				bytes += data.byteLength;
			});
		};
		const send = async () => {
			const conn = await peer.connectToPeer(source, transferId);
			row.channelMs = now() - start;
			await peer.sendStart(conn, transferId, file.size, track);
			const t = now();
			const digest = await peer.sendChunks(conn, file);
			await peer.sendEnd(conn, digest);
			return { t, digest };
		};
		const [received, { t, digest }] = await Promise.all([receive(), send()]);
		const end = now();
		if (received !== digest || bytes !== file.size) throw Error('Transfer verification failed');
		row.payloadMs = end - t;
		row.MiBps = ((bytes / 1048576) * 1000) / row.payloadMs;
		row.Mbps = (bytes * 8) / 1000 / row.payloadMs;
		await ask(receiver, 'peer:finish', { transferId, outcome: 'completed' });
		row.totalMs = now() - start;
	} finally {
		source?.destroy();
		target?.destroy();
	}
}
async function sample() {
	const row = {};
	const socket = () =>
		io(api, {
			autoConnect: false,
			forceNew: true,
			withCredentials: true,
			reconnection: false,
			transports: ['websocket', 'polling'],
			tryAllTransports: true
		});
	const a = socket(),
		b = socket();
	try {
		let t = now();
		if (selected('html')) {
			const page = await fetch('/', { cache: 'no-store' });
			if (!page.ok) throw Error('Frontend HTTP ' + page.status);
			await page.arrayBuffer();
			row.htmlMs = now() - t;
		}
		if (!selected('connect', 'reconnect', 'manifest', 'transfer')) return row;
		await connect(a);
		await ask(a, 'peer:register', desktop);
		a.on('peer:manifest', (reply) => reply(library));
		a.emit('connect:state', {
			track,
			playing: true,
			position: 12,
			duration: 180,
			shuffle: false,
			loop: 'off',
			volume: 50,
			source: { type: 'library' },
			queue: []
		});
		t = now();
		await connect(b);
		if (selected('connect')) row.connectMs = now() - t;
		if (!selected('reconnect', 'manifest', 'transfer')) return row;
		await ask(b, 'peer:register', mobile);
		if (selected('reconnect')) {
			b.disconnect();
			await delay(idle);
			const resume = now();
			await connect(b);
			row.reconnectMs = now() - resume;
			await ask(b, 'peer:register', mobile);
			t = now();
			const states = await ask(b, 'connect:sync');
			if (!states.some((s) => s.deviceId === desktop.id && s.state?.track?.id === track.id))
				throw Error('Missing remote state');
			row.syncMs = now() - t;
			row.restoredMs = now() - resume;
		}
		if (selected('manifest')) {
			t = now();
			const manifest = await ask(b, 'peer:manifest', { targetDeviceId: desktop.id });
			if (manifest.tracks.length !== library.length) throw Error('Incomplete manifest');
			row.manifestMs = now() - t;
		}
		if (selected('transfer')) await transfer(a, b, row);
		return row;
	} finally {
		a.disconnect();
		b.disconnect();
	}
}
async function run() {
	const login = await fetch(api + '/api/auth/sign-in/username', {
		method: 'POST',
		credentials: 'include',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ username: 'guest', password: 'guest' })
	});
	if (!login.ok) throw Error('Guest login HTTP ' + login.status);
	try {
		let coldHtmlMs;
		for (let i = 0; i < warmup; i++) {
			status.textContent = 'Warming up ' + (i + 1) + ' / ' + warmup;
			const warm = await sample();
			if (i === 0 && warm.htmlMs !== undefined) coldHtmlMs = warm.htmlMs;
		}
		for (let i = 0; i < runs; i++) {
			status.textContent = 'Running ' + (i + 1) + ' / ' + runs;
			samples.push(await sample());
		}
		const summary = {};
		for (const key of Object.keys(samples[0])) {
			const sorted = samples.map((r) => r[key]).sort((a, b) => a - b);
			const p = (q) => sorted[Math.ceil(q * runs) - 1];
			summary[key] = { p50: p(0.5), p95: p(0.95), mean: sorted.reduce((a, b) => a + b, 0) / runs };
		}
		return {
			timestamp: new Date().toISOString(),
			browser: navigator.userAgent,
			api,
			frontend: location.origin,
			tests,
			runs,
			warmup,
			idle,
			bytes: file.size,
			tracks: library.length,
			chunk: peer.CHUNK_SIZE,
			window: peer.SEND_WINDOW,
			...(coldHtmlMs !== undefined ? { coldHtmlMs } : {}),
			summary,
			samples
		};
	} finally {
		await fetch(api + '/api/auth/sign-out', {
			method: 'POST',
			credentials: 'include',
			headers: { 'content-type': 'application/json' },
			body: '{}'
		});
	}
}
const result = await run().catch((e) => ({ error: String(e), samples }));
status.textContent = JSON.stringify(result, null, 2);
await fetch('/benchmarks/result', { method: 'POST', body: JSON.stringify(result) });
