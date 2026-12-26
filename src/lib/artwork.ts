import { writable } from 'svelte/store';
import { IMAGE_CHANGED_EVENT, OPFS } from '#lib/opfs.ts';
import { QuantizerCelebi, Score } from '@ktibow/material-color-utilities-nightly';

type Fingerprint = { size: number; hash: string };

let placeholder: Promise<Fingerprint | null> | null = null;
const verdicts = new Map<string, Promise<boolean>>();
const known = new Map<string, boolean>();
const generations = new Map<string, number>();

export const artworkVersion = writable(0);

if (typeof window !== 'undefined') {
	window.addEventListener(IMAGE_CHANGED_EVENT, (event) => {
		const path = (event as CustomEvent<string>).detail;
		if (typeof path === 'string' && verdicts.has(path)) forgetArtwork(path);
	});
}

async function digest(buffer: ArrayBuffer) {
	const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer));
	return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function placeholderFingerprint() {
	placeholder ??= fetch('/placeholder.png')
		.then((response) => (response.ok ? response.arrayBuffer() : null))
		.then(async (buffer) =>
			buffer ? { size: buffer.byteLength, hash: await digest(buffer) } : null
		)
		.catch(() => {
			placeholder = null;
			return null;
		});
	return placeholder;
}

async function readStoredFile(path: string) {
	const parts = path.split('/').filter(Boolean);
	let directory = await navigator.storage.getDirectory();
	for (const part of parts.slice(0, -1)) directory = await directory.getDirectoryHandle(part);
	return (await directory.getFileHandle(parts[parts.length - 1])).getFile();
}

async function checkPlaceholder(path: string, generation: number) {
	if (isGeneratedArtwork(path)) return true;
	try {
		const stored = await readStoredFile(path);
		if (stored.size === 0) return true;
		const fingerprint = await placeholderFingerprint();
		if (fingerprint && stored.size === fingerprint.size) {
			if ((await digest(await stored.arrayBuffer())) === fingerprint.hash) return true;
		}
		if ((generations.get(path) ?? 0) === generation) {
			OPFS.cacheImageBlob(path, stored);
		}
		return false;
	} catch {
		return true;
	}
}

const GENERATED_PREFIX = 'generated:';

export function generatedArtwork(seed: string) {
	return `${GENERATED_PREFIX}${seed.trim()}`;
}

export function isGeneratedArtwork(value: unknown): value is string {
	return typeof value === 'string' && value.startsWith(GENERATED_PREFIX);
}

export function generatedArtworkSeed(value: string) {
	return value.slice(GENERATED_PREFIX.length);
}

export function isDirectArtwork(path: string) {
	return path.startsWith('blob:') || path.startsWith('data:') || /^https?:/.test(path);
}

export function isPlaceholderArtwork(path: string) {
	if (isGeneratedArtwork(path)) return Promise.resolve(true);
	if (isDirectArtwork(path)) return Promise.resolve(false);
	let verdict = verdicts.get(path);
	if (!verdict) {
		const generation = generations.get(path) ?? 0;
		verdict = checkPlaceholder(path, generation).then((missing) => {
			if ((generations.get(path) ?? 0) === generation) {
				known.set(path, missing);
			}
			return missing;
		});
		verdicts.set(path, verdict);
	}
	return verdict;
}

export function cachedFirstArtwork(paths: string[]): string | null | undefined {
	for (const path of paths) {
		if (isDirectArtwork(path)) return path;
		const missing = known.get(path);
		if (missing === undefined) return undefined;
		if (missing) continue;
		return OPFS.cachedImageUrl(path) ?? undefined;
	}
	return null;
}

export async function resolveFirstArtwork(paths: string[]): Promise<string | null> {
	for (const path of paths) {
		if (isDirectArtwork(path)) return path;
		if (await isPlaceholderArtwork(path)) continue;
		const cached = OPFS.cachedImageUrl(path);
		if (cached) return cached;
		try {
			return await OPFS.getImageUrl(path);
		} catch {
			known.set(path, true);
		}
	}
	return null;
}

export async function findMissingArtwork(paths: string[]) {
	const missing = new Set<string>();
	await Promise.all(
		paths.map(async (path) => {
			if (await isPlaceholderArtwork(path)) missing.add(path);
		})
	);
	return missing;
}

export function forgetArtwork(path: string) {
	generations.set(path, (generations.get(path) ?? 0) + 1);
	verdicts.delete(path);
	known.delete(path);
	artworkVersion.update((version) => version + 1);
}

const sourceColors = new Map<string, Promise<number | null>>();

function loadImage(url: string) {
	return new Promise<HTMLImageElement>((resolve, reject) => {
		const image = new Image();
		if (/^https?:/.test(url)) image.crossOrigin = 'anonymous';
		image.decoding = 'async';
		image.onload = () => resolve(image);
		image.onerror = () => reject(new Error('Artwork failed to load'));
		image.src = url;
	});
}

async function extractSourceColor(url: string) {
	const image = await loadImage(url);
	const size = 96;
	const canvas = document.createElement('canvas');
	canvas.width = size;
	canvas.height = size;
	const context = canvas.getContext('2d', { willReadFrequently: true });
	if (!context) return null;
	context.drawImage(image, 0, 0, size, size);
	const bytes = context.getImageData(0, 0, size, size).data;
	const pixels: number[] = [];
	for (let i = 0; i < bytes.length; i += 4) {
		if (bytes[i + 3] < 255) continue;
		pixels.push(((255 << 24) | (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2]) >>> 0);
	}
	if (!pixels.length) return null;
	const [color] = Score.score(QuantizerCelebi.quantize(pixels, 128));
	return color ?? null;
}

export function artworkSourceColor(url: string): Promise<number | null> {
	let color = sourceColors.get(url);
	if (!color) {
		color = extractSourceColor(url).catch(() => null);
		sourceColors.set(url, color);
	}
	return color;
}
