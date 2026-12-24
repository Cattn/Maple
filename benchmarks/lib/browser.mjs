import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { onCleanup } from './stack.mjs';

function findBrowser() {
	const roots = [
		process.env.ProgramFiles,
		process.env['ProgramFiles(x86)'],
		process.env.LOCALAPPDATA
	];
	const candidates = [
		...roots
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
	const found = process.env.MAPLE_BENCH_BROWSER || candidates.find((path) => existsSync(path));
	if (!found) throw Error('Set MAPLE_BENCH_BROWSER to a Chromium executable.');
	return found;
}

export async function openBrowser(directory) {
	const profile = join(directory, 'profile');
	const browser = spawn(
		findBrowser(),
		[
			'--headless=new',
			'--no-first-run',
			'--no-default-browser-check',
			'--disable-background-networking',
			'--disable-backgrounding-occluded-windows',
			'--disable-renderer-backgrounding',
			'--autoplay-policy=no-user-gesture-required',
			'--mute-audio',
			'--remote-debugging-port=0',
			'--user-data-dir=' + profile,
			'about:blank'
		],
		{ stdio: 'ignore', windowsHide: true }
	);
	const exited = once(browser, 'exit');
	const portFile = join(profile, 'DevToolsActivePort');
	let address;
	for (let i = 0; i < 200 && !address; i++) {
		if (browser.exitCode !== null) throw Error('The browser exited early.');
		await delay(50);
		if (!existsSync(portFile)) continue;
		const [port, path] = readFileSync(portFile, 'utf8').trim().split('\n');
		if (path) address = `ws://127.0.0.1:${port}${path.trim()}`;
	}
	if (!address) throw Error('The browser did not start.');

	const socket = new WebSocket(address);
	await new Promise((resolve, reject) => {
		socket.onopen = resolve;
		socket.onerror = () => reject(Error('Could not control the browser.'));
	});
	let id = 0;
	const pending = new Map();
	const listeners = new Map();
	socket.onclose = () => {
		for (const { reject } of pending.values()) reject(Error('The browser closed.'));
		pending.clear();
	};
	socket.onmessage = ({ data }) => {
		const message = JSON.parse(data);
		if (!message.id) {
			listeners.get(message.method)?.forEach((listener) => listener(message.params));
			return;
		}
		const call = pending.get(message.id);
		pending.delete(message.id);
		if (message.error) call?.reject(Error(`${call.method}: ${message.error.message}`));
		else call?.resolve(message.result);
	};
	const command = (method, params = {}, sessionId) =>
		new Promise((resolve, reject) => {
			pending.set(++id, { resolve, reject, method });
			socket.send(JSON.stringify({ id, method, params, sessionId }));
		});
	onCleanup(async () => {
		command('Browser.close').catch(() => {});
		await Promise.race([exited, delay(5000).then(() => browser.kill())]);
		await exited;
	});

	const { targetInfos } = await command('Target.getTargets');
	let targetId = targetInfos.find(({ type }) => type === 'page').targetId;
	let sessionId;
	const attach = async () =>
		({ sessionId } = await command('Target.attachToTarget', { targetId, flatten: true }));
	await attach();
	async function freshPage() {
		const previous = targetId;
		({ targetId } = await command('Target.createTarget', { url: 'about:blank' }));
		await attach();
		await command('Target.closeTarget', { targetId: previous });
	}
	const send = (method, params) => command(method, params, sessionId);
	const on = (method, listener) => {
		if (!listeners.has(method)) listeners.set(method, new Set());
		listeners.get(method).add(listener);
		return () => listeners.get(method).delete(listener);
	};

	async function run(expression) {
		const { result, exceptionDetails } = await send('Runtime.evaluate', {
			expression,
			awaitPromise: true,
			returnByValue: true
		});
		if (exceptionDetails)
			throw Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
		return result.value;
	}

	async function call(fn, ...args) {
		const { result: root } = await send('Runtime.evaluate', { expression: 'globalThis' });
		try {
			const { result, exceptionDetails } = await send('Runtime.callFunctionOn', {
				objectId: root.objectId,
				functionDeclaration: fn.toString(),
				arguments: args.map((value) => ({ value })),
				awaitPromise: true,
				returnByValue: true
			});
			if (exceptionDetails)
				throw Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
			return result.value;
		} finally {
			if (root?.objectId) send('Runtime.releaseObject', { objectId: root.objectId }).catch(() => {});
		}
	}

	const { product } = await command('Browser.getVersion');
	return { send, on, run, call, freshPage, product };
}
