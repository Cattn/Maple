import { execFileSync, fork, spawn } from 'node:child_process';
import { once } from 'node:events';
import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	rmSync,
	symlinkSync,
	unlinkSync,
	writeFileSync
} from 'node:fs';
import { createServer } from 'node:net';
import { cpus, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../../', import.meta.url));
export const host = '127.0.0.1';
const cleanups = [];
let stopping;

export const onCleanup = (work) => cleanups.push(work);

export function stop(code) {
	stopping ??= (async () => {
		for (const work of cleanups.reverse()) {
			try {
				await work();
			} catch (error) {
				console.error('Cleanup failed:', error);
				code = 1;
			}
		}
		process.exit(code);
	})();
	return stopping;
}

export async function main(work, timeoutMs) {
	for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => stop(1));
	const timer = setTimeout(() => {
		console.error('Benchmark timed out.');
		void stop(1);
	}, timeoutMs);
	timer.unref();
	try {
		await work();
		await stop(0);
	} catch (error) {
		if (!stopping) console.error(error);
		await stop(1);
	}
}

export function wholeNumber(name, value, minimum) {
	const number = Number(value);
	if (!Number.isSafeInteger(number) || number < minimum)
		throw Error(`--${name} must be a whole number of at least ${minimum}.`);
	return number;
}

export function pickTests(value, available) {
	const names = value.split(',').map((name) => name.trim());
	if (names.some((name) => name !== 'all' && !available.includes(name)))
		throw Error('Invalid --tests. Use all or a comma-separated list of: ' + available.join(', '));
	return names.includes('all') ? available : available.filter((name) => names.includes(name));
}

export async function freePorts(count) {
	const listeners = Array.from({ length: count }, () => createServer());
	for (const listener of listeners) {
		listener.listen(0, host);
		await once(listener, 'listening');
	}
	const ports = listeners.map((listener) => listener.address().port);
	await Promise.all(listeners.map((listener) => new Promise((done) => listener.close(done))));
	return ports;
}

export function tempDirectory() {
	const directory = mkdtempSync(join(tmpdir(), 'maple-bench-'));
	onCleanup(() => rmSync(directory, { recursive: true, force: true, maxRetries: 20 }));
	return directory;
}

export async function startChild(script, options, env = {}) {
	const child = fork(fileURLToPath(new URL(script, import.meta.url)), [JSON.stringify(options)], {
		cwd: options.cwd ?? root,
		env: { ...process.env, ...env },
		stdio: ['ignore', 'ignore', 'inherit', 'ipc']
	});
	onCleanup(async () => {
		if (child.exitCode !== null || child.signalCode !== null) return;
		const closed = once(child, 'exit');
		child.kill();
		await closed;
	});
	const result = await Promise.race([
		once(child, 'message').then(([message]) => message),
		once(child, 'exit').then(([code]) => {
			throw Error(`${script} exited early with code ${code}.`);
		})
	]);
	child.on('exit', (code) => {
		if (stopping) return;
		console.error(`${script} exited unexpectedly with code ${code}.`);
		void stop(1);
	});
	return result;
}

export async function buildApp(directory) {
	const target = resolve(directory);
	const modules = join(target, 'node_modules');
	const ready = existsSync(join(target, 'build', 'handler.js'));
	mkdirSync(target, { recursive: true });
	if (!ready) {
		const skipped = [join(root, 'api', 'node_modules'), join(root, 'api', 'dist')];
		for (const name of [
			'src',
			'static',
			'api',
			'package.json',
			'server.js',
			'svelte.config.js',
			'tsconfig.json',
			'vite.config.ts'
		])
			cpSync(join(root, name), join(target, name), {
				recursive: true,
				filter: (path) => !skipped.includes(path) && !/\.env|\.sqlite/.test(path)
			});
	}
	symlinkSync(join(root, 'node_modules'), modules, 'junction');
	onCleanup(() => unlinkSync(modules));
	if (ready) return target;
	console.log('Building an isolated production copy...');
	const child = spawn(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), 'build'], {
		cwd: target,
		stdio: ['ignore', 'pipe', 'pipe'],
		windowsHide: true
	});
	onCleanup(async () => {
		if (child.exitCode !== null || child.signalCode !== null) return;
		const closed = once(child, 'exit');
		child.kill();
		await closed;
	});
	let log = '';
	for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => (log += data));
	const [code] = await once(child, 'exit');
	if (code !== 0) throw Error('Build failed:\n' + log.slice(-4000));
	return target;
}

const percentile = (sorted, q) => sorted[Math.ceil(q * sorted.length) - 1];

export function summarize(samples) {
	return Object.fromEntries(
		Object.entries(samples).map(([metric, values]) => {
			const sorted = [...values].sort((a, b) => a - b);
			return [
				metric,
				{
					p50: percentile(sorted, 0.5),
					p95: percentile(sorted, 0.95),
					mean: sorted.reduce((sum, value) => sum + value, 0) / sorted.length,
					count: sorted.length
				}
			];
		})
	);
}

export function recorder() {
	const samples = {};
	return {
		samples,
		add(row) {
			for (const [metric, value] of Object.entries(row)) {
				if (!Number.isFinite(value)) throw Error(`${metric} was not measured.`);
				(samples[metric] ??= []).push(Math.round(value * 1000) / 1000);
			}
		}
	};
}

function commit() {
	try {
		const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
		const changed = git('status', '--porcelain', '--', 'src', 'api', 'static', 'server.js');
		return git('rev-parse', '--short', 'HEAD') + (changed ? '-dirty' : '');
	} catch {
		return null;
	}
}

export function saveReport(path, details, samples) {
	const summary = summarize(samples);
	const report = {
		timestamp: new Date().toISOString(),
		commit: commit(),
		node: process.version,
		cpu: cpus()[0]?.model,
		...details,
		summary,
		samples
	};
	writeFileSync(path, JSON.stringify(report, null, 2) + '\n');
	console.table(
		Object.fromEntries(
			Object.entries(summary).map(([metric, { p50, p95, count }]) => [
				metric,
				{ p50: p50.toFixed(2), p95: p95.toFixed(2), samples: count }
			])
		)
	);
	console.log('Saved ' + path);
}
