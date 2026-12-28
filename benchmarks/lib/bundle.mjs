import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { brotliCompressSync, constants } from 'node:zlib';

export function measureBundle(target) {
	const client = join(target, 'build', 'client');
	const files = readdirSync(client, { recursive: true })
		.map(String)
		.filter((name) => !/\.(br|gz)$/.test(name) && statSync(join(client, name)).isFile());
	const brotli = (name) =>
		brotliCompressSync(readFileSync(join(client, name)), {
			params: { [constants.BROTLI_PARAM_QUALITY]: 5 }
		}).length;
	const sum = (names, size) => names.reduce((total, name) => total + size(name), 0) / 1024;
	const bytes = (name) => statSync(join(client, name)).size;
	const app = files.filter((name) => name.includes('immutable'));
	const js = app.filter((name) => name.endsWith('.js'));
	const css = app.filter((name) => name.endsWith('.css'));
	const worker = readFileSync(join(client, 'sw.js'), 'utf8');
	const precached = [...worker.matchAll(/url:["`]([^"`]+)["`]/g)]
		.map(([, url]) => url)
		.filter((url) => files.some((name) => name.replaceAll('\\', '/') === url));
	if (!js.length || !precached.length) throw Error('Unexpected build layout.');
	return {
		metrics: {
			bundleJsKB: sum(js, bytes),
			bundleJsBrotliKB: sum(js, brotli),
			bundleCssBrotliKB: sum(css, brotli),
			precacheFiles: precached.length,
			precacheKB: sum(precached, bytes)
		},
		largest: files
			.map((name) => ({ file: name.replaceAll('\\', '/'), KB: Math.round(bytes(name) / 1024) }))
			.sort((a, b) => b.KB - a.KB)
			.slice(0, 10)
	};
}
