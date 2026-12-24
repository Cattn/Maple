import { createRequire } from 'node:module';
import { once } from 'node:events';
import { createServer as createListener } from 'node:net';
import { randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { createServer, normalizePath } from 'vite';

const requireAPI = createRequire(new URL('../api/package.json', import.meta.url));
requireAPI('tsx/cjs');
const { createMaple } = requireAPI('./app.ts');
const { loadConfig } = requireAPI('./config.ts');
const { password } = requireAPI('./auth/password.ts');
const { createFile } = requireAPI('./storage/create-file.ts');
const { openDatabase } = requireAPI('./storage/sqlite.ts');

const { values } = parseArgs({
	options: {
		tests: { type: 'string', default: 'all' },
		runs: { type: 'string', default: '5' },
		warmup: { type: 'string', default: '1' },
		'idle-ms': { type: 'string', default: '5000' },
		'api-port': { type: 'string' },
		'frontend-port': { type: 'string' },
		out: { type: 'string' },
		manual: { type: 'boolean' }
	}
});
const runs = Number(values.runs),
	warmup = Number(values.warmup),
	idle = Number(values['idle-ms']);
if (
	!Number.isSafeInteger(runs) ||
	runs < 1 ||
	!Number.isSafeInteger(warmup) ||
	warmup < 0 ||
	!Number.isSafeInteger(idle) ||
	idle < 0
)
	throw Error('Invalid runs, warmup or idle delay');
const available = ['html', 'connect', 'reconnect', 'manifest', 'transfer'];
const requestedTests = values.tests.split(',').map((name) => name.trim());
if (requestedTests.some((name) => name !== 'all' && !available.includes(name)))
	throw Error('Invalid --tests. Use all or a comma-separated list of: ' + available.join(', '));
const tests = requestedTests.includes('all')
	? available
	: available.filter((name) => requestedTests.includes(name));
const host = '127.0.0.1';
const apiPort = values['api-port'] ?? process.env.MAPLE_BENCH_API_PORT;
const frontendPort = values['frontend-port'] ?? process.env.MAPLE_BENCH_FRONTEND_PORT;
if (
	Number(apiPort) === Number(frontendPort) ||
	[apiPort, frontendPort].some(
		(n) => n !== undefined && (!Number.isInteger(Number(n)) || Number(n) < 1 || Number(n) > 65535)
	)
)
	throw Error('Choose distinct --api-port and --frontend-port values from 1 to 65535.');

// Maple needs both origins before startup. Hold each port until its server takes over.
async function reserve(requested, preferred, other) {
	const listener = createListener((socket) => socket.destroy());
	let candidate = Number(requested ?? preferred);
	for (;;) {
		while (requested === undefined && (candidate === Number(other) || candidate === 5173))
			candidate++;
		try {
			listener.listen(candidate, host);
			await once(listener, 'listening');
			return listener;
		} catch (error) {
			if (
				requested !== undefined ||
				!['EADDRINUSE', 'EACCES'].includes(error.code) ||
				candidate >= 65535
			)
				throw error;
			candidate++;
		}
	}
}
const apiLease = await reserve(apiPort, 3100, frontendPort);
const webLease = await reserve(frontendPort, 5174, apiPort).catch((error) => {
	apiLease.close();
	throw error;
});
const port = apiLease.address().port;
const web = webLease.address().port;
const report =
	values.out ??
	(port === 3100 && web === 5174
		? 'benchmarks/results.json'
		: `benchmarks/results-${port}-${web}.json`);
const api = `http://${host}:${port}`;
const origin = `http://${host}:${web}`;
process.env.PUBLIC_API_URL = api;
process.env.PUBLIC_PEER_SERVER = api + '/peerjs';
const dir = mkdtempSync(join(tmpdir(), 'maple-bench-'));
let db, maple, vite, stopping, browser;
function launch(url) {
	const candidates = [
		...[process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
			.filter(Boolean)
			.flatMap((root) => [
				join(root, 'Google/Chrome/Application/chrome.exe'),
				join(root, 'Microsoft/Edge/Application/msedge.exe')
			]),
		'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
		'/usr/bin/google-chrome',
		'/usr/bin/chromium',
		'/usr/bin/chromium-browser',
		'/snap/bin/chromium'
	];
	const executable = process.env.MAPLE_BENCH_BROWSER || candidates.find((path) => existsSync(path));
	if (!executable) throw Error('Set MAPLE_BENCH_BROWSER to a Chromium executable or use --manual.');
	browser = spawn(
		executable,
		[
			'--headless=new',
			'--no-first-run',
			'--no-default-browser-check',
			'--disable-background-networking',
			'--user-data-dir=' + join(dir, 'profile'),
			url
		],
		{ stdio: 'ignore', windowsHide: true }
	);
	browser.once('error', (error) => {
		console.error(error);
		void stop(1);
	});
	browser.once('exit', () => {
		if (!stopping) {
			console.error('Browser exited early. Try --manual.');
			void stop(1);
		}
	});
}
async function stop(code) {
	if (stopping) return;
	stopping = true;
	try {
		if (browser?.pid && browser.exitCode === null && browser.signalCode === null) {
			const closed = once(browser, 'exit');
			browser.kill();
			await closed;
		}
		maple?.server.closeAllConnections();
		await Promise.all([maple?.io.close(), vite?.close()]);
	} finally {
		db?.close();
		rmSync(dir, { recursive: true, force: true, maxRetries: 10 });
		process.exit(code);
	}
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => stop(1));
try {
	const file = join(dir, 'guest.sqlite');
	await createFile(file, () => {});
	db = openDatabase(file);
	const config = loadConfig(
		{
			PORT: String(port),
			API_URL: api,
			FRONTEND_URL: origin,
			SQLITE_PATH: file,
			BETTER_AUTH_SECRET: randomBytes(32).toString('hex')
		},
		true
	);
	// Same verified guest fixture as the API preview.
	const id = randomUUID(),
		now = new Date().toISOString(),
		hash = await password.hash('guest');
	db.transaction((tx) => {
		tx.run(
			"INSERT INTO auth_user (id,name,email,emailVerified,createdAt,updatedAt,username,displayUsername) VALUES (?, 'guest','guest@example.test',1,?,?,'guest','guest')",
			[id, now, now]
		);
		tx.run(
			"INSERT INTO auth_account (id,accountId,providerId,userId,password,createdAt,updatedAt) VALUES (?,?,'credential',?,?,?,?)",
			[randomUUID(), id, id, hash, now, now]
		);
	});
	maple = createMaple(config, db, async () => {});
	apiLease.close();
	maple.server.listen(port, host);
	await once(maple.server, 'listening');
	vite = await createServer({
		optimizeDeps: { include: ['peerjs', 'hash-wasm', 'socket.io-client', 'zod'] },
		cacheDir: join(dir, 'vite'),
		server: { host, port: web, strictPort: true, open: false, hmr: false },
		plugins: [
			{
				name: 'maple-bench',
				enforce: 'pre',
				configureServer(server) {
					server.config.server.fs.allow.push(
						normalizePath(process.cwd()) + '/benchmarks',
						normalizePath(join(dir, 'vite'))
					);
					server.middlewares.use(async (req, res, next) => {
						if (req.url === '/benchmarks/') {
							res.setHeader('Content-Type', 'text/html; charset=utf-8');
							res.end(
								'<pre>Running Maple benchmarks…</pre><script>window.settings=' +
									JSON.stringify({ api, runs, warmup, idle, tests }) +
									'</script><script type="module" src="/benchmarks/browser.js"></script>'
							);
						} else if (
							req.url === '/benchmarks/result' &&
							req.method === 'POST' &&
							req.headers.origin === origin
						) {
							let body = '';
							for await (const chunk of req) body += chunk;
							try {
								const result = JSON.parse(body);
								const output = JSON.stringify(result, null, 2) + '\n';
								if (
									result.error ||
									result.samples?.length !== runs ||
									!Object.keys(result.summary ?? {}).length
								) {
									throw Error(result.error || 'Incomplete benchmark report');
								}
								writeFileSync(report, output);
								console.table(
									Object.fromEntries(
										Object.entries(result.summary).map(([key, stats]) => [
											key,
											{ p50: stats.p50.toFixed(2), p95: stats.p95.toFixed(2) }
										])
									)
								);
								console.log('Saved ' + report);
								res.end('OK', () => stop(result.error ? 1 : 0));
							} catch (error) {
								console.error(error);
								res.writeHead(500).end();
								await stop(1);
							}
						} else next();
					});
				}
			}
		]
	});
	webLease.close();
	await vite.listen();
	console.log(`Tests ${tests.join(',')} | API ${api} | Frontend ${origin} | Report ${report}`);
	const url = origin + '/benchmarks/';
	if (values.manual) console.log('Open in a private browser window: ' + url);
	else launch(url);
	setTimeout(
		() => {
			console.error('Benchmark timed out. Retry with --manual to inspect the page.');
			void stop(1);
		},
		120000 + (runs + warmup) * (idle + 60000)
	).unref();
} catch (error) {
	console.error(error);
	await stop(1);
}
