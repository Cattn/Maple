import { browser } from '$app/env';
import { derived, get, readable, writable } from 'svelte/store';
import { toast } from '#lib/toast.ts';
import type {
	ArtworkRef,
	ConnectCollection,
	ConnectCommand,
	ConnectDeviceState,
	ConnectQuery,
	ConnectQueryResult,
	ConnectReply,
	ConnectSender,
	ConnectState,
	ConnectTrack,
	ContinueResult,
	ContinueSnapshot
} from '#shared/types/connect.ts';
import type { OwnDevice } from '#shared/types/peer.ts';
import type { MapleSocket, Song } from './types';
import { accountDevices, expectOfferFrom, selfId, sendSongsTo } from './devices';
import {
	activeSong,
	audioPlayer,
	curTime,
	connectEnabled,
	loopMode,
	queueState,
	shuffleEnabled
} from './store';
import {
	connectTarget,
	forgetTarget,
	knownTarget,
	readTarget,
	remoteSnapshot,
	saveTarget,
	setRemoteSender,
	type Timed
} from './remotePlayer';
import { localPlayer, replaceQueue } from './player';
import { enqueue } from './queue';
import { IMAGE_CHANGED_EVENT, OPFS, TRACKS_CHANGED_EVENT } from './opfs';
import { isGeneratedArtwork, resolveFirstArtwork } from './artwork';
import { artistText, formatArtists } from './artists';
import { collectionSongs } from './collections';

export { connectTarget };

const COMMAND_TIMEOUT_MS = 7_000;
const QUERY_TIMEOUT_MS = 12_000;
const SYNC_TIMEOUT_MS = 10_000;
const RECONNECT_WAIT_MS = 3_000;
const FIRST_LIST_MS = 5_000;
const TARGET_GRACE_MS = 2_500;
const CONFIRM_STATE_MS = 1_000;
const SUSPENDED_MS = 1_000;
const HEARTBEAT_MS = 10_000;
const COALESCE_MS = 150;
const QUEUE_LENGTH = 30;
const ANNOUNCE_EVERY_MS = 10 * 60_000;
const NOW_ART_PX = 256;
const LIST_ART_PX = 128;
const USAGE_KEY = 'maple-device-usage';
const USAGE_STEP_MS = 60_000;
const MAX_USAGE = 100;

let socket: MapleSocket | undefined;

const states = writable<Record<string, Timed>>({});

export const targetDevice = derived(
	[connectTarget, accountDevices, knownTarget],
	([id, all, known]) =>
		id ? (all.find((device) => device.id === id) ?? (known?.id === id ? known : null)) : null
);

export const controllableDevices = derived(
	[accountDevices, selfId, targetDevice],
	([all, self, target]) => {
		const list = all.filter((device) => device.capabilities?.control && device.id !== self);
		if (target?.capabilities?.control && !all.some(({ id }) => id === target.id)) list.push(target);
		return list;
	}
);

export const connectDevices = derived([controllableDevices, states], ([devices, all]) =>
	devices.map((device) => ({ device, state: all[device.id]?.state ?? null }))
);

export const remote = derived([targetDevice, states], ([device, all]) =>
	device ? { device, timed: all[device.id] ?? null } : null
);

function readUsage(): Record<string, number> {
	if (!browser) return {};
	try {
		const stored: unknown = JSON.parse(localStorage.getItem(USAGE_KEY) ?? '{}');
		return stored && typeof stored === 'object' ? (stored as Record<string, number>) : {};
	} catch {
		return {};
	}
}

let usage = readUsage();

export function deviceUsage() {
	return usage;
}

function markUsed(deviceId: string, at = Date.now(), step = 0) {
	if (at - (usage[deviceId] ?? 0) < step) return;
	const latest = Object.entries({ ...readUsage(), [deviceId]: at })
		.sort(([, a], [, b]) => b - a)
		.slice(0, MAX_USAGE);
	usage = Object.fromEntries(latest);
	try {
		localStorage.setItem(USAGE_KEY, JSON.stringify(usage));
	} catch {
		return;
	}
}

export function timedState(deviceId: string) {
	return get(states)[deviceId] ?? null;
}

export function positionOf(timed: Timed | null | undefined, now = Date.now()) {
	if (!timed) return 0;
	const { state, at } = timed;
	const elapsed = state.playing ? (now - at) / 1000 : 0;
	return Math.min(state.position + elapsed, state.duration || Infinity);
}

export const remotePosition = readable(0, (set) => {
	let frame: ReturnType<typeof setInterval> | undefined;
	const unsubscribe = remote.subscribe((value) => {
		clearInterval(frame);
		set(positionOf(value?.timed));
		if (value?.timed?.state.playing) {
			frame = setInterval(() => set(positionOf(get(remote)?.timed)), 250);
		}
	});
	return () => {
		clearInterval(frame);
		unsubscribe();
	};
});

if (browser) {
	remote.subscribe((value) => {
		const timed = value?.timed;
		remoteSnapshot.set(timed ? { ...timed.state, position: positionOf(timed) } : null);
	});
	remotePosition.subscribe((position) => {
		const snapshot = get(remoteSnapshot);
		if (snapshot) remoteSnapshot.set({ ...snapshot, position });
	});
}

function setState(deviceId: string, state: ConnectState | null, age = 0) {
	if (state?.playing) markUsed(deviceId, Date.now() - age, USAGE_STEP_MS);
	states.update((all) => {
		const next = { ...all };
		if (state) next[deviceId] = { state, at: Date.now() - age };
		else delete next[deviceId];
		return next;
	});
}

function patchState(deviceId: string, change: (timed: Timed) => Partial<ConnectState>) {
	states.update((all) => {
		const timed = all[deviceId];
		if (!timed) return all;
		const now = Date.now();
		const position = positionOf(timed, now);
		return { ...all, [deviceId]: { state: { ...timed.state, position, ...change(timed) }, at: now } };
	});
}

let listed = false;
let publishedOnConnect = false;
let keepStored = false;
let held = false;
let waitTimer: ReturnType<typeof setTimeout> | undefined;
let confirmTimer: ReturnType<typeof setTimeout> | undefined;

function liveTarget() {
	const id = get(connectTarget);
	return id ? get(accountDevices).find((device) => device.id === id) : undefined;
}

function stopWaiting() {
	clearTimeout(waitTimer);
	waitTimer = undefined;
}

function releaseState() {
	clearTimeout(confirmTimer);
	confirmTimer = undefined;
	held = false;
}

function confirmState() {
	clearTimeout(confirmTimer);
	confirmTimer = setTimeout(() => {
		if (!held || !listed || waitTimer) return;
		held = false;
		void resync(SYNC_TIMEOUT_MS, false);
	}, CONFIRM_STATE_MS);
}

function holdState() {
	held = true;
	confirmState();
}

function loseTarget() {
	const name = get(targetDevice)?.name ?? 'The other device';
	stopWaiting();
	connectTarget.set(null);
	toast(`${name} disconnected`, {
		description: 'Playback controls are back on this device.'
	});
}

function waitForTarget(ms: number) {
	stopWaiting();
	const due = Date.now() + ms;
	waitTimer = setTimeout(() => {
		if (Date.now() - due > SUSPENDED_MS) waitForTarget(ms);
		else loseTarget();
	}, ms);
}

function checkTarget() {
	if (!get(connectTarget) || !socket?.connected || !listed) return;
	const device = liveTarget();
	if (!device) {
		if (!waitTimer) waitForTarget(TARGET_GRACE_MS);
		return;
	}
	if (!device.capabilities?.control) return loseTarget();
	stopWaiting();
	knownTarget.set(device);
	if (held) confirmState();
}

export async function resync(timeout = SYNC_TIMEOUT_MS, keepTarget = true): Promise<boolean> {
	if (!socket?.connected) return false;
	const client = socket;
	let list: ConnectDeviceState[];
	try {
		list = await client.timeout(timeout).emitWithAck('connect:sync');
	} catch {
		return false;
	}
	if (socket !== client) return true;
	const next: Record<string, Timed> = {};
	for (const { deviceId, state, age } of list) {
		if (!state) continue;
		next[deviceId] = { state, at: Date.now() - age };
		if (state.playing) markUsed(deviceId, Date.now() - age, USAGE_STEP_MS);
	}
	const id = get(connectTarget);
	if (id && next[id]) releaseState();
	else if (id && keepTarget) {
		const last = timedState(id);
		if (last) {
			next[id] = last;
			holdState();
		}
	}
	states.set(next);
	return true;
}

export function setTarget(id: string | null) {
	if (id === get(connectTarget)) return;
	if (id) {
		markUsed(id);
		void resync();
	}
	connectTarget.set(id);
}

function storeTarget() {
	const device = get(targetDevice);
	if (device) saveTarget(device, timedState(device.id));
}

export function restoreTarget() {
	if (get(connectTarget) || isLocalPlaying()) return;
	const stored = readTarget();
	if (!stored) return;
	const { device, timed } = stored;
	if (timed) states.update((all) => ({ ...all, [device.id]: timed }));
	knownTarget.set(device);
	connectTarget.set(device.id);
}

export function resetConnect(keepTarget = false) {
	socket = undefined;
	listed = false;
	stopWaiting();
	releaseState();
	keepStored = keepTarget;
	connectTarget.set(null);
	keepStored = false;
	states.set({});
	if (keepTarget) return;
	forgetTarget(true);
	remoteLibraries.set({});
	remoteArtwork.set({});
	artQueue.clear();
	artRequested.clear();
	artFailed.clear();
}

if (browser) {
	let current: string | null = null;
	const unsubscribeTarget = connectTarget.subscribe((id) => {
		const previous = current;
		current = id;
		if (id === previous) return;
		stopWaiting();
		releaseState();
		if (!id) {
			knownTarget.set(null);
			if (!keepStored) forgetTarget();
			return;
		}
		const device = liveTarget();
		if (device) knownTarget.set(device);
		else if (get(knownTarget)?.id !== id) knownTarget.set(null);
		storeTarget();
		checkTarget();
	});
	const unsubscribeDevices = accountDevices.subscribe(checkTarget);
	const onHidden = () => {
		if (document.visibilityState === 'hidden') storeTarget();
	};
	document.addEventListener('visibilitychange', onHidden);
	window.addEventListener('pagehide', storeTarget);
	import.meta.hot?.dispose(() => {
		unsubscribeTarget();
		unsubscribeDevices();
		stopWaiting();
		releaseState();
		document.removeEventListener('visibilitychange', onHidden);
		window.removeEventListener('pagehide', storeTarget);
	});
}

async function onlineSocket() {
	const client = socket;
	if (client?.connected) return client;
	if (!client?.active) return undefined;
	return new Promise<MapleSocket | undefined>((resolve) => {
		const settle = () => {
			clearTimeout(timer);
			client.off('connect', settle);
			resolve(client.connected ? client : undefined);
		};
		const timer = setTimeout(settle, RECONNECT_WAIT_MS);
		client.on('connect', settle);
	});
}

function optimistic(deviceId: string, command: ConnectCommand) {
	switch (command.type) {
		case 'toggle':
			return patchState(deviceId, ({ state }) => ({ playing: !state.playing }));
		case 'play':
			return patchState(deviceId, () => ({ playing: true }));
		case 'pause':
			return patchState(deviceId, () => ({ playing: false }));
		case 'seek':
			return patchState(deviceId, () => ({ position: command.position }));
		case 'volume':
			return patchState(deviceId, () => ({ volume: command.volume }));
		case 'shuffle':
			return patchState(deviceId, () => ({ shuffle: command.enabled }));
		case 'loop':
			return patchState(deviceId, () => ({ loop: command.mode }));
	}
}

export function supports(device: OwnDevice, command: ConnectCommand['type']) {
	const { commands } = device.capabilities;
	return !commands || commands.includes(command);
}

export async function commandDevice(deviceId: string, command: ConnectCommand): Promise<ConnectReply | null> {
	const client = await onlineSocket();
	if (!client) {
		toast.error("You're offline", { description: 'Reconnect to control your other devices.' });
		return null;
	}
	try {
		const reply = await client
			.timeout(COMMAND_TIMEOUT_MS)
			.emitWithAck('connect:command', { targetDeviceId: deviceId, command });
		if (reply.ok) return reply;
		toast.error(reply.error);
	} catch {
		toast.error("The other device didn't answer");
	}
	void resync();
	return null;
}

async function deliver(deviceId: string, command: ConnectCommand) {
	return !!(await commandDevice(deviceId, command));
}

const pending = new Map<string, { command: ConnectCommand; timer: ReturnType<typeof setTimeout> }>();

export function sendCommand(command: ConnectCommand, deviceId = get(connectTarget)) {
	if (!deviceId) return Promise.resolve(false);
	const device = get(accountDevices).find(({ id }) => id === deviceId);
	if (device && !supports(device, command.type)) return Promise.resolve(false);
	optimistic(deviceId, command);
	if (command.type !== 'volume' && command.type !== 'seek') return deliver(deviceId, command);
	const key = `${deviceId}:${command.type}`;
	const queued = pending.get(key);
	if (queued) {
		queued.command = command;
		return Promise.resolve(true);
	}
	const entry = {
		command,
		timer: setTimeout(() => {
			pending.delete(key);
			void deliver(deviceId, entry.command);
		}, COALESCE_MS)
	};
	pending.set(key, entry);
	return Promise.resolve(true);
}

setRemoteSender((command) => void sendCommand(command));

export async function queryDevice(deviceId: string, query: ConnectQuery): Promise<ConnectQueryResult> {
	const client = await onlineSocket();
	if (!client) throw new Error("You're offline.");
	let reply;
	try {
		reply = await client
			.timeout(QUERY_TIMEOUT_MS)
			.emitWithAck('connect:query', { targetDeviceId: deviceId, query });
	} catch {
		throw new Error("The other device didn't answer.");
	}
	if (!reply.ok) throw new Error(reply.error);
	return reply.result;
}

type Library = Extract<ConnectQueryResult, { type: 'library' }> & {
	albums: ConnectCollection[];
	albumsTotal: number;
	loadingAlbums: boolean;
};

export type LibraryEntry = { data?: Library; error?: string; loading: boolean; loadedAt?: number };

const LIBRARY_FRESH_MS = 60_000;

const ALBUM_PAGE = 60;

export const remoteLibraries = writable<Record<string, LibraryEntry>>({});

function setLibrary(deviceId: string, change: (entry: LibraryEntry) => LibraryEntry) {
	remoteLibraries.update((all) => ({ ...all, [deviceId]: change(all[deviceId] ?? { loading: false }) }));
}

export async function loadLibrary(deviceId: string, force = false) {
	const entry = get(remoteLibraries)[deviceId];
	if (entry?.loading) return;
	if (!force && entry?.data && Date.now() - (entry.loadedAt ?? 0) < LIBRARY_FRESH_MS) return;
	setLibrary(deviceId, (entry) => ({ ...entry, loading: true, error: undefined }));
	try {
		const [library, albums] = await Promise.all([
			queryDevice(deviceId, { type: 'library' }),
			queryDevice(deviceId, { type: 'albums', offset: 0, limit: ALBUM_PAGE })
		]);
		if (library.type !== 'library' || albums.type !== 'albums') throw new Error('Unexpected reply.');
		setLibrary(deviceId, () => ({
			loading: false,
			loadedAt: Date.now(),
			data: { ...library, albums: albums.items, albumsTotal: albums.total, loadingAlbums: false }
		}));
	} catch (error) {
		setLibrary(deviceId, (entry) => ({
			...entry,
			loading: false,
			error: entry.data ? undefined : errorText(error, "Couldn't load that library.")
		}));
	}
}

export async function loadMoreAlbums(deviceId: string) {
	const data = get(remoteLibraries)[deviceId]?.data;
	if (!data || data.loadingAlbums || data.albums.length >= data.albumsTotal) return;
	const patch = (change: Partial<Library>) =>
		setLibrary(deviceId, (entry) => (entry.data ? { ...entry, data: { ...entry.data, ...change } } : entry));
	patch({ loadingAlbums: true });
	try {
		const page = await queryDevice(deviceId, { type: 'albums', offset: data.albums.length, limit: ALBUM_PAGE });
		if (page.type !== 'albums') throw new Error('Unexpected reply.');
		const current = get(remoteLibraries)[deviceId]?.data;
		const known = new Set(current?.albums.map((album) => album.id));
		patch({
			albums: [...(current?.albums ?? []), ...page.items.filter((album) => !known.has(album.id))],
			albumsTotal: page.total,
			loadingAlbums: false
		});
	} catch {
		patch({ loadingAlbums: false });
	}
}

const ART_BATCH = 24;
const ART_IN_FLIGHT = 4;
const ART_DELAY_MS = 16;
const ART_RETRY_MS = 4_000;
const ART_ATTEMPTS = 3;

export const remoteArtwork = writable<Record<string, string | null>>({});

const artQueue = new Map<string, ArtworkRef[]>();
const artRequested = new Set<string>();
const artFailed = new Map<string, { deviceId: string; ref: ArtworkRef; attempts: number }>();
let artTimer: ReturnType<typeof setTimeout> | undefined;
let artInFlight = 0;

export function artworkKey(deviceId: string, ref: ArtworkRef) {
	return `${deviceId}|${ref.kind}:${ref.id}`;
}

export function requestArtwork(deviceId: string, ref: ArtworkRef) {
	const key = artworkKey(deviceId, ref);
	if (artRequested.has(key)) return;
	artRequested.add(key);
	const queue = artQueue.get(deviceId) ?? [];
	queue.push(ref);
	artQueue.set(deviceId, queue);
	artTimer ??= setTimeout(flushArtwork, ART_DELAY_MS);
}

function retryArtwork(entries = [...artFailed.values()]) {
	for (const { deviceId, ref } of entries) {
		const key = artworkKey(deviceId, ref);
		if (artRequested.has(key) || get(remoteArtwork)[key] !== undefined) continue;
		requestArtwork(deviceId, ref);
	}
}

function failArtwork(deviceId: string, items: ArtworkRef[]) {
	const again = items.flatMap((ref) => {
		const key = artworkKey(deviceId, ref);
		if (!artRequested.delete(key)) return [];
		const entry = { deviceId, ref, attempts: (artFailed.get(key)?.attempts ?? 0) + 1 };
		artFailed.set(key, entry);
		return entry.attempts < ART_ATTEMPTS ? [entry] : [];
	});
	if (again.length) setTimeout(() => retryArtwork(again), ART_RETRY_MS);
}

function flushArtwork() {
	artTimer = undefined;
	while (artInFlight < ART_IN_FLIGHT) {
		const next = [...artQueue].find(([, queue]) => queue.length);
		if (!next) return;
		const [deviceId, queue] = next;
		const items = queue.splice(0, ART_BATCH);
		artInFlight++;
		queryDevice(deviceId, { type: 'artwork', items })
			.then((result) => {
				if (result.type !== 'artwork') return;
				const found: Record<string, string | null> = {};
				for (const ref of items) {
					const key = artworkKey(deviceId, ref);
					artFailed.delete(key);
					found[key] = result.artwork[`${ref.kind}:${ref.id}`] ?? null;
				}
				remoteArtwork.update((all) => ({ ...all, ...found }));
			})
			.catch(() => failArtwork(deviceId, items))
			.finally(() => {
				artInFlight--;
				flushArtwork();
			});
	}
}

const MAX_THUMBNAILS = 1_500;
const MISSING_THUMBNAIL_MS = 60_000;
const MAX_THUMBNAIL_LENGTH = 90_000;
const THUMBNAIL_QUALITIES = [0.82, 0.65, 0.5];
const THUMBNAIL_WORKERS = 6;

type Thumbnail = { data: Promise<string | undefined>; until: number };

const thumbnails = new Map<string, Thumbnail>();
const blobIds = new WeakMap<Blob, number>();
let lastBlobId = 0;

function thumbnailKey(image: string | Blob, size: number) {
	if (typeof image === 'string') return `${size}:${image}`;
	let id = blobIds.get(image);
	if (!id) blobIds.set(image, (id = ++lastBlobId));
	return `${size}:#${id}`;
}

if (browser) {
	const forget = (event: Event) => {
		const path = (event as CustomEvent<string>).detail;
		for (const size of [NOW_ART_PX, LIST_ART_PX]) thumbnails.delete(`${size}:${path}`);
	};
	window.addEventListener(IMAGE_CHANGED_EVENT, forget);
	import.meta.hot?.dispose(() => window.removeEventListener(IMAGE_CHANGED_EVENT, forget));
}

let activeWorkers = 0;
const waitingWorkers: (() => void)[] = [];

async function withWorker<T>(work: () => Promise<T>): Promise<T> {
	if (activeWorkers >= THUMBNAIL_WORKERS) {
		await new Promise<void>((resolve) => waitingWorkers.push(resolve));
	} else activeWorkers++;
	try {
		return await work();
	} finally {
		const next = waitingWorkers.shift();
		if (next) next();
		else activeWorkers--;
	}
}

async function loadImage(url: string) {
	const image = new Image();
	image.decoding = 'async';
	image.src = url;
	await image.decode();
	return image;
}

async function decodeBitmap(image: Blob | string) {
	if (typeof createImageBitmap !== 'function') return undefined;
	try {
		const blob = typeof image === 'string' ? await (await fetch(image)).blob() : image;
		return await createImageBitmap(blob);
	} catch {
		return undefined;
	}
}

function readDataUrl(blob: Blob) {
	return new Promise<string>((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => resolve(reader.result as string);
		reader.onerror = () => reject(reader.error);
		reader.readAsDataURL(blob);
	});
}

async function encodeSquare(source: CanvasImageSource, width: number, height: number, size: number) {
	const side = Math.min(width, height);
	const draw = (context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D) =>
		context.drawImage(source, (width - side) / 2, (height - side) / 2, side, side, 0, 0, size, size);
	const pick = async (encode: (quality: number) => string | Promise<string>) => {
		for (const quality of THUMBNAIL_QUALITIES) {
			const data = await encode(quality);
			if (data.length < MAX_THUMBNAIL_LENGTH) return data;
		}
		return undefined;
	};
	if (typeof OffscreenCanvas === 'function') {
		const canvas = new OffscreenCanvas(size, size);
		const context = canvas.getContext('2d');
		if (context) {
			draw(context);
			return pick(async (quality) =>
				readDataUrl(await canvas.convertToBlob({ type: 'image/jpeg', quality }))
			);
		}
	}
	const canvas = document.createElement('canvas');
	canvas.width = canvas.height = size;
	const context = canvas.getContext('2d');
	if (!context) return undefined;
	draw(context);
	return pick((quality) => canvas.toDataURL('image/jpeg', quality));
}

async function makeThumbnail(image: string | Blob, size: number) {
	let ownUrl: string | undefined;
	let bitmap: ImageBitmap | undefined;
	try {
		const source = typeof image === 'string' ? await resolveFirstArtwork([image]) : image;
		if (!source) return undefined;
		bitmap = await decodeBitmap(source);
		if (bitmap) return await encodeSquare(bitmap, bitmap.width, bitmap.height, size);
		const url = typeof source === 'string' ? source : (ownUrl = URL.createObjectURL(source));
		const element = await loadImage(url);
		return await encodeSquare(element, element.naturalWidth, element.naturalHeight, size);
	} catch {
		return undefined;
	} finally {
		bitmap?.close();
		if (ownUrl) URL.revokeObjectURL(ownUrl);
	}
}

function thumbnail(image: Song['image'], size: number): Promise<string | undefined> {
	if (!image || isGeneratedArtwork(image)) return Promise.resolve(undefined);
	if (typeof image !== 'string' && !(image instanceof Blob)) return Promise.resolve(undefined);
	const key = thumbnailKey(image, size);
	const cached = thumbnails.get(key);
	thumbnails.delete(key);
	if (cached && cached.until > Date.now()) {
		thumbnails.set(key, cached);
		return cached.data;
	}
	const entry: Thumbnail = { data: makeThumbnail(image, size), until: Infinity };
	thumbnails.set(key, entry);
	void entry.data.then((data) => {
		if (!data) entry.until = Date.now() + MISSING_THUMBNAIL_MS;
	});
	for (const oldest of thumbnails.keys()) {
		if (thumbnails.size <= MAX_THUMBNAILS) break;
		thumbnails.delete(oldest);
	}
	return entry.data;
}

export function trackOf(song: Song, artwork?: string): ConnectTrack {
	return {
		id: song.id,
		title: song.title ?? '',
		artist: formatArtists(song.artist),
		album: song.album ?? '',
		duration: Number.isFinite(song.duration) && song.duration > 0 ? song.duration : 0,
		...(artwork ? { artwork } : {})
	};
}

let nowArtwork: { id: string; data: string | undefined } | undefined;

function ownState(): ConnectState {
	const song = get(activeSong);
	const { audio, volume } = get(audioPlayer);
	const queue = get(queueState);
	const playing = !!audio?.src && !audio.paused && !audio.ended;
	const duration =
		audio && Number.isFinite(audio.duration) && audio.duration > 0
			? audio.duration
			: (song?.duration ?? 0);
	const art = nowArtwork?.id === song?.id ? nowArtwork?.data : undefined;
	return {
		track: song?.id ? trackOf(song, art) : null,
		playing,
		position: Math.min(audio?.src ? audio.currentTime : get(curTime), duration || Infinity),
		duration: Number.isFinite(duration) ? duration : 0,
		shuffle: get(shuffleEnabled),
		loop: get(loopMode),
		volume: volume ?? 100,
		source: {
			type: queue.source.type,
			...(queue.source.id ? { id: queue.source.id } : {}),
			...(queue.source.label ? { label: queue.source.label } : {}),
			...(queue.source.edited ? { edited: true } : {})
		},
		queue: queue.items
			.slice(queue.currentIndex + 1, queue.currentIndex + 1 + QUEUE_LENGTH)
			.map((item) => trackOf(item))
	};
}

let publishTimer: ReturnType<typeof setTimeout> | undefined;
let heartbeat: ReturnType<typeof setInterval> | undefined;

function canPublish() {
	return browser && !!socket?.connected && get(connectEnabled);
}

function publishNow() {
	clearTimeout(publishTimer);
	publishTimer = undefined;
	if (!canPublish()) return;
	socket!.emit('connect:state', ownState());
}

function schedulePublish(delay = 120) {
	if (!canPublish() || publishTimer) return;
	publishTimer = setTimeout(publishNow, delay);
}

function watchArtwork(song: Song) {
	if (!song?.id || nowArtwork?.id === song.id) return;
	const id = song.id;
	nowArtwork = { id, data: undefined };
	void thumbnail(song.image, NOW_ART_PX).then((data) => {
		if (nowArtwork?.id !== id) return;
		nowArtwork = { id, data };
		if (data) schedulePublish(0);
	});
}

let boundAudio: HTMLAudioElement | null = null;
const AUDIO_EVENTS = ['play', 'pause', 'seeked', 'volumechange', 'loadedmetadata', 'ended'];
const onAudioEvent = () => schedulePublish();

function bindAudio(audio: HTMLAudioElement | null) {
	if (audio === boundAudio) return;
	for (const event of AUDIO_EVENTS) boundAudio?.removeEventListener(event, onAudioEvent);
	boundAudio = audio;
	for (const event of AUDIO_EVENTS) audio?.addEventListener(event, onAudioEvent);
}

if (browser) {
	activeSong.subscribe((song) => {
		watchArtwork(song);
		schedulePublish();
	});
	audioPlayer.subscribe((value) => {
		bindAudio(value.audio instanceof HTMLAudioElement ? value.audio : null);
		schedulePublish();
	});
	shuffleEnabled.subscribe(() => schedulePublish());
	loopMode.subscribe(() => schedulePublish());
	queueState.subscribe(() => schedulePublish(400));
	connectEnabled.subscribe((enabled) => {
		clearInterval(heartbeat);
		heartbeat = undefined;
		if (!enabled) return;
		heartbeat = setInterval(() => {
			if (get(audioPlayer).audio?.paused === false) publishNow();
		}, HEARTBEAT_MS);
		publishNow();
	});
}

const announced = new Map<string, number>();

function announce(from: ConnectSender) {
	const last = announced.get(from.id) ?? 0;
	if (Date.now() - last < ANNOUNCE_EVERY_MS) return;
	announced.set(from.id, Date.now());
	toast(`${from.name} is controlling playback here`);
}

function needsActivation(command: ConnectCommand) {
	const starts = ['toggle', 'play', 'next', 'previous', 'playIndex', 'playCollection', 'continue'];
	const activation = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } })
		.userActivation;
	const plays =
		starts.includes(command.type) || (command.type === 'enqueue' && !get(queueState).items.length);
	return plays && activation?.hasBeenActive === false;
}

async function tracksById() {
	const all = await OPFS.get().tracks();
	return new Map(all.map((track) => [track.id, track]));
}

async function playCollection(command: Extract<ConnectCommand, { type: 'playCollection' }>) {
	if (command.kind === 'library') {
		const all = (await OPFS.get().tracks()).slice();
		if (!all.length) throw new Error('That library is empty.');
		const start = command.trackId ?? all[Math.floor(Math.random() * all.length)].id;
		if (!command.trackId) shuffleEnabled.set(true);
		return localPlayer.startPlayback(all, start, { type: 'tracks' });
	}
	const collection =
		command.kind === 'playlist'
			? await OPFS.get().playlist(command.id ?? '')
			: await OPFS.get().album(command.id ?? '');
	if (!collection) throw new Error(`That ${command.kind} no longer exists.`);
	const byId = await tracksById();
	const items = (collection.tracks ?? []).map((id) => byId.get(id)).filter((t): t is Song => !!t);
	if (!items.length) throw new Error(`That ${command.kind} is empty.`);
	return localPlayer.startPlayback(items, command.trackId ?? items[0], {
		type: command.kind,
		id: collection.id,
		label: collection.name
	});
}

async function execute(command: ConnectCommand) {
	const playing = get(audioPlayer).audio?.paused === false;
	switch (command.type) {
		case 'toggle':
			return localPlayer.togglePlay();
		case 'play':
			return playing ? undefined : localPlayer.togglePlay();
		case 'pause':
			return playing ? localPlayer.togglePlay() : undefined;
		case 'next':
			return localPlayer.next();
		case 'previous':
			return localPlayer.previous();
		case 'seek':
			return localPlayer.seekTo(command.position);
		case 'volume':
			return localPlayer.setVolumeLevel(Math.round(command.volume));
		case 'shuffle':
			return get(shuffleEnabled) === command.enabled ? undefined : localPlayer.toggleShuffle();
		case 'loop':
			for (let i = 0; i < 3 && get(loopMode) !== command.mode; i++) localPlayer.toggleLoop();
			return;
		case 'playIndex': {
			const queue = get(queueState);
			const index = queue.currentIndex + 1 + command.index;
			if (index >= queue.items.length) throw new Error('That track is no longer queued.');
			return localPlayer.playQueueIndex(index);
		}
		case 'playCollection':
			return playCollection(command);
		case 'continue':
			return continueFromSnapshot(command.snapshot, command.replace, command.exact);
		case 'enqueue': {
			const songs = (await matchTracks(command.tracks)).filter((song) => song !== undefined);
			if (!songs.length) throw new Error("That device doesn't have those songs.");
			await enqueue(songs, songs.length === 1 ? songs[0].title : undefined, command.next);
			return { matched: true, missing: command.tracks.length - songs.length };
		}
		case 'expectFrom':
			expectOfferFrom(command.deviceId);
			if (command.context) expectContext(command.context);
			return;
		case 'sendTracks': {
			const byId = await tracksById();
			const songs = command.trackIds.map((id) => byId.get(id)).filter((t): t is Song => !!t);
			if (!songs.length) throw new Error('Those songs are no longer in this library.');
			const sent = await sendSongsTo(command.targetDeviceId, songs, command.collection);
			if (!sent.ok) throw new Error(sent.error);
			return;
		}
	}
}

const MATCH_SECONDS = 3;

function normalized(text: string) {
	return text.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function sameLength(song: Song, track: ConnectTrack) {
	return !(song.duration > 0 && track.duration > 0) || Math.abs(song.duration - track.duration) <= MATCH_SECONDS;
}

async function matcher() {
	const all = await OPFS.get().tracks();
	const byId = new Map(all.map((song) => [song.id, song]));
	const byName = new Map<string, Song[]>();
	for (const song of all) {
		for (const artist of new Set([song.artist ?? '', artistText(song)].map(normalized))) {
			const key = `${normalized(song.title ?? '')}\0${artist}`;
			byName.set(key, [...(byName.get(key) ?? []), song]);
		}
	}
	return (track: ConnectTrack) => {
		const direct = byId.get(track.id);
		if (direct && sameLength(direct, track)) return direct;
		const key = `${normalized(track.title)}\0${normalized(track.artist)}`;
		return byName.get(key)?.find((song) => sameLength(song, track));
	};
}

async function resumeOwnQueue(current: Song, snapshot: ContinueSnapshot) {
	const queue = get(queueState);
	const index = queue.items.findIndex((item) => item.id === current.id);
	if (index < 0) return false;
	if (index !== queue.currentIndex || get(activeSong)?.id !== current.id) {
		await localPlayer.playQueueIndex(index);
	}
	const duration = current.duration > 0 ? current.duration : Infinity;
	localPlayer.seekTo(Math.min(snapshot.position, Math.max(0, duration - 1)));
	const audio = get(audioPlayer).audio;
	if (snapshot.playing && audio?.paused) localPlayer.togglePlay();
	if (!snapshot.playing && audio && !audio.paused) localPlayer.togglePlay();
	schedulePublish(0);
	return true;
}

const PENDING_CONTEXT_MS = 10 * 60_000;
let pendingContext: { snapshot: ContinueSnapshot; until: number } | null = null;

export function expectContext(snapshot: ContinueSnapshot) {
	pendingContext = { snapshot, until: Date.now() + PENDING_CONTEXT_MS };
}

async function mergePendingContext() {
	const pending = pendingContext;
	if (!pending) return;
	if (Date.now() > pending.until) {
		pendingContext = null;
		return;
	}
	const { snapshot } = pending;
	const sameSource = (source: { type: string; id?: string; label?: string }) =>
		source.type === snapshot.source.type &&
		(source.id === snapshot.source.id || source.label === snapshot.source.label);
	if (!sameSource(get(queueState).source)) {
		pendingContext = null;
		return;
	}
	const playing = get(activeSong);
	if (!playing?.id) return;
	const find = await matcher();
	const wanted = [...(snapshot.before ?? []), snapshot.current, ...snapshot.queue];
	const songs: Song[] = [];
	const seen = new Set<string>();
	let index = -1;
	for (const track of wanted) {
		const song = find(track);
		if (!song || seen.has(song.id)) continue;
		seen.add(song.id);
		if (song.id === playing.id) index = songs.length;
		songs.push(song);
	}
	if (index < 0 || pendingContext !== pending) return;
	const queue = get(queueState);
	if (!sameSource(queue.source) || get(activeSong)?.id !== playing.id) return;
	if (songs.length >= wanted.length) pendingContext = null;
	const same = queue.items.length === songs.length && queue.items.every((item, i) => item.id === songs[i].id);
	if (same) return;
	replaceQueue(songs, index, {
		type: snapshot.source.type as 'custom',
		id: snapshot.source.id,
		label: snapshot.source.label
	});
	schedulePublish(0);
}

if (browser) {
	let mergeTimer: ReturnType<typeof setTimeout> | undefined;
	window.addEventListener(TRACKS_CHANGED_EVENT, () => {
		if (!pendingContext) return;
		clearTimeout(mergeTimer);
		mergeTimer = setTimeout(() => void mergePendingContext(), 400);
	});
}

export async function matchTracks(tracks: ConnectTrack[]) {
	const find = await matcher();
	return tracks.map((track) => find(track));
}

async function rebuildFromOwnLibrary(current: Song, snapshot: ContinueSnapshot) {
	const { type, label } = snapshot.source;
	let items: Song[] = [];
	let source: { type: 'tracks' | 'artist'; id?: string; label?: string } = { type: 'tracks' };
	if (type === 'tracks') {
		items = (await OPFS.get().tracks())
			.slice()
			.sort((a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }));
	}
	else if (type === 'artist' && label) {
		const wanted = normalized(label);
		const artist = (await OPFS.get().artists()).find((a) => normalized(a.name) === wanted);
		if (!artist) return false;
		items = await collectionSongs('artist', artist.id);
		source = { type: 'artist', id: artist.id, label: artist.name };
	} else return false;
	if (!items.some((song) => song.id === current.id)) return false;
	shuffleEnabled.set(snapshot.shuffle);
	await localPlayer.startPlayback(items.slice(), current, source);
	loopMode.set(snapshot.loop);
	const duration = current.duration > 0 ? current.duration : Infinity;
	localPlayer.seekTo(Math.min(snapshot.position, Math.max(0, duration - 1)));
	if (!snapshot.playing && get(audioPlayer).audio?.paused === false) localPlayer.togglePlay();
	schedulePublish(0);
	return true;
}

export async function continueFromSnapshot(
	snapshot: ContinueSnapshot,
	replace = false,
	exact = false
): Promise<ContinueResult> {
	const find = await matcher();
	const current = find(snapshot.current);
	if (!current) return { matched: false, missing: 0 };
	pendingContext = null;
	if (!replace && (await resumeOwnQueue(current, snapshot))) return { matched: true, missing: 0 };
	if (!exact && !snapshot.source.edited && (await rebuildFromOwnLibrary(current, snapshot))) {
		return { matched: true, missing: 0, rebuilt: true };
	}
	const seen = new Set([current.id]);
	let missing = 0;
	const collect = (tracks: ConnectTrack[]) => {
		const songs: Song[] = [];
		for (const track of tracks) {
			const song = find(track);
			if (!song) missing++;
			else if (!seen.has(song.id)) {
				seen.add(song.id);
				songs.push(song);
			}
		}
		return songs;
	};
	const before = collect(snapshot.before ?? []);
	const upcoming = collect(snapshot.queue);
	shuffleEnabled.set(false);
	await localPlayer.startPlayback([...before, current, ...upcoming], current, {
		type: (snapshot.source.type as 'custom') ?? 'custom',
		id: snapshot.source.id,
		label: snapshot.source.label,
		...(snapshot.source.edited || exact ? { edited: true } : {})
	});
	shuffleEnabled.set(snapshot.shuffle);
	loopMode.set(snapshot.loop);
	const duration = current.duration > 0 ? current.duration : Infinity;
	localPlayer.seekTo(Math.min(snapshot.position, Math.max(0, duration - 1)));
	if (!snapshot.playing && get(audioPlayer).audio?.paused === false) localPlayer.togglePlay();
	schedulePublish(0);
	return { matched: true, missing };
}

export async function restoreFromSnapshot(
	snapshot: ContinueSnapshot,
	canRestore: () => boolean = () => true
): Promise<boolean> {
	const find = await matcher();
	const current = find(snapshot.current);
	if (!current || !canRestore()) return false;
	const seen = new Set([current.id]);
	const collect = (tracks: ConnectTrack[]) => tracks.flatMap((track) => {
		const song = find(track);
		if (!song || seen.has(song.id)) return [];
		seen.add(song.id);
		return [song];
	});
	const items = [...collect(snapshot.before ?? []), current, ...collect(snapshot.queue)];
	const index = items.findIndex((song) => song.id === current.id);
	shuffleEnabled.set(snapshot.shuffle);
	loopMode.set(snapshot.loop);
	localPlayer.restorePlayback(items, index, current, snapshot.position, {
		type: (snapshot.source.type as 'custom') ?? 'custom',
		id: snapshot.source.id,
		label: snapshot.source.label,
		...(snapshot.source.edited ? { edited: true } : {})
	});
	return true;
}

function snapshotTrack(track: ConnectTrack): ConnectTrack {
	return { id: track.id, title: track.title, artist: track.artist, album: track.album, duration: track.duration };
}

export function localSnapshot(): ContinueSnapshot | null {
	const song = get(activeSong);
	const audio = get(audioPlayer).audio;
	if (!song?.id || !audio) return null;
	const queue = get(queueState);
	const index = Math.max(0, queue.currentIndex);
	return {
		before: queue.items.slice(Math.max(0, index - 300), index).map((item) => trackOf(item)),
		current: trackOf(song),
		queue: queue.items.slice(index + 1, index + 301).map((item) => trackOf(item)),
		position: Math.max(0, audio.src ? audio.currentTime || 0 : get(curTime)),
		playing: !audio.paused && !audio.ended,
		shuffle: get(shuffleEnabled),
		loop: get(loopMode),
		source: {
			type: queue.source.type,
			...(queue.source.id ? { id: queue.source.id } : {}),
			...(queue.source.label ? { label: queue.source.label } : {}),
			...(queue.source.edited ? { edited: true } : {})
		}
	};
}

export async function remoteContext(deviceId: string): Promise<ContinueSnapshot | null> {
	try {
		const reply = await queryDevice(deviceId, { type: 'context' });
		if (reply.type !== 'context' || !reply.snapshot) return remoteContinueSnapshot(deviceId);
		const timed = timedState(deviceId);
		return timed ? { ...reply.snapshot, position: positionOf(timed), playing: timed.state.playing } : reply.snapshot;
	} catch {
		return remoteContinueSnapshot(deviceId);
	}
}

export function remoteContinueSnapshot(deviceId: string): ContinueSnapshot | null {
	const timed = timedState(deviceId);
	if (!timed?.state.track) return null;
	const { state } = timed;
	return {
		current: snapshotTrack(state.track!),
		queue: state.queue.map(snapshotTrack),
		position: positionOf(timed),
		playing: state.playing,
		shuffle: state.shuffle,
		loop: state.loop,
		source: state.source
	};
}

export function isLocalPlaying() {
	const audio = get(audioPlayer).audio;
	return !!audio?.src && !audio.paused && !audio.ended;
}

async function collectionArt(paths: (Song['image'] | undefined)[]) {
	for (const path of paths) {
		const data = await thumbnail(path, LIST_ART_PX);
		if (data) return data;
	}
	return undefined;
}

const MAX_PLAYLISTS = 500;

function summary(
	kind: 'playlist' | 'album',
	item: { id: string; name: string; tracks?: string[] },
	subtitle: string
): ConnectCollection {
	return { kind, id: item.id, name: item.name, subtitle, count: item.tracks?.length ?? 0 };
}

const byName = new Intl.Collator(undefined, { sensitivity: 'base' });

async function sortedAlbums() {
	const albums = await OPFS.get().albums();
	return albums.slice().sort((a, b) => byName.compare(a.name, b.name));
}

async function artworkFor(items: ArtworkRef[]) {
	const [tracks, playlists, albums] = await Promise.all([
		tracksById(),
		OPFS.get().playlists(),
		OPFS.get().albums()
	]);
	const collections = {
		playlist: new Map(playlists.map((playlist) => [playlist.id, playlist])),
		album: new Map(albums.map((album) => [album.id, album]))
	};
	const imagesOf = ({ kind, id }: ArtworkRef): (Song['image'] | undefined)[] => {
		if (kind === 'track') return [tracks.get(id)?.image];
		const collection = collections[kind].get(id);
		if (!collection) return [];
		const first = (collection.tracks ?? []).slice(0, 4);
		return [collection.image, ...first.map((track) => tracks.get(track)?.image)];
	};
	const entries = await Promise.all(
		items.map(async (ref): Promise<[string, string | null]> => {
			const data = await withWorker(() => collectionArt(imagesOf(ref)));
			return [`${ref.kind}:${ref.id}`, data ?? null];
		})
	);
	return Object.fromEntries(entries);
}

async function answer(query: ConnectQuery): Promise<ConnectQueryResult> {
	if (query.type === 'context') return { type: 'context', snapshot: localSnapshot() };
	if (query.type === 'match') {
		const found = await matchTracks(query.tracks);
		return { type: 'match', missing: found.flatMap((song, i) => (song ? [] : [i])) };
	}
	if (query.type === 'artwork') return { type: 'artwork', artwork: await artworkFor(query.items) };
	if (query.type === 'library') {
		const [playlists, albums, tracks] = await Promise.all([
			OPFS.get().playlists(),
			OPFS.get().albums(),
			OPFS.get().tracks()
		]);
		return {
			type: 'library',
			playlists: playlists
				.slice(0, MAX_PLAYLISTS)
				.map((playlist) => summary('playlist', playlist, playlist.description ?? '')),
			albumCount: albums.length,
			trackCount: tracks.length
		};
	}
	if (query.type === 'albums') {
		const albums = await sortedAlbums();
		return {
			type: 'albums',
			items: albums
				.slice(query.offset, query.offset + query.limit)
				.map((album) => summary('album', album, artistText(album))),
			offset: query.offset,
			total: albums.length
		};
	}
	const byId = await tracksById();
	if (query.kind === 'library') {
		const all = [...byId.values()];
		return {
			type: 'collection',
			collection: { kind: 'library', id: 'library', name: 'My Library', subtitle: '', count: all.length },
			tracks: all.slice(query.offset, query.offset + query.limit).map((track) => trackOf(track)),
			offset: query.offset,
			total: all.length
		};
	}
	const collection =
		query.kind === 'playlist'
			? await OPFS.get().playlist(query.id ?? '')
			: await OPFS.get().album(query.id ?? '');
	if (!collection) throw new Error(`That ${query.kind} no longer exists.`);
	const tracks = (collection.tracks ?? []).map((id) => byId.get(id)).filter((t): t is Song => !!t);
	return {
		type: 'collection',
		collection: summary(
			query.kind,
			collection,
			'artist' in collection ? artistText(collection) : (collection.description ?? '')
		),
		tracks: tracks.slice(query.offset, query.offset + query.limit).map((track) => trackOf(track)),
		offset: query.offset,
		total: tracks.length
	};
}

function errorText(error: unknown, fallback: string) {
	return error instanceof Error && error.message ? error.message : fallback;
}

export function watchConnect(client: MapleSocket) {
	socket = client;
	client.on('connect', () => {
		listed = false;
		publishedOnConnect = !!get(selfId);
		if (publishedOnConnect) publishNow();
		void resync();
		if (get(connectTarget)) waitForTarget(FIRST_LIST_MS);
	});
	client.on('disconnect', () => {
		listed = false;
		stopWaiting();
		releaseState();
	});
	client.on('peer:devices', () => {
		if (listed || socket !== client) return;
		listed = true;
		stopWaiting();
		if (!publishedOnConnect) publishNow();
		checkTarget();
		for (const entry of artFailed.values()) entry.attempts = 0;
		retryArtwork();
		const target = liveTarget();
		if (target && get(remoteLibraries)[target.id]?.error) void loadLibrary(target.id);
	});
	client.on('connect:state', ({ deviceId, state, age }) => {
		if (deviceId === get(selfId)) return;
		if (deviceId === get(connectTarget)) {
			if (!state) return holdState();
			releaseState();
		}
		setState(deviceId, state, age);
	});
	client.on('connect:command', async ({ from, command }, reply) => {
		if (!get(connectEnabled)) {
			return reply({ ok: false, error: 'Remote control is turned off on that device.' });
		}
		if (needsActivation(command)) {
			return reply({
				ok: false,
				error: 'Click anywhere in Maple on that device once, then try again.'
			});
		}
		try {
			const result = await execute(command);
			if (command.type !== 'expectFrom' && command.type !== 'sendTracks') announce(from);
			reply(result && typeof result === 'object' && 'matched' in result ? { ok: true, result } : { ok: true });
		} catch (error) {
			reply({ ok: false, error: errorText(error, 'That device could not do that.') });
		}
		schedulePublish(0);
	});
	client.on('connect:query', async ({ query }, reply) => {
		if (!get(connectEnabled)) {
			return reply({ ok: false, error: 'Remote control is turned off on that device.' });
		}
		try {
			reply({ ok: true, result: await answer(query) });
		} catch (error) {
			reply({ ok: false, error: errorText(error, "That device couldn't load its library.") });
		}
	});
}

export type ConnectDevice = { device: OwnDevice; state: ConnectState | null };
