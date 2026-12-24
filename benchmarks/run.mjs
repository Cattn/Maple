#!/usr/bin/env node
import { mkdir, stat, readdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import { randomUUID } from 'node:crypto';
import { io } from 'socket.io-client';
import WebSocket from 'ws';

const args = parseArgs(process.argv.slice(2));
const base = args.base ?? 'http://127.0.0.1:3000';
const runs = positiveInt(args.runs, 5);
const idleMs = Math.max(0, Number(args['idle-ms'] ?? 5000));
const paths = String(args.paths ?? '/,/manifest.webmanifest').split(',').map((path) => path.trim()).filter(Boolean);
const cookie = args.cookie;
const origin = args.origin ?? base;
const temp = await mkdtemp(join(tmpdir(), 'maple-benchmark-'));
const report = { metadata: { timestamp: new Date().toISOString(), base, runs, idleMs, paths }, benchmarks: [] };

try {
	if (args.file) report.metadata.file = await fileMetadata(args.file);
	if (args['music-dir']) report.metadata.musicDirectory = await directoryMetadata(args['music-dir']);
	for (const path of paths) await benchmarkHttp(path);
	if (!cookie) {
		report.benchmarks.push(skipped('socket', 'Provide --cookie for authenticated Socket.IO measurements.'));
	} else {
		await benchmarkSocketConnect();
		await benchmarkSocketReconnect();
		await benchmarkSocketSync();
		if (args['sender-device'] && args['receiver-device']) await benchmarkPeerSignaling();
		else report.benchmarks.push(skipped('peer-signaling', 'Provide --sender-device and --receiver-device to measure signaling.'));
	}
	report.benchmarks.push(skipped('transfer-throughput', 'PeerJS data channels require a browser WebRTC implementation. Use two Maple clients to measure bytes transferred per second.'));
	const output = JSON.stringify(report, null, 2) + '\n';
	if (args.out) {
		const destination = resolve(args.out);
		await mkdir(resolve(destination, '..'), { recursive: true });
		await writeFile(destination, output, 'utf8');
		console.error(`Wrote ${destination}`);
	}
	process.stdout.write(output);
} finally {
	await rm(temp, { recursive: true, force: true });
}

async function benchmarkHttp(path) {
	const samples = [];
	for (let i = 0; i < runs; i++) {
		const started = performance.now();
		try {
			const response = await fetch(new URL(path, base));
			const body = await response.arrayBuffer();
			const ms = elapsed(started);
			samples.push({ ms, ok: response.ok, status: response.status, bytes: body.byteLength, throughputMbps: ms ? Number((body.byteLength * 8 / (ms / 1000) / 1e6).toFixed(3)) : null });
		} catch (error) { samples.push({ ms: elapsed(started), ok: false, error: errorMessage(error) }); }
	}
	report.benchmarks.push(summarize(`http:${path}`, samples, { unit: 'ms', metric: 'request time' }));
}

async function benchmarkSocketConnect() {
	const samples = [];
	for (let i = 0; i < runs; i++) {
		const started = performance.now();
		const socket = createSocket();
		try { await once(socket, 'connect', 10000); samples.push({ ms: elapsed(started), ok: true }); }
		catch (error) { samples.push({ ms: elapsed(started), ok: false, error: errorMessage(error) }); }
		finally { socket.disconnect(); }
	}
	report.benchmarks.push(summarize('socket-connect', samples, { unit: 'ms', metric: 'connect event time' }));
}

async function benchmarkSocketReconnect() {
	const samples = [];
	for (let i = 0; i < runs; i++) {
		const socket = createSocket();
		try {
			await once(socket, 'connect', 10000);
			socket.disconnect();
			if (idleMs) await delay(idleMs);
			const started = performance.now();
			const next = createSocket();
			try { await once(next, 'connect', 10000); samples.push({ ms: elapsed(started), ok: true }); }
			catch (error) { samples.push({ ms: elapsed(started), ok: false, error: errorMessage(error) }); }
			finally { next.disconnect(); }
		} catch (error) { samples.push({ ms: 0, ok: false, error: `initial connection: ${errorMessage(error)}` }); socket.disconnect(); }
	}
	report.benchmarks.push(summarize('socket-reconnect', samples, { unit: 'ms', metric: 'fresh connect after idle' }));
}

async function benchmarkSocketSync() {
	const samples = [];
	for (let i = 0; i < runs; i++) {
		const socket = createSocket();
		try {
			await once(socket, 'connect', 10000);
			const started = performance.now();
			await socket.timeout(10000).emitWithAck('connect:sync');
			samples.push({ ms: elapsed(started), ok: true });
		} catch (error) { samples.push({ ms: 0, ok: false, error: errorMessage(error) }); }
		finally { socket.disconnect(); }
	}
	report.benchmarks.push(summarize('socket-sync', samples, { unit: 'ms', metric: 'connect:sync acknowledgement' }));
}

async function benchmarkPeerSignaling() {
	const samples = [];
	for (let i = 0; i < runs; i++) {
		const sender = createSocket();
		const receiver = createSocket();
		let peerSocket;
		try {
			await Promise.all([once(sender, 'connect', 10000), once(receiver, 'connect', 10000)]);
			await register(sender, args['sender-device'], 'benchmark sender');
			await register(receiver, args['receiver-device'], 'benchmark receiver');
			const file = report.metadata.file ?? { name: 'benchmark.bin', size: 1024, type: 'application/octet-stream' };
			const incoming = once(receiver, 'peer:incoming', 10000);
			const started = performance.now();
			const offer = await sender.timeout(10000).emitWithAck('peer:offer', { targetDeviceId: args['receiver-device'], file: { name: file.name, size: file.size, type: file.type } });
			if (!offer?.ok) throw new Error(offer?.error ?? 'peer:offer failed');
			const incomingOffer = await incoming;
			const transferId = incomingOffer?.id ?? offer.transferId;
			const connected = once(sender, 'peer:connect', 10000);
			const acceptedStarted = performance.now();
			const accepted = once(sender, 'peer:decision', 10000);
			receiver.timeout(10000).emitWithAck('peer:respond', { transferId, accepted: true });
			await accepted;
			peerSocket = await openPeerSocket(transferId);
			const connectedEvent = await connected;
			samples.push({ ms: elapsed(started), acceptedMs: elapsed(acceptedStarted), ok: true, transferId, peerConnect: connectedEvent?.transferId === transferId });
			await sender.timeout(10000).emitWithAck('peer:finish', { transferId, outcome: 'failed' }).catch(() => undefined);
		} catch (error) { samples.push({ ms: 0, ok: false, error: errorMessage(error) }); }
		finally { peerSocket?.close(); sender.disconnect(); receiver.disconnect(); }
	}
	report.benchmarks.push(summarize('peer-signaling', samples, { unit: 'ms', metric: 'offer to peer:connect' }));
}

function createSocket() { return io(base, { transports: ['websocket'], reconnection: false, extraHeaders: { cookie, origin } }); }
function openPeerSocket(id) {
	return new Promise((resolve, reject) => {
		const url = `${base.replace(/^http/, 'ws')}/peerjs/peerjs?key=peerjs&id=${encodeURIComponent(id)}&token=${randomUUID()}`;
		const socket = new WebSocket(url, { headers: { origin } });
		const timer = setTimeout(() => { socket.close(); reject(new Error('Timed out opening PeerJS signaling socket')); }, 10000);
		socket.once('message', () => { clearTimeout(timer); resolve(socket); });
		socket.once('error', (error) => { clearTimeout(timer); reject(error); });
	});
}
async function register(socket, id, name) {
	const reply = await socket.timeout(10000).emitWithAck('peer:register', { id, name, deviceType: 'desktop', protocol: 1, capabilities: { receive: true, control: true } });
	if (!reply?.ok) throw new Error(reply?.error ?? `Could not register ${name}`);
}
function summarize(name, samples, details) {
	const successful = samples.filter((sample) => sample.ok && Number.isFinite(sample.ms)).map((sample) => sample.ms).sort((a, b) => a - b);
	return { name, ...details, samples, successCount: successful.length, percentiles: successful.length ? { min: successful[0], p50: percentile(successful, 0.5), p95: percentile(successful, 0.95), max: successful.at(-1), average: successful.reduce((a, b) => a + b, 0) / successful.length } : null };
}
function skipped(name, reason) { return { name, skipped: true, reason, samples: [] }; }
function percentile(values, rank) { return values[Math.min(values.length - 1, Math.ceil(rank * values.length) - 1)]; }
function elapsed(started) { return Number((performance.now() - started).toFixed(3)); }
function delay(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
function once(emitter, event, timeoutMs) {
	return new Promise((resolve, reject) => {
		const timer = setTimeout(() => { cleanup(); reject(new Error(`Timed out waiting for ${event}`)); }, timeoutMs);
		const onEvent = (...values) => { cleanup(); resolve(values.length > 1 ? values : values[0]); };
		const onError = (error) => { cleanup(); reject(error instanceof Error ? error : new Error(String(error))); };
		const cleanup = () => { clearTimeout(timer); emitter.off(event, onEvent); emitter.off('connect_error', onError); };
		emitter.once(event, onEvent); emitter.once('connect_error', onError);
	});
}
function errorMessage(error) { return error instanceof Error ? error.message : String(error); }
function positiveInt(value, fallback) { const number = Number(value); return Number.isInteger(number) && number > 0 ? number : fallback; }
function parseArgs(values) {
	const result = {};
	for (let i = 0; i < values.length; i++) { if (!values[i].startsWith('--')) continue; const key = values[i].slice(2); result[key] = values[i + 1]?.startsWith('--') || values[i + 1] === undefined ? true : values[++i]; }
	return result;
}
async function fileMetadata(file) { const info = await stat(file); return { name: file.split(/[\\/]/).at(-1), size: info.size, type: 'audio/mpeg' }; }
async function directoryMetadata(directory) {
	const entries = await readdir(directory, { withFileTypes: true }); let files = 0; let bytes = 0;
	for (const entry of entries) if (entry.isFile()) { files++; bytes += (await stat(join(directory, entry.name))).size; }
	return { path: resolve(directory), files, bytes };
}
