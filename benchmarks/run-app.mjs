import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { openBrowser } from './lib/browser.mjs';
import { measureBundle } from './lib/bundle.mjs';
import {
	buildApp,
	freePorts,
	host,
	main,
	pickTests,
	recorder,
	saveReport,
	startChild,
	tempDirectory,
	wholeNumber
} from './lib/stack.mjs';

const available = [
	'bundle',
	'startup',
	'navigate',
	'search',
	'scroll',
	'playback',
	'queue',
	'playlist',
	'wrapped',
	'import',
	'delete'
];
const profiles = {
	desktop: { width: 1440, height: 900, mobile: false, scale: 1, cpu: 1 },
	mobile: { width: 390, height: 844, mobile: true, scale: 3, cpu: 4 }
};
const { values } = parseArgs({
	options: {
		tests: { type: 'string', default: 'all' },
		runs: { type: 'string', default: '5' },
		warmup: { type: 'string', default: '1' },
		tracks: { type: 'string', default: '1000' },
		profile: { type: 'string', default: 'desktop' },
		build: { type: 'string' },
		out: { type: 'string' }
	}
});
const tests = pickTests(values.tests, available);
const runs = wholeNumber('runs', values.runs, 1);
const warmup = wholeNumber('warmup', values.warmup, 0);
const tracks = wholeNumber('tracks', values.tracks, 500);
const profile = profiles[values.profile];
if (!profile) throw Error('--profile must be desktop or mobile.');
const report = values.out ?? `benchmarks/results-app-${values.profile}-${tracks}.json`;
const rounds = runs + warmup;
const playlist = Math.min(500, Math.floor(tracks / 2));
const importCount = 24;

function audioFile(run, i, cover) {
	const text = (id, value) => {
		const body = Buffer.concat([Buffer.from([3]), Buffer.from(value)]);
		return Buffer.concat([Buffer.from(id), size(body.length), Buffer.alloc(2), body]);
	};
	const size = (length) => {
		const buffer = Buffer.alloc(4);
		buffer.writeUInt32BE(length);
		return buffer;
	};
	const picture = Buffer.concat([
		Buffer.from('\u0000image/jpeg\u0000\u0003\u0000', 'latin1'),
		cover
	]);
	const tags = Buffer.concat([
		text('TIT2', `Import ${run} ${i}`),
		text('TPE1', `Import Artist ${run}`),
		text('TALB', `Import Album ${run} ${Math.floor(i / 12)}`),
		text('TRCK', String((i % 12) + 1)),
		Buffer.from('APIC'),
		size(picture.length),
		Buffer.alloc(2),
		picture
	]);
	const length = tags.length;
	const header = Buffer.from([
		0x49,
		0x44,
		0x33,
		3,
		0,
		0,
		(length >> 21) & 127,
		(length >> 14) & 127,
		(length >> 7) & 127,
		length & 127
	]);
	const frame = 417;
	const audio = Buffer.alloc(frame * 6890);
	for (let at = 0; at < audio.length; at += frame) audio.set([0xff, 0xfb, 0x90, 0x00], at);
	return Buffer.concat([header, tags, audio]);
}

await main(
	async () => {
		const directory = tempDirectory();
		const target = await buildApp(values.build ? resolve(values.build) : join(directory, 'app'));
		const { add, samples } = recorder();
		const details = {};
		if (tests.includes('bundle')) {
			const { metrics, largest } = measureBundle(target);
			add(metrics);
			details.largestFiles = largest;
		}
		if (tests.some((name) => name !== 'bundle'))
			await measureInBrowser(directory, target, add, details);
		saveReport(
			report,
			{
				suite: 'app',
				tests,
				profile: values.profile,
				...profile,
				tracks,
				playlist,
				runs,
				warmup,
				...details
			},
			samples
		);
	},
	180000 + rounds * tests.length * 45000
);

async function measureInBrowser(directory, target, add, details) {
	const [apiPort, port] = await freePorts(2);
	const api = `http://${host}:${apiPort}`;
	const origin = `http://${host}:${port}`;
	await startChild('api-child.mjs', {
		directory,
		port: apiPort,
		host,
		origin,
		friends: 20,
		others: 0,
		photoKB: 1024
	});
	await startChild(
		'web-child.mjs',
		{ cwd: target, port, host },
		{
			ORIGIN: origin,
			PUBLIC_API_URL: api,
			PUBLIC_PEER_SERVER: api + '/peerjs',
			NODE_ENV: 'production'
		}
	);
	const { send, on, run, call, freshPage, product } = await openBrowser(directory);
	details.browser = product;
	const lib = (name) => readFileSync(new URL('./lib/' + name, import.meta.url), 'utf8');

	async function preparePage() {
		await Promise.all(
			['Page', 'Runtime', 'Network', 'DOM', 'Performance'].map((name) => send(name + '.enable'))
		);
		await send('Emulation.setDeviceMetricsOverride', {
			width: profile.width,
			height: profile.height,
			deviceScaleFactor: profile.scale,
			mobile: profile.mobile
		});
		await send('Emulation.setFocusEmulationEnabled', { enabled: true });
		if (profile.mobile) await send('Emulation.setTouchEmulationEnabled', { enabled: true });
		await send('Network.setBlockedURLs', {
			urls: ['*fonts.googleapis.com*', '*fonts.gstatic.com*']
		});
		await send('Page.addScriptToEvaluateOnNewDocument', { source: lib('page.js') });
	}
	await preparePage();

	async function visit(path) {
		let stopListening;
		const loaded = new Promise((done) => (stopListening = on('Page.loadEventFired', done)));
		const { errorText } = await send('Page.navigate', { url: origin + path });
		if (errorText) throw Error(`Could not open ${path}: ${errorText}`);
		await loaded;
		stopListening();
	}
	await visit('/site.webmanifest');
	const seeded = await run(
		`(${lib('seed.js').trim().replace(/;$/, '')})(${JSON.stringify({
			tracks,
			playlist,
			playable: rounds * 2 + 4,
			disposable: rounds,
			credentials: { username: 'guest', password: 'guest' },
			api
		})})`
	);
	details.coverKB = Math.round(seeded.coverKB);
	await send('Emulation.setCPUThrottlingRate', { rate: profile.cpu });

	const until = (check) => run(`__bench.until(${check})`);
	async function open(path, count) {
		await visit(path);
		await until(`() => __bench.rows() >= ${count}`);
		await delay(500);
	}
	async function press(selector, text, button = 'left') {
		const point = await call(
			(selector, text) => {
				const element = __bench.find(selector, text);
				if (!element) throw Error('Nothing to click: ' + selector + ' ' + text);
				element.scrollIntoView({ block: 'nearest' });
				const { left, top, width, height } = element.getBoundingClientRect();
				return { x: left + width / 2, y: top + height / 2 };
			},
			selector,
			text ?? ''
		);
		const params = { ...point, button, clickCount: 1 };
		await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...params });
		await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...params });
	}
	async function timed(event, check, action) {
		await run(`__bench.arm('${event}', ${check})`);
		await action();
		return run('__bench.state.armed');
	}
	async function link(path) {
		const selector = `nav a[href="${path}"]`;
		if (!(await call((selector) => !!__bench.find(selector), selector))) {
			await press('nav button', 'More');
			await call((selector) => __bench.until(() => __bench.find(selector)), selector);
			await delay(300);
		}
		return selector;
	}
	const card = (place) =>
		`ul.grid > li:is([aria-posinset="${place}"], :not([aria-posinset]):nth-child(${place})) .name`;
	const reveal = (selector, text = '') =>
		call((selector, text) => __bench.reveal(selector, text), selector, text);
	async function repeat(work) {
		for (let i = -warmup; i < runs; i++) {
			const row = await work(i + warmup);
			if (i >= 0) add(row);
		}
	}
	const metrics = async () =>
		Object.fromEntries(
			(await send('Performance.getMetrics')).metrics.map(({ name, value }) => [name, value])
		);

	async function load(cold) {
		if (cold) {
			await freshPage();
			await preparePage();
			await send('Emulation.setCPUThrottlingRate', { rate: profile.cpu });
			await send('Network.clearBrowserCache');
		} else {
			await visit('/site.webmanifest');
		}
		const types = new Map();
		let requests = 0;
		let bytes = 0;
		let assets = 0;
		let profileBytes = 0;
		const stopRequests = on('Network.requestWillBeSent', ({ requestId, request }) => {
			types.set(requestId, request);
			if (request.url.startsWith('http')) requests++;
		});
		const stopBytes = on('Network.loadingFinished', ({ requestId, encodedDataLength }) => {
			const request = types.get(requestId);
			if (!request?.url.startsWith('http')) return;
			bytes += encodedDataLength;
			if (request.url.includes('/immutable/') && encodedDataLength > 1024) assets++;
			if (
				request.method === 'GET' &&
				(request.url === api + '/get/me' || request.url.startsWith(api + '/get/me?'))
			)
				profileBytes += encodedDataLength;
		});
		await visit('/tracks');
		const listed = await until(`() => __bench.rows() >= ${tracks}`);
		const artwork = await until('() => __bench.artworkReady()');
		await delay(700);
		stopRequests();
		stopBytes();
		if (cold && !assets) throw Error('The cold load used cached files.');
		const page = await run(`({
			paint: performance.getEntriesByName('first-contentful-paint')[0]?.startTime,
			blocking: __bench.state.blocking
		})`);
		return { ...page, listed, artwork, requests, bytes, profileBytes };
	}

	const suite = {
		startup: () =>
			repeat(async () => {
				const cold = await load(true);
				const warm = await load(false);
				await send('HeapProfiler.collectGarbage');
				const { JSHeapUsedSize, Nodes } = await metrics();
				return {
					coldPaintMs: cold.paint,
					coldLibraryMs: cold.listed,
					coldArtworkMs: cold.artwork,
					coldBlockingMs: cold.blocking,
					coldRequests: cold.requests,
					coldTransferKB: cold.bytes / 1024,
					profileTransferKB: cold.profileBytes / 1024,
					warmPaintMs: warm.paint,
					warmLibraryMs: warm.listed,
					warmBlockingMs: warm.blocking,
					warmTransferKB: warm.bytes / 1024,
					libraryHeapMB: JSHeapUsedSize / 1048576,
					libraryNodes: Nodes
				};
			}),

		navigate: () =>
			repeat(async () => {
				await visit('/');
				await until(`() => __bench.find('nav a[href="/tracks"]')`);
				await delay(700);
				const row = {};
				for (const [name, path, count] of [
					['openTracks', '/tracks', tracks],
					['openAlbums', '/albums', tracks / 10],
					['openArtists', '/artists', tracks / 20],
					['reopenTracks', '/tracks', tracks]
				]) {
					const selector = await link(path);
					const { ms } = await timed(
						'click',
						`() => location.pathname === '${path}' && __bench.rows() === ${Math.ceil(count)}`,
						() => press(selector)
					);
					row[name + 'Ms'] = ms;
					await delay(500);
				}
				return row;
			}),

		search: () =>
			repeat(async () => {
				await open('/tracks', tracks);
				await run(`__bench.find('input[type=search]').focus()`);
				const type = await timed('input', `() => __bench.rows() < ${tracks}`, () =>
					send('Input.insertText', { text: '7' })
				);
				await delay(500);
				const clear = await timed('keydown', `() => __bench.rows() === ${tracks}`, () =>
					send('Input.dispatchKeyEvent', {
						type: 'keyDown',
						key: 'Escape',
						code: 'Escape',
						windowsVirtualKeyCode: 27
					})
				);
				await delay(500);
				await call(() => {
					__bench.state.first = document.querySelector('ul.grid .name').textContent;
				});
				const sort = await timed(
					'click',
					`() => __bench.rows() === ${tracks} && document.querySelector('ul.grid .name').textContent !== __bench.state.first`,
					() => press('button[aria-label^="Sorted"]')
				);
				return { searchTypeMs: type.ms, searchClearMs: clear.ms, sortMs: sort.ms };
			}),

		scroll: () =>
			repeat(async () => {
				await open('/tracks', tracks);
				await until('() => __bench.artworkReady()');
				return run(`(async () => {
					const list = __bench.scroller();
					const frames = [];
					let last = await new Promise(requestAnimationFrame);
					for (let i = 0; i < 90; i++) {
						list.scrollTop += 40;
						const now = await new Promise(requestAnimationFrame);
						frames.push(now - last);
						last = now;
					}
					frames.sort((a, b) => a - b);
					const waits = [];
					for (let i = 0; i < 4; i++) {
						await new Promise((resolve) => setTimeout(resolve, 200));
						const started = performance.now();
						const from = list.scrollTop;
						list.scrollTop += list.clientHeight * 3;
						if (list.scrollTop === from) throw Error('The library did not scroll.');
						waits.push((await __bench.until(() => __bench.artworkReady())) - started);
					}
					return {
						scrollFrameP95Ms: frames[Math.ceil(frames.length * 0.95) - 1],
						scrollSlowFramesPct: (frames.filter((ms) => ms > 25).length * 100) / frames.length,
						scrollArtworkMs: waits.reduce((a, b) => a + b, 0) / waits.length
					};
				})()`);
			}),

		playback: () =>
			repeat(async (round) => {
				await open('/tracks', tracks);
				const song = card(round * 2 + 1);
				await reveal(song);
				const start = await timed('click', '(started) => __bench.state.playing > started', () =>
					press(song)
				);
				await delay(1200);
				const next = await timed('click', '(started) => __bench.state.playing > started', () =>
					press('[aria-label="Next"]')
				);
				await delay(1200);
				const share = async (ms) => {
					const before = await metrics();
					await delay(ms);
					const after = await metrics();
					const elapsed = after.Timestamp - before.Timestamp;
					return (name) => ((after[name] - before[name]) * 100) / elapsed;
				};
				const playing = await share(2000);
				await press('[aria-label="Pause"]');
				await delay(700);
				const paused = await share(1000);
				const control = await run(`(async () => {
					const root = await navigator.storage.getDirectory();
					const folder = await root.getDirectoryHandle('tracks');
					const songs = JSON.parse(await (await (await folder.getFileHandle('tracks.json')).getFile()).text());
					const audio = new Audio();
					const started = performance.now();
					const file = await (await folder.getFileHandle(songs[${round * 2 + 2}].id + '.mp3')).getFile();
					audio.src = URL.createObjectURL(file.slice(0, file.size, 'audio/mpeg'));
					const playing = new Promise((resolve) => audio.addEventListener('playing', resolve));
					await audio.play();
					await playing;
					const elapsed = performance.now() - started;
					audio.pause();
					return elapsed;
				})()`);
				return {
					playMs: start.ms,
					playBlockingMs: start.blocking,
					nextMs: next.ms,
					bareAudioMs: control,
					playingBusyPct: playing('TaskDuration'),
					playingScriptPct: playing('ScriptDuration'),
					pausedBusyPct: paused('TaskDuration')
				};
			}),

		queue: () =>
			repeat(async () => {
				await open('/tracks', tracks);
				await timed('click', '(started) => __bench.state.playing > started', () => press(card(1)));
				await delay(1000);
				if (profile.mobile) {
					await press('[aria-label="Open player"]');
					await delay(900);
				}
				const rows = `__bench.rows('section[aria-label="Queue"] ul.list')`;
				const open$ = await timed('click', `() => ${rows} === ${tracks - 1}`, () =>
					press('[aria-label="Queue"]:not(section)')
				);
				await delay(800);
				const change = await timed('click', `() => ${rows} === ${tracks - 2}`, () =>
					press('section[aria-label="Queue"] ul.list > li:first-child .item')
				);
				return {
					openQueueMs: open$.ms,
					queueBlockingMs: open$.blocking,
					advanceQueueMs: change.ms
				};
			}),

		playlist: () =>
			repeat(async () => {
				await open('/playlists', 1);
				const shown = await timed(
					'click',
					`() => __bench.rows('section[aria-label="Tracks"] ul.scroll') === ${playlist}`,
					() => press('ul.grid .name', 'Benchmark playlist')
				);
				await delay(500);
				const picker = await timed(
					'click',
					`() => __bench.rows('ul.picking') === ${tracks - playlist}`,
					() => press('button.add')
				);
				return { openPlaylistMs: shown.ms, openPickerMs: picker.ms };
			}),

		wrapped: () =>
			repeat(async () => {
				await visit('/');
				await until(`() => __bench.find('.wrapped-banner')`);
				await delay(500);
				const { ms, blocking } = await timed(
					'click',
					`() => document.querySelector('.wrapped-page .layer:not(.center)') && !document.querySelector('.wrapped-page .loading')`,
					() => press('.wrapped-banner')
				);
				return { openWrappedMs: ms, wrappedBlockingMs: blocking };
			}),

		import: async () => {
			const folder = join(directory, 'import');
			mkdirSync(folder);
			const cover = Buffer.from(seeded.cover, 'base64');
			await repeat(async (round) => {
				const files = Array.from({ length: importCount }, (_, i) => {
					const path = join(folder, `${round}-${i}.mp3`);
					writeFileSync(path, audioFile(round, i, cover));
					return path;
				});
				const before = tracks + round * importCount;
				await open('/tracks', before);
				const { result } = await send('Runtime.evaluate', {
					expression: `document.querySelector('#library-files')`
				});
				const { ms, blocking } = await timed(
					'change',
					`() => __bench.rows() === ${before + importCount}`,
					() => send('DOM.setFileInputFiles', { files, objectId: result.objectId })
				);
				return { importTrackMs: ms / importCount, importBlockingMs: blocking };
			});
		},

		delete: () =>
			repeat(async (round) => {
				const name = 'Album ' + String(Math.ceil(tracks / 10) - 1 - round).padStart(5, '0');
				await visit('/albums');
				await until(`() => __bench.rows() > 0`);
				await delay(500);
				await reveal('ul.grid .name', name);
				const before = await run('__bench.rows()');
				await press('ul.grid .name', name, 'right');
				await until(`() => __bench.find('button', 'Delete')`);
				await delay(300);
				await press('button', 'Delete');
				await until(`() => __bench.find('dialog[open] button', 'Delete')`);
				await delay(400);
				await call((target) => {
					__bench.state.deleteName = target;
				}, name);
				const { ms } = await timed(
					'click',
					`() => __bench.rows() === ${before - 1} && !__bench.find('ul.grid .name', __bench.state.deleteName)`,
					() => press('dialog[open] button', 'Delete')
				);
				return { deleteAlbumMs: ms };
			})
	};
	for (const name of tests) {
		if (!suite[name]) continue;
		const started = Date.now();
		try {
			await suite[name]();
		} catch (error) {
			throw Error(`The ${name} test failed.`, { cause: error });
		}
		console.log(`${name} finished in ${((Date.now() - started) / 1000).toFixed(1)}s`);
	}
}
