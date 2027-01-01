import { derived, writable, get, type Readable, type Writable } from 'svelte/store';
import { toast } from '#lib/toast.ts';
import { v4 as uuidv4, validate as isUuid } from 'uuid';

import type { DeviceType, IceServer, OwnDevice, PeerClientEvents, TransferBatch } from '#shared/types/peer.ts';
import { DEVICE_PROTOCOL, senderPeerId } from '#shared/types/peer.ts';
import type { TransferBatchTrack, TransferEnded, TransferFile } from '#shared/types/peer.ts';
import type { TransferOffer, TransferReply, ManifestReply } from '#shared/types/peer.ts';
import type { AppTrackRequest, TrackRequestReply } from '#shared/types/peer.ts';

import type { DataConnection, Peer } from 'peerjs';
import {
	MAX_ARTWORK_BYTES,
	MAX_PLAYLIST_DESCRIPTION,
	type Album,
	type MapleSocket,
	type Playlist,
	type Song,
	type StartMessage,
	type TransferredAlbumMetadata as AlbumMeta,
	type TransferredArtwork as Artwork,
	type TransferredPlaylistMetadata as PlaylistMeta,
	type TransferredTrackMetadata as Meta
} from './types';
import type { DuplicateChoice } from './library';
import { PEER_SERVER } from './api/urls';
import DeviceMessage from './components/DeviceMessage.svelte';
import SendProgress from './components/SendProgress.svelte';
import { browser } from '$app/env';
import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { IFS } from './ifs';
import { LIBRARY_CHANGED_EVENT, OPFS, TRACKS_CHANGED_EVENT } from './opfs';
import { connectEnabled, onlineFriends, p2pEnabled, socket as activeSocket } from './store';
import UserSettings, { INTERNAL_LOCATION } from './preferences/usersettings';
import { entriesOf, markTracksGone, recordTransfer } from './transferHistory';
import type { FinishedTransfer, HistoryItem, TransferOutcome as Outcome } from './transferHistory';

// Transfers between this account's devices. Each file is its own transfer: offered through the
// server, then sent over a PeerJS connection. A batch sends several files one after another and
// the receiver answers once for all of them.

const OFFER_TIMEOUT_MS = 10_000;
const NEXT_FILE_TIMEOUT_MS = 30_000; // a receiver stops waiting for a batch's next file
const MANIFEST_TIMEOUT_MS = 15_000;
const MAX_MANIFEST_BYTES = 950_000; // 950 KB, as 1MB is the max
export const MAX_BATCH_TRACKS = 500;
const NOTICE_MS = 5_000;
const ASK_MS = 60_000;
// Sonner restarts a toast's timer each time the toast is updated, and setTimeout treats an
// infinite delay as 0, so an updated toast with an infinite duration closes at once. This is
// setTimeout's longest delay (about 24.8 days) instead.
const UNTIL_ENDED = 2 ** 31 - 1;
// A toast that takes over from a sending toast (same ID) keeps every field it doesn't set, so
// these clear the ones the sending toast had.
const ENDED_TOAST = {
	duration: NOTICE_MS,
	action: undefined,
	description: undefined,
	dismissable: true
};
const CANCELLED_BY_SENDER = 'This transfer was canceled by the sender.';
const CANCELLED_BY_RECEIVER = 'This transfer was canceled by the receiver.';
const ENDED_UNEXPECTEDLY = 'Sorry, this transfer ended unexpectedly!';
const NO_PEER_SERVER = "Couldn't reach the transfer server.";
const NO_CONNECTION = "Couldn't connect to the other device.";
const NO_RESPONSE = 'The other device stopped responding.';
const CORRUPTED = 'The file arrived damaged.';
const CANCELLED_BY_YOU = 'You canceled this transfer.';
const STOPPED_SENDING = 'The other device stopped sending.';
const NOT_LISTED = "This track wasn't in the list you accepted.";
const OFFLINE = { ok: false, error: 'Not connected.' } as const;
const NO_REPLY = { ok: false, error: 'The server did not respond.' } as const;
const DEVICE_ID_KEY = 'maple-transfer-device-id';
const NAME_KEY = 'maple-device-custom-name';
// Must match the device name limit in api/validation/peer.ts.
export const MAX_NAME = 40;
const REGISTER_DELAY_MS = 2_000;
const LIST_WAIT_MS = 3_000;
const OPEN_FILES_LIMIT = 16;
const PROGRESS_THROTTLE_MS = 50;

type Reason = TransferEnded['reason'];
type BatchEnd = 'done' | 'cancelled' | 'failed';
type Result = 'imported' | 'skipped' | 'failed';
export type BatchDuplicateChoice = DuplicateChoice | 'skip';
/** An album's or playlist's details and cover, sent in the start message of each of its tracks. */
type Sent<M> = { metadata: M; artwork?: Artwork };
/** The album or playlist a track is sent as part of, if any. */
type Collection = { album?: Sent<AlbumMeta>; playlist?: Sent<PlaylistMeta> };
export type SendTarget = OwnDevice & { friend?: boolean };
type Item = { song: Meta; label: string; file: TransferFile; data: Blob };

export interface IncomingTransfer {
	automatic?: boolean;
	offer: TransferOffer;
	status: 'pending' | 'answering' | 'accepted' | 'cancelled' | 'failed';
	received: number;
	completed?: boolean;
	cancelling?: boolean;
	batchId?: string;
	error?: string;
	duplicate?: { title: string; artist: string; linkedFolderId?: string };
	/** Where a single track goes once it has arrived, picked when it was accepted. */
	saveTo?: { location: string; folderName?: string };
}

interface OutgoingOffer extends Item, Collection {
	transferId: string;
	target: SendTarget;
	status: 'pending' | 'accepted' | 'cancelled' | 'failed';
	sent: number;
	completed?: boolean;
	cancelling?: boolean;
	batchId?: string;
}

interface OutgoingBatch extends Collection {
	id: string;
	target: SendTarget;
	items: Item[];
	index: number;
	totalBytes: number;
	status: 'offered' | 'sending' | BatchEnd;
	doneBytes: number;
	sent: number;
	failed: number;
	unreadable: number;
	automatic?: boolean;
	transferId?: string;
	cancelling?: boolean;
}

export interface IncomingBatch {
	automatic?: boolean;
	id: string;
	sender: OwnDevice;
	count: number;
	size: number;
	tracks?: TransferBatch['tracks'];
	known: (TransferBatchTrack | undefined)[];
	start: number;
	position: number;
	status: 'pending' | 'answering' | 'receiving' | BatchEnd;
	location: string;
	folderName?: string;
	onDuplicate: BatchDuplicateChoice;
	settled: number;
	doneBytes: number;
	imported: number;
	skipped: number;
	failed: number;
	results: Result[];
	transferId?: string;
	cancelling?: boolean;
	error?: string;
	// The album's or playlist's name, when the batch is its tracks, and the playlist made from it.
	album?: string;
	albumArtist?: string;
	playlist?: string;
	playlistId?: string;
}

export const devices = writable<OwnDevice[]>([]);
export const accountDevices = writable<OwnDevice[]>([]);
export const selfId = writable('');

export const groupOf = (device: OwnDevice) => device.group ?? device.id;

export const transferDevices = derived(devices, (all) => {
	const groups = new Map<string, OwnDevice[]>();
	for (const device of all) {
		const key = groupOf(device);
		groups.set(key, [...(groups.get(key) ?? []), device]);
	}
	return [...groups.values()].map((group): OwnDevice => {
		const [device] = group;
		if (!device.app) return device;
		const host = group.find(({ host }) => host)?.host;
		const counts = group.flatMap(({ trackCount }) => trackCount ?? []);
		return {
			...device,
			name: host ?? (group.length > 1 ? device.app.name : device.name),
			trackCount: counts.length ? Math.max(...counts) : undefined
		};
	});
});
export const incomingTransfers = writable<IncomingTransfer[]>([]);
const outgoingOffers = writable<OutgoingOffer[]>([]);
export const outgoingBatch = writable<OutgoingBatch | null>(null);
export const incomingBatches = writable<IncomingBatch[]>([]);
// `album` or `playlist` is set when the tracks are an album's or a playlist's, in their order.
type ToSend = {
	songs: Song[];
	album?: Album;
	playlist?: Playlist;
	targetId?: string;
	onSent?: () => void;
};
export const tracksToSend = writable<ToSend | null>(null);

export async function openSendPopup(toSend: ToSend) {
	warmPeerManager();
	await IFS.requestReadAccess(toSend.songs.map((s) => s.source)).catch(() => {});
	tracksToSend.set(toSend);
}

export async function sendAlbum(album: Album) {
	const current = (await OPFS.get().album(album.id)) ?? album;
	const ids = new Set(current.tracks ?? []);
	// Album order (disc, then track number), so the tracks arrive that way.
	const songs = (await OPFS.get().tracks())
		.filter((song) => ids.has(song.id))
		.sort(
			(a, b) =>
				(a.disk || 1) - (b.disk || 1) ||
				(a.trackNumber || 0) - (b.trackNumber || 0) ||
				a.title.localeCompare(b.title)
		);
	if (songs.length) await openSendPopup({ songs, album: current });
}

export async function sendPlaylist(playlist: Playlist) {
	const current = (await OPFS.get().playlist(playlist.id)) ?? playlist;
	const byId = new Map((await OPFS.get().tracks()).map((song) => [song.id, song]));
	// The playlist's own order, so the other device's playlist matches.
	const songs = [...new Set(current.tracks ?? [])].flatMap((id) => byId.get(id) ?? []);
	if (songs.length) await openSendPopup({ songs, playlist: current });
}

export async function resendTransfer(item: HistoryItem) {
	const library = await OPFS.get().tracks();
	const byId = new Map(library.map((song) => [song.id, song]));
	const byName = new Map(library.map((song) => [trackKey(song), song]));
	const entries = entriesOf(item);
	const listed = entries.find((e) => e.batchTrackIds)?.batchTrackIds;
	// Entries recorded before track IDs were kept are matched by title and artist instead.
	const found = listed
		? listed.map((id) => byId.get(id))
		: entries.map(
				(e) =>
					(e.trackId && byId.get(e.trackId)) ||
					byName.get(trackKey({ title: e.title, artist: e.artist ?? '' }))
			);
	const songs = [...new Set(found.filter((song) => song !== undefined))];
	if (!songs.length) {
		const these = found.length === 1 ? 'This track is' : 'These tracks are';
		toast.error(`${these} no longer in your library.`);
		return markTracksGone(item.id);
	}
	const missing = found.filter((song) => song === undefined).length;
	const { direction, targetId, batchName, batchKind } = entries[entries.length - 1];
	const holds = (c: { name: string; tracks?: string[] }) =>
		c.name === batchName && songs.every((song) => c.tracks?.includes(song.id));
	const playlist =
		batchKind === 'playlist' ? (await OPFS.get().playlists()).find(holds) : undefined;
	if (batchKind === 'playlist' && (missing || !playlist)) {
		toast.error(`Some tracks are no longer in “${batchName}”, so it can't be sent again.`);
		return markTracksGone(item.id);
	}
	if (missing) {
		toast.info(
			`${countTracks(missing)} ${missing === 1 ? 'is' : 'are'} no longer in your library.`
		);
	}
	const album = batchKind === 'album' ? (await OPFS.get().albums()).find(holds) : undefined;
	const to = direction === 'out' ? targetId : undefined;
	await openSendPopup({ songs, album, playlist, targetId: to });
}

export async function albumToSend({ id, name, artist, year, genre, image }: Album) {
	const metadata = { ...(isUuid(id) && { id }), name, artist, year, ...(genre ? { genre } : {}) };
	return withArtwork<AlbumMeta>(metadata, image);
}

export async function playlistToSend(playlist: Playlist) {
	const metadata: PlaylistMeta = {
		name: (playlist.name?.trim() || 'Untitled playlist').slice(0, 255),
		description: (playlist.description ?? '').slice(0, MAX_PLAYLIST_DESCRIPTION),
		...(playlist.createdAt ? { createdAt: playlist.createdAt } : {}),
		...(playlist.modifiedAt ? { modifiedAt: playlist.modifiedAt } : {})
	};
	return withArtwork(metadata, playlist.image);
}

/**
 * The cover is left out if it can't be read or is too big to send; the receiver then uses the
 * one in each track's file.
 */
async function withArtwork<M>(metadata: M, image?: string | Blob): Promise<Sent<M>> {
	try {
		const cover =
			image instanceof Blob ? image : image && (await (await OPFS.get().image(image)).blob());
		if (cover && cover.size > 0 && cover.size <= MAX_ARTWORK_BYTES) {
			const artwork = { bytes: await cover.arrayBuffer(), type: await imageType(cover) };
			return { metadata, artwork };
		}
	} catch {
		// Sent without it.
	}
	return { metadata };
}

/** A cover's MIME type. Covers saved in OPFS don't keep theirs, so it's read from the bytes. */
/** AI-Generated */
async function imageType(image: Blob): Promise<string> {
	if (image.type.startsWith('image/')) return image.type;
	const b = new Uint8Array(await image.slice(0, 12).arrayBuffer());
	const starts = (...bytes: number[]) => bytes.every((byte, i) => b[i] === byte);
	if (starts(0xff, 0xd8)) return 'image/jpeg';
	if (starts(0x89, 0x50, 0x4e, 0x47)) return 'image/png';
	if (starts(0x47, 0x49, 0x46)) return 'image/gif';
	if (starts(0x52, 0x49, 0x46, 0x46) && b[8] === 0x57) return 'image/webp';
	return '';
}

let socket: MapleSocket | null = null;
let trackCount: number | undefined;
let registerTimer: ReturnType<typeof setTimeout> | undefined;
let registeredAs = '';
const peers = new Map<string, Promise<Peer>>();
const recorded = new Set<string>(); // so a transfer that ends two ways at once is listed once
const listedBatches = new Set<string>();

const receivedFiles = new Map<string, StartMessage & { audio: Blob }>();
const nextFileTimers = new Map<string, ReturnType<typeof setTimeout>>();
const errorText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);
const setAt = <T>(list: T[], at: number, value: T) => Object.assign([...list], { [at]: value });

function byId<T>(store: Writable<T[]>, idOf: (t: T) => string) {
	return {
		find: (id: string) => get(store).find((t) => idOf(t) === id),
		add: (t: T) => store.update((list) => [...list, t]),
		remove: (id: string) => store.update((list) => list.filter((t) => idOf(t) !== id)),
		update(id: string, change: Partial<T> | ((t: T) => Partial<T>)) {
			const patch = (t: T) => (typeof change === 'function' ? change(t) : change);
			store.update((list) => list.map((t) => (idOf(t) === id ? { ...t, ...patch(t) } : t)));
		}
	};
}
const incoming = byId(incomingTransfers, (t) => t.offer.id);
const outgoing = byId(outgoingOffers, (o) => o.transferId);
const batchesIn = byId(incomingBatches, (b) => b.id);
function updateOutgoingBatch(id: string, change: Partial<OutgoingBatch>) {
	outgoingBatch.update((b) => (b?.id === id ? { ...b, ...change } : b));
}

function record(entry: Omit<FinishedTransfer, 'endedAt'>) {
	if (recorded.has(entry.id) || !get(p2pEnabled)) return;
	recorded.add(entry.id);
	recordTransfer({ ...entry, endedAt: Date.now() });
}
function batchOf(album?: string, playlist?: string): Partial<FinishedTransfer> {
	if (album !== undefined) return { batchName: album, batchKind: 'album' };
	if (playlist !== undefined) return { batchName: playlist, batchKind: 'playlist' };
	return {};
}
function batchTrackIds(batchId: string): Partial<FinishedTransfer> {
	const batch = get(outgoingBatch);
	if (batch?.id !== batchId || listedBatches.has(batchId)) return {};
	listedBatches.add(batchId);
	return { batchTrackIds: batch.items.map((item) => item.song.id) };
}
function recordOutgoing(o: OutgoingOffer, outcome: Outcome, detail?: string) {
	const base = { id: o.transferId, title: o.label, artist: o.song.artist || undefined };
	const info = { size: o.file.size, peer: o.target.name, outcome, detail, batch: o.batchId };
	const resend = { trackId: o.song.id, targetId: o.target.id };
	const of = o.batchId
		? { ...batchOf(o.album?.metadata.name, o.playlist?.metadata.name), ...batchTrackIds(o.batchId) }
		: {};
	record({ ...base, ...info, ...resend, ...of, direction: 'out' });
}
function recordIncoming(
	t: IncomingTransfer,
	outcome: Outcome,
	detail?: string,
	track?: Meta,
	trackId?: string
) {
	const { id, file, sender } = t.offer;
	const base = {
		id,
		title: track?.title || file.name,
		artist: track?.artist || undefined,
		trackId
	};
	const info = { size: file.size, peer: sender.name, outcome, detail, batch: t.batchId };
	const batch = t.batchId ? batchesIn.find(t.batchId) : undefined;
	record({ ...base, ...info, ...batchOf(batch?.album, batch?.playlist), direction: 'in' });
}

type PeerManagerModule = typeof import('./peerManager');
let peerManagerPromise: Promise<PeerManagerModule> | undefined;

function preloadPeerManager(): Promise<PeerManagerModule> {
	if (!peerManagerPromise) {
		peerManagerPromise = import('./peerManager').catch((error) => {
			peerManagerPromise = undefined;
			throw error;
		});
	}
	return peerManagerPromise;
}

function warmPeerManager() {
	if (browser) void preloadPeerManager().catch(() => {});
}

function createProgressThrottler(total: number, apply: (bytes: number) => void) {
	let lastUpdate = 0;
	let lastApplied = 0;
	let latest = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;

	const flush = () => {
		clearTimeout(timer);
		timer = undefined;
		if (latest !== lastApplied) {
			lastApplied = latest;
			lastUpdate = performance.now();
			apply(latest);
		}
	};

	return {
		report(bytes: number) {
			latest = bytes;
			const now = performance.now();
			const isFirst = lastApplied === 0 && bytes > 0;
			const isDone = bytes >= total;
			if (isFirst || isDone || now - lastUpdate >= PROGRESS_THROTTLE_MS) {
				flush();
			} else if (timer === undefined) {
				timer = setTimeout(flush, PROGRESS_THROTTLE_MS - (now - lastUpdate));
			}
		},
		flush,
		cancel() {
			clearTimeout(timer);
			timer = undefined;
		}
	};
}

function openPeer(
	transferId: string,
	peerId: string,
	iceServers?: IceServer[],
	onConnection?: (conn: DataConnection) => void
): Promise<Peer> {
	const opening = (async () => {
		if (!browser) throw new Error('Peers can only be opened in the browser.');
		// peerjs needs browser APIs and breaks server rendering, so it loads only when needed.
		const peer = (await preloadPeerManager()).createPeer(PEER_SERVER, peerId, iceServers);
		if (onConnection) peer.on('connection', onConnection);
		await new Promise<void>((resolve, reject) => {
			const fail = (error: Error) => {
				peer.destroy();
				reject(error);
			};
			peer.once('error', fail);
			peer.once('open', () => {
				peer.off('error', fail);
				resolve();
			});
		});
		return peer;
	})();
	peers.set(transferId, opening);
	return opening;
}
function closePeer(transferId: string) {
	const opening = peers.get(transferId);
	if (!opening) return;
	peers.delete(transferId);
	opening.then((peer) => peer.destroy()).catch(() => {});
}

let resolvedDeviceId = '';

function readStoredDeviceId(): string | null {
	try {
		return localStorage.getItem(DEVICE_ID_KEY) || null;
	} catch {
		return null;
	}
}

async function getBrowserDeviceId(): Promise<string> {
	if (resolvedDeviceId) return resolvedDeviceId;
	const existing = readStoredDeviceId();
	if (existing) return (resolvedDeviceId = existing);
	const readOrCreate = () => {
		let id = localStorage.getItem(DEVICE_ID_KEY);
		if (!id) localStorage.setItem(DEVICE_ID_KEY, (id = uuidv4())); // randomUUID needs https
		return id;
	};
	const id = await (navigator.locks
		? navigator.locks.request(DEVICE_ID_KEY, readOrCreate)
		: readOrCreate());
	resolvedDeviceId = id;
	return id;
}
const BROWSERS = [/Edg\//, 'Edge', /OPR\//, 'Opera', /Firefox\//, 'Firefox', /Chrome\//, 'Chrome'];
const SYSTEMS = [/iPhone|iPad/, 'iOS', /Android/, 'Android', /Windows/, 'Windows'];
const MORE_SYSTEMS = [/Mac OS X/, 'macOS', /Linux/, 'Linux'];
function match(ua: string, pairs: (RegExp | string)[]) {
	const at = pairs.findIndex((p) => p instanceof RegExp && p.test(ua));
	return at < 0 ? undefined : (pairs[at + 1] as string);
}
function defaultName(): string {
	const ua = navigator.userAgent;
	const name = match(ua, [...BROWSERS, /Safari\//, 'Safari']) ?? 'Browser';
	const os = match(ua, [...SYSTEMS, ...MORE_SYSTEMS]);
	return os ? `${name} on ${os}` : name;
}

function detectDeviceType(): DeviceType {
	const hint = (navigator as Navigator & { userAgentData?: { mobile: boolean } }).userAgentData;
	if (hint?.mobile) return 'mobile';
	const ua = navigator.userAgent;
	// iPadOS reports itself as a Mac; a touch screen gives it away.
	const iPad = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
	return iPad || /Android|iPhone|iPad|iPod|Mobile/.test(ua) ? 'mobile' : 'desktop';
}

function registration(id: string, name = localStorage.getItem(NAME_KEY)?.trim() || defaultName()) {
	const capabilities = { receive: get(p2pEnabled), control: get(connectEnabled) };
	return { id, name, deviceType: detectDeviceType(), trackCount, capabilities, protocol: DEVICE_PROTOCOL };
}

const wantsRegistration = derived([p2pEnabled, connectEnabled], ([p2p, connect]) => p2p || connect);

function register(force = false) {
	const id = get(selfId);
	if (!socket?.connected || !id || !get(wantsRegistration)) return;
	const details = registration(id);
	const key = JSON.stringify(details);
	if (!force && key === registeredAs) return;
	registeredAs = key;
	socket.emit('peer:register', details);
}

if (browser) {
	let registered = get(wantsRegistration);
	const unsubscribe = derived([p2pEnabled, connectEnabled], (values) => values).subscribe(() => {
		const wanted = get(wantsRegistration);
		const was = registered;
		registered = wanted;
		if (!socket?.connected) return;
		// The server has no way to unregister a device, but it drops one whose socket disconnects.
		if (wanted) register();
		else if (was) socket.disconnect().connect();
	});
	window.addEventListener(TRACKS_CHANGED_EVENT, invalidateManifestCache);
	window.addEventListener(LIBRARY_CHANGED_EVENT, invalidateManifestCache);
	import.meta.hot?.dispose(() => {
		unsubscribe();
		window.removeEventListener(TRACKS_CHANGED_EVENT, invalidateManifestCache);
		window.removeEventListener(LIBRARY_CHANGED_EVENT, invalidateManifestCache);
	});
}

// ask the server for the latest device list
const expectedSenders = new Map<string, number>();

export function expectOfferFrom(deviceId: string, forMs = 120_000) {
	expectedSenders.set(deviceId, Date.now() + forMs);
}

function listedDevice(id: string): Promise<OwnDevice | undefined> {
	const find = () => get(accountDevices).find((device) => device.id === id);
	if (get(accountDevices).length || !socket?.active) return Promise.resolve(find());
	return new Promise((resolve) => {
		let unsubscribe = () => {};
		const settle = () => {
			clearTimeout(timer);
			unsubscribe();
			resolve(find());
		};
		const timer = setTimeout(settle, LIST_WAIT_MS);
		unsubscribe = accountDevices.subscribe((all) => {
			if (all.length) settle();
		});
	});
}

export async function sendSongsTo(
	deviceId: string,
	songs: Song[],
	collection?: { kind: 'album' | 'playlist'; id: string }
) {
	const target = await listedDevice(deviceId);
	if (!target?.capabilities?.receive) return { ok: false as const, error: "That device can't receive songs." };
	let from: Collection | undefined;
	if (collection?.kind === 'album') {
		const album = await OPFS.get().album(collection.id);
		if (album) from = { album: await albumToSend(album) };
	} else if (collection?.kind === 'playlist') {
		const playlist = await OPFS.get().playlist(collection.id);
		if (playlist) from = { playlist: await playlistToSend(playlist) };
	}
	return sendSync(target, songs, from);
}

export function isSendingTo(deviceId: string) {
	const batch = get(outgoingBatch);
	if (batch?.target.id === deviceId && !isBatchOver(batch)) return true;
	return get(outgoingOffers).some((offer) => offer.target.id === deviceId);
}

const asking = new Set<string>();

function askToSend({ id, name }: OwnDevice, songs: Song[]) {
	return new Promise<boolean>((resolve) => {
		const first = `“${songs[0].title}”`;
		toast(DeviceMessage, {
			id: `request-${id}`,
			duration: ASK_MS,
			componentProps: { device: name, after: ` wants ${countTracks(songs.length)}` },
			description: songs.length > 1 ? `${first} and ${songs.length - 1} more` : first,
			actions: [
				{ label: 'Not now', quiet: true, onClick: () => resolve(false) },
				{ label: 'Send', onClick: () => resolve(true) }
			],
			onDismiss: () => resolve(false),
			onAutoClose: () => resolve(false)
		});
	});
}

async function sendRequested(request: AppTrackRequest): Promise<TrackRequestReply> {
	const { targetDeviceId, trackIds } = request;
	const automatic = request.automatic && UserSettings.preferences.sendToApps;
	const target = get(accountDevices).find((device) => device.id === targetDeviceId);
	if (!target?.capabilities.receive) return { ok: false, error: "That device can't receive songs." };
	const byId = new Map((await OPFS.get().tracks()).map((song) => [song.id, song]));
	const songs = trackIds.map((id) => byId.get(id)).filter((song) => song !== undefined);
	if (!songs.length) return { ok: false, error: 'Those songs are not in this library.', missing: true };
	if (!automatic) {
		if (asking.has(target.id)) return { ok: false, error: 'Maple is already asking about other songs.' };
		asking.add(target.id);
		const accepted = await askToSend(target, songs);
		asking.delete(target.id);
		if (!accepted) return { ok: false, error: 'The request was declined.' };
	}
	const sent = await sendSync(target, songs, undefined, automatic);
	return sent.ok ? { ok: true } : { ok: false, error: sent.error ?? "Couldn't send these tracks." };
}

export function refreshDevices() {
	if (!socket || get(activeSocket) !== socket) return;
	if (socket.connected) register(true);
	else socket.connect();
}

// update how many tracks are in the library
export function reportTrackCount(count: number) {
	if (count === trackCount) return;
	invalidateManifestCache();
	const first = trackCount === undefined;
	trackCount = count;
	clearTimeout(registerTimer);
	registerTimer = setTimeout(() => register(), first ? 0 : REGISTER_DELAY_MS);
}

export function renameSelf(name: string) {
	const trimmed = name.trim();
	const id = get(selfId);
	if (!trimmed || trimmed.length > MAX_NAME || !id) return;
	localStorage.setItem(NAME_KEY, trimmed);
	register();
}

export function watchDevices(client: MapleSocket) {
	socket = client;
	let myId: Promise<void> | undefined;
	resolvedDeviceId ||= readStoredDeviceId() ?? '';
	if (resolvedDeviceId) selfId.set(resolvedDeviceId);
	else myId = getBrowserDeviceId().then((id) => selfId.set(id));
	client.on('connect', () => {
		registeredAs = '';
		if (get(selfId)) register();
		else void myId?.then(() => register());
	});
	client.on('peer:devices', (all) => {
		accountDevices.set(all);
		// Other devices are still sent to the account while this one is hidden.
		const list = get(p2pEnabled) ? all.filter((device) => device.capabilities?.receive !== false) : [];
		const gone = get(devices).filter((d) => !list.some((device) => device.id === d.id));
		devices.set(list);
		dropDevices((id) => gone.some((d) => d.id === id));
	});

	client.on('peer:friends', (ids) => onlineFriends.set(new Set(ids)));

	client.on('peer:answered', ({ transferId }) => {
		const batchId = incoming.find(transferId)?.batchId;
		if (batchId) incomingBatches.update((list) => list.filter((b) => b.id !== batchId));
		closeIncoming(transferId);
	});
	client.on('peer:incoming', (offer) => {
		warmPeerManager();
		if (offer.automatic && UserSettings.preferences.addFromApps) return void receiveAutomatic(offer);
		const expected = !offer.friendId && (expectedSenders.get(offer.sender.id) ?? 0) > Date.now();
		if (offer.batch) {
			const isNew = !batchesIn.find(offer.batch.id);
			receiveBatchOffer(offer, offer.batch);
			if (expected && isNew) {
				expectedSenders.delete(offer.sender.id);
				void acceptBatch(offer.batch.id, { location: UserSettings.preferences.transferLocation });
			}
		} else {
			incoming.add({ offer, status: 'pending', received: 0 });
			if (expected) {
				expectedSenders.delete(offer.sender.id);
				void acceptIncoming(offer.id, UserSettings.preferences.transferLocation);
			}
		}
	});
	client.on('peer:decision', ({ transferId, accepted, iceServers }) => {
		const offer = outgoing.find(transferId);
		if (offer?.status !== 'pending' || offer.cancelling) return;
		if (!accepted) return endOutgoing(offer, 'cancelled');
		// Make sure the other device hasn't gone offline since it answered.
		const online = offer.target.friend
			? get(onlineFriends).has(offer.target.id)
			: get(devices).some((d) => d.id === offer.target.id);
		if (!client.connected || !online) return endOutgoing(offer, 'disconnected');
		warmPeerManager();
		outgoing.update(transferId, { status: 'accepted' });
		const batch = get(outgoingBatch);
		if (!offer.batchId) showSending({ ...offer, status: 'accepted' });
		else if (batch?.id === offer.batchId && batch.status === 'offered') {
			const sending = { ...batch, status: 'sending' } as const;
			outgoingBatch.set(sending);
			showBatchSending(sending);
		}
		openPeer(transferId, senderPeerId(transferId), iceServers).catch(() =>
			failOutgoing(transferId, NO_PEER_SERVER)
		);
	});
	client.on('peer:connect', async ({ transferId }) => {
		const opening = peers.get(transferId);
		const offer = outgoing.find(transferId);
		if (!opening || !offer) return;
		const { connectToPeer, sendStart, sendChunks, sendEnd } = await preloadPeerManager();
		const conn = await opening.then((peer) => connectToPeer(peer, transferId)).catch(() => null);
		if (!conn) return failOutgoing(transferId, NO_CONNECTION);
		if (peers.get(transferId) !== opening) return conn.close();
		const progress = createProgressThrottler(offer.data.size, (sent) =>
			outgoing.update(transferId, { sent })
		);
		try {
			await sendStart(conn, transferId, offer.data.size, offer.song, offer);
			const sha256 = await sendChunks(conn, offer.data, progress.report);
			progress.flush();
			await sendEnd(conn, sha256);
		} catch {
			if (peers.get(transferId) === opening) failOutgoing(transferId, NO_RESPONSE);
		} finally {
			progress.cancel();
		}
	});
	client.on('peer:manifest', (reply) => {
		ownManifest().then(reply, () => reply(null));
	});
	client.on('peer:request', (request, reply) => {
		sendRequested(request).then(reply, () => reply({ ok: false, error: "Couldn't read these tracks." }));
	});
	client.on('peer:ended', ({ transferId, reason }) => {
		endIncoming(transferId, reason);
		const offer = outgoing.find(transferId);
		if (offer) endOutgoing(offer, reason);
	});
	client.on('disconnect', () => {
		devices.set([]);
		accountDevices.set([]);
		onlineFriends.set(new Set());
		dropDevices(() => true);
	});
}
function dropDevices(gone: (id: string) => boolean) {
	for (const o of get(outgoingOffers)) if (gone(o.target.id)) endOutgoing(o, 'disconnected');
	for (const { offer: o } of get(incomingTransfers)) {
		if (gone(o.sender.id)) endIncoming(o.id, 'disconnected');
	}
	for (const b of get(incomingBatches)) {
		if (gone(b.sender.id)) endIncomingBatch(b.id, 'failed', ENDED_UNEXPECTEDLY);
	}
	const sending = get(outgoingBatch);
	if (sending && gone(sending.target.id)) endOutgoingBatch('failed', ENDED_UNEXPECTEDLY);
}

function removeOutgoing(transferId: string) {
	closePeer(transferId);
	outgoing.remove(transferId);
}
function failOutgoing(transferId: string, error: string) {
	closePeer(transferId);
	const offer = outgoing.find(transferId);
	if (!offer || isOver(offer) || offer.completed) return;
	recordOutgoing(offer, 'failed', error);
	if (!offer.batchId) {
		removeOutgoing(transferId);
		return notifyStopped(offer, 'failed', error);
	}
	outgoing.update(transferId, { status: 'failed' });
	void finishTransfer(transferId, 'failed');
}
function endOutgoing(offer: OutgoingOffer, reason: Reason) {
	const state = outgoing.find(offer.transferId) ?? offer;
	endOutgoingOffer(state, reason);
	if (state.batchId) outgoingItemEnded(state, reason);
}
function endOutgoingOffer(offer: OutgoingOffer, reason: Reason) {
	const id = offer.transferId;
	closePeer(id);
	if (isOver(offer) || offer.completed) return;
	if (reason === 'completed') {
		recordOutgoing(offer, 'sent');
		if (offer.batchId) return outgoing.update(id, { completed: true, sent: offer.file.size });
		removeOutgoing(id);
		return notifySent(offer);
	}
	if (offer.cancelling) {
		recordOutgoing(offer, 'cancelled', CANCELLED_BY_YOU);
		removeOutgoing(id);
		return toast.dismiss(id);
	}
	if (offer.status === 'accepted') {
		const status = reason === 'cancelled' ? 'cancelled' : 'failed';
		const error = status === 'cancelled' ? CANCELLED_BY_RECEIVER : ENDED_UNEXPECTEDLY;
		recordOutgoing(offer, status, error);
		if (offer.batchId) return outgoing.update(id, { status });
		removeOutgoing(id);
		return notifyStopped(offer, status, error);
	}
	removeOutgoing(id);
	if (reason === 'expired') recordOutgoing(offer, 'expired');
	else if (reason === 'cancelled') recordOutgoing(offer, 'declined');
	else recordOutgoing(offer, 'failed', ENDED_UNEXPECTEDLY);
	if (offer.batchId) return; // a batch has its own notices
	const names = [`"${offer.label}"`, `"${offer.file.name}"`, offer.file.name] as const;
	notifyUnanswered(id, offer.target.name, names, reason, () => void retryOffer(offer));
}

export type SendingProgress = { percent: number; text: string };
function measure(done: number, total: number, prefix = ''): SendingProgress {
	const percent = total > 0 ? (done / total) * 100 : 0;
	return { percent, text: `${prefix}${formatSize(done)} of ${formatSize(total)}` };
}

function showProgress(
	id: string,
	title: { before: string; device: string },
	progress: Readable<SendingProgress | undefined>,
	cancelling: boolean,
	cancel: () => Promise<unknown>
) {
	const componentProps = { ...title, progress };
	const action = {
		label: cancelling ? 'Canceling…' : 'Cancel',
		onClick: (event: MouseEvent) => {
			event.preventDefault();
			void cancel();
		}
	};
	const options = { id, componentProps, description: SendProgress, action, dismissable: false };
	toast.info(DeviceMessage, { ...options, duration: UNTIL_ENDED });
}
function showSending(offer: OutgoingOffer) {
	const { transferId: id, label, target } = offer;
	const progress = derived(outgoingOffers, (list) => {
		const now = list.find((o) => o.transferId === id);
		return now && measure(now.sent, now.file.size);
	});
	const title = { before: `Sending "${label}" to `, device: target.name };
	showProgress(id, title, progress, !!offer.cancelling, () => cancelOutgoing(id));
}
function showWaiting(id: string, device: string, after: string, cancel: () => void) {
	const componentProps = { before: 'Waiting for ', device, after };
	const action = { label: 'Cancel', onClick: cancel };
	toast.info(DeviceMessage, { id, componentProps, duration: Number.POSITIVE_INFINITY, action });
}
function notifySent(offer: OutgoingOffer) {
	const componentProps = { before: `Sent "${offer.label}" to `, device: offer.target.name };
	toast.success(DeviceMessage, { ...ENDED_TOAST, id: offer.transferId, componentProps });
}
function notifyStopped(offer: OutgoingOffer, status: 'cancelled' | 'failed', error: string) {
	const options = { ...ENDED_TOAST, id: offer.transferId, description: `"${offer.label}"` };
	if (status === 'cancelled') toast.info(error, options);
	else toast.error(error, options);
}
async function retryOffer(offer: OutgoingOffer) {
	const reply = await sendOffer(offer.target, offer, undefined, offer);
	if (!reply.ok) toast.error(reply.error);
}
function notifyUnanswered(
	id: string,
	device: string,
	[expired, declined, failed]: readonly [string, string, string],
	reason: Reason,
	retry: () => void
) {
	const options = { id, duration: NOTICE_MS, action: undefined };
	if (reason === 'cancelled') {
		const componentProps = { device, after: ` declined ${declined}` };
		return toast.info(DeviceMessage, { ...options, componentProps });
	}
	if (reason !== 'expired')
		return toast.error(ENDED_UNEXPECTEDLY, { ...options, description: failed });
	const componentProps = { device, after: " didn't answer in time" };
	const action = { label: 'Try again', onClick: retry };
	const description = `The offer for ${expired} expired.`;
	toast.info(DeviceMessage, { ...options, componentProps, description, action });
}
function notifyExpired(device: string, description: string) {
	const componentProps = { before: 'The offer from ', device, after: ' expired' };
	toast.info(DeviceMessage, { componentProps, description, duration: NOTICE_MS });
}

export const isOver = (t: { status: string }) => t.status === 'cancelled' || t.status === 'failed';
export const isBatchOver = (b: { status: string }) => b.status === 'done' || isOver(b);
export const isReceived = (t: IncomingTransfer) => t.status === 'accepted' && !!t.completed;

function endIncoming(id: string, reason: Reason) {
	const batchId = incoming.find(id)?.batchId;
	endIncomingTransfer(id, reason);
	if (batchId) incomingItemEnded(batchId, id, reason);
}
function endIncomingTransfer(id: string, reason: Reason) {
	closePeer(id);
	const transfer = incoming.find(id);
	if (transfer?.completed) return;
	if (reason === 'completed') {
		if (!transfer || isOver(transfer)) return;
		incoming.update(id, { completed: true, received: transfer.offer.file.size });
		const { saveTo } = transfer;
		const undecided = transfer.duplicate && !transfer.automatic;
		if (transfer.batchId || undecided || !saveTo || !receivedFiles.has(id)) return;
		const done = incoming.find(id);
		if (done?.automatic) void addAutomatic(done, saveTo.location, saveTo.folderName);
		else if (done) void saveReceived(done, saveTo.location, saveTo.folderName);
		return;
	}
	if (transfer?.cancelling) {
		recordIncoming(transfer, 'cancelled', CANCELLED_BY_YOU);
		return closeIncoming(id);
	}
	if (!transfer || isOver(transfer)) return;
	if (reason === 'expired') {
		recordIncoming(transfer, 'expired');
		closeIncoming(id);
		if (!transfer.batchId) notifyExpired(transfer.offer.sender.name, transfer.offer.file.name);
		return;
	}
	const status = reason === 'cancelled' ? 'cancelled' : 'failed';
	const error = status === 'cancelled' ? CANCELLED_BY_SENDER : ENDED_UNEXPECTEDLY;
	incoming.update(id, { status, error });
	recordIncoming(transfer, status, error);
	closeAutomatic(id);
}
async function addAutomatic(transfer: IncomingTransfer, location: string, folderName?: string) {
	const { sender, id } = transfer.offer;
	const title = receivedFiles.get(id)?.track.title;
	const { outcome } = await saveReceived(transfer, location, folderName, undefined, true);
	if (outcome === 'imported') notifyAdded(sender.name, sender.id, `“${title}”`);
}

export async function acceptIncoming(id: string, location = INTERNAL_LOCATION) {
	const transfer = incoming.find(id);
	if (transfer?.status !== 'pending' || transfer.batchId) return;
	incoming.update(id, { status: 'answering' });
	const folder = await folderAccess(location);
	if (incoming.find(id)?.status !== 'answering') return; // it ended meanwhile
	const saveTo = folder ? { location, folderName: folder.name } : undefined;
	incoming.update(id, { status: 'pending', saveTo });
	if (saveTo) await answerOffer(id, true);
}
export async function answerOffer(id: string, accepted: boolean) {
	const transfer = incoming.find(id);
	if (transfer?.status !== 'pending') return;
	if (!accepted) {
		recordIncoming(transfer, 'declined');
		closeIncoming(id);
		return void (await respondToOffer(id, false));
	}
	incoming.update(id, { status: 'answering' });
	const reply = await respondToOffer(id, true);
	if (incoming.find(id)?.status !== 'answering') return; // it ended meanwhile; keep that reason
	if (reply.ok) {
		incoming.update(id, { status: 'accepted' });
		return startReceiving(transfer.offer, reply.iceServers);
	}
	incoming.update(id, { status: 'failed', error: reply.error });
	recordIncoming(transfer, 'failed', reply.error);
	if (!transfer.batchId) return closeAutomatic(id);
	closeIncoming(id);
	void cancelTransfer(id); // so the sender isn't left waiting for this file
	endIncomingBatch(transfer.batchId, 'failed', reply.error);
}
async function startReceiving(offer: TransferOffer, iceServers?: IceServer[]) {
	const id = offer.id;
	// Loaded before listening, so nothing is awaited between connecting and the start message.
	const { receiveStart, receiveChunks } = await preloadPeerManager();
	if (incoming.find(id)?.status !== 'accepted') return;
	const stale = () => peers.get(id) !== opening;
	let connected = false;
	const opening = openPeer(id, id, iceServers, async (conn) => {
		if (connected || conn.peer !== senderPeerId(id)) return conn.close();
		connected = true;

		const chunks: ArrayBuffer[] = [];
		let start: StartMessage;
		try {
			start = await receiveStart(conn, { transferId: id, size: offer.file.size }, async () => {});
			const { track, playlist } = start;
			const batchId = incoming.find(id)?.batchId;
			if (batchId && offer.batch) {
				const at = offer.batch.index;
				const batch = batchesIn.find(batchId);
				const listed = batch?.tracks && (batch.tracks[at - batch.start] ?? null);
				const expected = listedAs(track);
				if (
					listed !== undefined &&
					(listed?.title !== expected.title || listed?.artist !== expected.artist)
				) {
					if (stale()) return;
					return failIncoming(id, NOT_LISTED);
				}
				const known = { title: track.title, artist: track.artist };
				batchesIn.update(batchId, (b) => ({ known: setAt(b.known, at - b.start, known) }));
			}
			// Each start message says the batch is a playlist too, so the popup names it even if the
			// server didn't pass the playlist's name on with the offer.
			const name = playlist?.name;
			if (name && batchId) {
				batchesIn.update(batchId, (b) => (b.playlist || b.album ? {} : { playlist: name }));
			}
			let received = 0;
			const progress = createProgressThrottler(start.size, (bytes) =>
				incoming.update(id, { received: bytes })
			);
			try {
				await receiveChunks(conn, start, async (bytes) => {
					chunks.push(bytes);
					received += bytes.byteLength;
					progress.report(received);
				});
				progress.flush();
			} finally {
				progress.cancel();
			}
		} catch (error) {
			if (stale()) return;
			const mismatch = error instanceof Error && error.message === 'Checksum mismatch';
			return failIncoming(id, mismatch ? CORRUPTED : ENDED_UNEXPECTEDLY);
		}
		if (stale()) return;
		const current = incoming.find(id);
		if (!current?.batchId && !current?.automatic) {
			try {
				const existing = await (await import('./library')).findDuplicateTrack(start.track);
				const source = existing?.source;
				const linkedFolderId = source?.kind === 'linked-folder' ? source.folderId : undefined;
				const duplicate = existing && {
					title: existing.title,
					artist: existing.artist,
					linkedFolderId
				};
				if (duplicate) incoming.update(id, { duplicate });
			} catch {
				// Not knowing just means the popup doesn't ask; importing still won't overwrite it.
			}
		}
		if (stale()) return;
		receivedFiles.set(id, { ...start, audio: new Blob(chunks, { type: offer.file.type }) });
		const reply = await finishTransfer(id, 'completed');
		if (!reply.ok && !incoming.find(id)?.completed) failIncoming(id, reply.error);
	});
	if (!(await opening.catch(() => null))) failIncoming(id, NO_PEER_SERVER);
}
function failIncoming(id: string, error: string) {
	closePeer(id);
	receivedFiles.delete(id);
	const transfer = incoming.find(id);
	if (transfer && !isOver(transfer) && !transfer.completed) {
		incoming.update(id, { status: 'failed', error });
		recordIncoming(transfer, 'failed', error);
	}
	closeAutomatic(id);
	void finishTransfer(id, 'failed');
}
export function closeIncoming(id: string) {
	closePeer(id);
	receivedFiles.delete(id);
	incoming.remove(id);
}
export async function cancelIncoming(id: string) {
	const transfer = incoming.find(id);
	if (!transfer || transfer.cancelling || isOver(transfer)) return;
	if (transfer.completed) {
		recordIncoming(transfer, 'discarded');
		return closeIncoming(id);
	}
	incoming.update(id, { cancelling: true });
	const reply = await cancelTransfer(id);
	if (!incoming.find(id)?.cancelling) return; // peer:ended already closed it
	if (reply.ok) {
		recordIncoming(transfer, 'cancelled', CANCELLED_BY_YOU);
		return closeIncoming(id);
	}
	incoming.update(id, { cancelling: false });
	toast.error(`Couldn't cancel: ${reply.error}`);
}
async function folderAccess(location: string): Promise<{ name?: string } | null> {
	if (location === INTERNAL_LOCATION) return {};
	try {
		return { name: (await IFS.requestWriteAccess(location)).name };
	} catch (error) {
		toast.error(errorText(error, "Couldn't open that folder."));
		return null;
	}
}
export async function confirmIncoming(
	id: string,
	options: { location?: string; onDuplicate?: DuplicateChoice } = {}
) {
	const transfer = incoming.find(id);
	if (!transfer || !isReceived(transfer)) return;
	const { location = transfer.saveTo?.location ?? INTERNAL_LOCATION, onDuplicate } = options;
	const folder = await folderAccess(location);
	if (!folder || (location !== INTERNAL_LOCATION && !incoming.find(id))) return; // closed meanwhile

	const oldFolder = onDuplicate === 'replace' ? transfer.duplicate?.linkedFolderId : undefined;
	if (oldFolder) {
		if (!(await folderAccess(oldFolder))) return cancelIncoming(id);
		if (!incoming.find(id)) return; // closed meanwhile
	}
	await saveReceived(transfer, location, folder.name, transfer.duplicate ? onDuplicate : undefined);
}

async function saveReceived(
	transfer: IncomingTransfer,
	location: string,
	folderName?: string,
	onDuplicate?: DuplicateChoice,
	quiet = false
): Promise<{ outcome: Result; trackId?: string }> {
	const received = receivedFiles.get(transfer.offer.id);
	closeIncoming(transfer.offer.id);
	if (!received) {
		recordIncoming(transfer, 'failed', 'The file is no longer available.');
		return { outcome: 'failed' };
	}
	const { audio, track, album, artwork, playlist, playlistArtwork } = received;
	const notify = (show: () => void) => !quiet && show();
	const title = `"${track.title}"`;
	try {
		const { importTransferredTrack } = await import('./library');
		const file = new File([audio], track.fileName, { type: audio.type });
		const cover = artwork && new Blob([artwork.bytes], { type: artwork.type });
		const fromOwnDevice = !transfer.offer.friendId && !transfer.offer.sender.app;
		const imported = await importTransferredTrack(
			file,
			track,
			onDuplicate,
			location,
			cover,
			album,
			fromOwnDevice
		);
		const { result, id: trackId, oldFileKept } = imported;
		const recordAs = (outcome: Outcome, detail?: string) =>
			recordIncoming(transfer, outcome, detail, track, trackId);
		const where = folderName ? `Saved in “${folderName}”.` : undefined;
		const kept = oldFileKept ? 'The old file is still in its linked folder.' : undefined;
		if (result === 'already-exists') {
			recordAs(quiet ? 'discarded' : 'imported', 'Already in your library.');
			notify(() => toast.info(`${title} is already in your library.`));
		} else if (result === 'not-replaced') {
			const why = 'Maple may not delete the old file from its linked folder.';
			recordAs('discarded', `Not replaced: ${why}`);
			notify(() => toast.error(`Couldn't replace ${title}`, { description: why }));
		} else {
			const [text, message] = {
				imported: [undefined, `Added ${title} to your library.`],
				replaced: ['Replaced the copy in your library.', `Replaced ${title} in your library.`],
				'kept-both': ['Added as a second copy.', `Added another copy of ${title} to your library.`]
			}[result] as [string | undefined, string];
			const detail = [text, where, kept].filter(Boolean).join(' ') || undefined;
			recordAs('imported', detail);
			const description = [where, kept].filter(Boolean).join(' ') || undefined;
			notify(() => toast.success(message, { description }));
		}
		// One track sent from a playlist as a single offer: the playlist is made from it straight
		// away. This client sends such a track as a batch, but an older client sends a single offer.
		if (!transfer.batchId && playlist && trackId) {
			void addReceivedPlaylist(playlist, [trackId], playlistArtwork);
		}
		const skipped = result === 'already-exists' || result === 'not-replaced';
		return { outcome: skipped ? 'skipped' : 'imported', trackId };
	} catch (error) {
		const reason = errorText(error, 'Something went wrong.');
		recordIncoming(transfer, 'failed', `Couldn't add it to your library: ${reason}`, track);
		notify(() => toast.error(`Couldn't add ${title}: ${reason}`));
		return { outcome: 'failed' };
	}
}

async function addReceivedPlaylist(
	metadata: PlaylistMeta,
	trackIds: string[],
	artwork?: Artwork,
	quiet = false
): Promise<string | undefined> {
	const name = `“${metadata.name}”`;
	try {
		const { importTransferredPlaylist } = await import('./library');
		const cover = artwork && new Blob([artwork.bytes], { type: artwork.type });
		const id = await importTransferredPlaylist(metadata, trackIds, cover);
		const action = { label: 'Open', onClick: () => void openPlaylist(id) };
		if (!quiet) toast.success(`Added the playlist ${name} to your library.`, { action });
		return id;
	} catch (error) {
		const reason = errorText(error, 'Something went wrong.');
		const description = 'Its tracks are still in your library.';
		toast.error(`Couldn't make the playlist ${name}: ${reason}`, { description });
		return undefined;
	}
}
export function openPlaylist(id: string) {
	return goto(resolve('/playlists/playlist/[slug]', { slug: id }));
}

function endOutgoingBatch(status: BatchEnd, error?: string) {
	const batch = get(outgoingBatch);
	if (!batch || isBatchOver(batch)) return;
	outgoingBatch.set(null);
	if (batch.automatic) return;
	if (batch.status !== 'offered') return notifyBatchEnded(batch, status, error);
	toast.dismiss(batch.id);
	const description = capitalize(describeBatch(batch));
	if (status === 'failed') toast.error(error ?? ENDED_UNEXPECTEDLY, { description });
}
function showBatchSending(batch: OutgoingBatch) {
	if (batch.automatic) return;
	const { id, items, target, totalBytes: total } = batch;
	const progress = derived([outgoingBatch, outgoingOffers], ([now, offers]) => {
		if (now?.id !== id) return undefined;
		const current = offers.find((o) => o.transferId === now.transferId);
		const position = `Track ${Math.min(now.index + 1, items.length)} of ${items.length} · `;
		return measure(now.doneBytes + (current?.sent ?? 0), total, position);
	});
	const title = { before: `Sending ${describeBatch(batch)} to `, device: target.name };
	showProgress(id, title, progress, !!batch.cancelling, cancelOutgoingBatch);
}
function notifyBatchEnded(batch: OutgoingBatch, status: BatchEnd, error?: string) {
	const { id, sent, failed, unreadable, target } = batch;
	const what = describeBatch(batch);
	const list = (...parts: unknown[]) => parts.filter(Boolean).join(' · ');
	const unread = unreadable && `${unreadable} couldn't be read on this device`;
	const summary = list(sent && `${sent} sent`, failed && `${failed} failed`, unread);
	if (status !== 'done') {
		const description = list(capitalize(what), summary);
		const options = { ...ENDED_TOAST, id, description };
		if (status === 'cancelled') toast.info(error ?? CANCELLED_BY_YOU, options);
		else toast.error(error ?? ENDED_UNEXPECTEDLY, options);
		return;
	}
	const options = { ...ENDED_TOAST, id, description: failed || unreadable ? summary : undefined };
	const device = target.name;
	if (!sent) {
		const componentProps = { before: `Couldn't send ${what} to `, device };
		toast.error(DeviceMessage, { ...options, componentProps });
	} else {
		const componentProps = { before: `Sent ${what} to `, device };
		if (failed) toast.warning(DeviceMessage, { ...options, componentProps });
		else toast.success(DeviceMessage, { ...options, componentProps });
	}
}

// album metadata
function describeBatch(batch: OutgoingBatch): string {
	if (batch.album) return `the album “${batch.album.metadata.name}”`;
	if (batch.playlist) return `the playlist “${batch.playlist.metadata.name}”`;
	return `${batch.items.length} tracks`;
}
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
async function sendBatch(
	target: SendTarget,
	items: Item[],
	unreadable = 0,
	from: Collection = {},
	automatic = false
) {
	const fail = (error: string): TransferReply => ({ ok: false, error });
	const fewest = automatic || from.album || from.playlist ? 1 : 2;
	if (items.length < fewest || items.length > MAX_BATCH_TRACKS) {
		return fail(`Pick between ${fewest} and ${MAX_BATCH_TRACKS} tracks.`);
	}
	const current = get(outgoingBatch);
	if (current && !isBatchOver(current))
		return fail("Wait until the tracks you're sending now are done.");
	const id = uuidv4();
	const totalBytes = items.reduce((sum, i) => sum + i.file.size, 0);
	const counts = { index: 0, totalBytes, doneBytes: 0, sent: 0, failed: 0, unreadable };
	const { album, playlist } = from;
	const batch: OutgoingBatch = { id, target, items, status: 'offered', ...counts, album, playlist, automatic };
	outgoingBatch.set(batch);
	// Up before the offer goes out, so an answer that comes back quickly can take it down.
	const after = ` to accept ${describeBatch(batch)}`;
	if (!automatic) showWaiting(id, target.name, after, () => void cancelOutgoingBatch());
	const reply = await offerBatchItem(id);
	if (reply.ok || get(outgoingBatch)?.id !== id) return reply;
	outgoingBatch.set(null);
	toast.dismiss(id);
	return reply;
}
const cutListed = (text: string) => text.slice(0, 200);
function listedAs(song: Pick<Meta, 'title' | 'artist' | 'fileName'>): TransferBatchTrack {
	return {
		title: cutListed(song.title || song.fileName || ''),
		artist: cutListed(song.artist || '')
	};
}
async function offerBatchItem(batchId: string): Promise<TransferReply> {
	const batch = get(outgoingBatch);
	if (batch?.id !== batchId || isBatchOver(batch)) {
		return { ok: false, error: 'These tracks are no longer being sent.' };
	}
	const { items, index, album, playlist } = batch;
	const remainingBytes = batch.totalBytes - batch.doneBytes;
	const list = ({ song, file }: Item) => ({ ...listedAs(song), file });
	const details: TransferBatch = { id: batchId, index, count: items.length, remainingBytes };
	if (index === 0) details.tracks = items.map(list);
	if (album) {
		details.album = album.metadata.name;
		details.albumArtist = cutListed(album.metadata.artist || '');
	} else if (playlist) details.playlist = playlist.metadata.name;
	const lighter = playlist && batch.sent > 0 ? { metadata: playlist.metadata } : playlist;
	const reply = await sendOffer(batch.target, items[index], details, { album, playlist: lighter });
	if (!reply.ok) return reply;
	const now = get(outgoingBatch);
	if (now?.id !== batchId || isBatchOver(now)) void cancelOutgoing(reply.transferId);
	else updateOutgoingBatch(batchId, { transferId: reply.transferId });
	return reply;
}
function outgoingItemEnded(offer: OutgoingOffer, reason: Reason) {
	removeOutgoing(offer.transferId);
	const batch = get(outgoingBatch);
	if (!batch || batch.id !== offer.batchId || batch.transferId !== offer.transferId) return;
	if (isBatchOver(batch)) return;
	if (batch.status === 'offered') {
		outgoingBatch.set(null);
		if (batch.cancelling || batch.automatic) return toast.dismiss(batch.id);
		const what = describeBatch(batch);
		const retry = () => void retryBatch(batch);
		const names = [what, what, capitalize(what)] as const;
		return notifyUnanswered(batch.id, batch.target.name, names, reason, retry);
	}
	if (reason === 'completed' || (reason === 'failed' && !batch.cancelling)) {
		nextBatchItem(batch, reason === 'completed');
	} else if (reason === 'cancelled' || batch.cancelling) {
		endOutgoingBatch('cancelled', batch.cancelling ? CANCELLED_BY_YOU : CANCELLED_BY_RECEIVER);
	} else {
		endOutgoingBatch('failed', ENDED_UNEXPECTEDLY);
	}
}
function nextBatchItem(batch: OutgoingBatch, sent: boolean) {
	const { index, items } = batch;
	const doneBytes = batch.doneBytes + items[index].file.size;
	const counts = { sent: batch.sent + (sent ? 1 : 0), failed: batch.failed + (sent ? 0 : 1) };
	const finished = { ...batch, ...counts, doneBytes, transferId: undefined };
	if (batch.cancelling) {
		outgoingBatch.set(finished);
		return endOutgoingBatch('cancelled', CANCELLED_BY_YOU);
	}
	if (index + 1 >= items.length) {
		outgoingBatch.set(finished);
		return endOutgoingBatch('done');
	}
	outgoingBatch.set({ ...finished, index: index + 1 });
	void offerBatchItem(batch.id).then((r) => r.ok || endOutgoingBatch('failed', r.error));
}
async function retryBatch(batch: OutgoingBatch) {
	const reply = await sendBatch(batch.target, batch.items, batch.unreadable, batch);
	if (!reply.ok) toast.error(reply.error);
}
async function cancelOutgoingBatch() {
	const batch = get(outgoingBatch);
	if (!batch || isBatchOver(batch) || batch.cancelling) return;
	const stop = ({ status, id }: OutgoingBatch) => {
		if (status !== 'offered') return endOutgoingBatch('cancelled', CANCELLED_BY_YOU);
		outgoingBatch.set(null);
		toast.dismiss(id);
	};
	const id = batch.transferId;
	if (!id) return stop(batch); // between files, or the first offer is on its way
	const refresh = (cancelling: boolean) => {
		updateOutgoingBatch(batch.id, { cancelling });
		const now = get(outgoingBatch);
		if (now?.id === batch.id && now.status === 'sending') showBatchSending(now);
	};
	refresh(true);
	await cancelOutgoing(id);
	const now = get(outgoingBatch);
	if (now?.id !== batch.id || !now.cancelling || now.transferId !== id) return;
	const offer = outgoing.find(id);
	if (!offer) stop(now);
	else if (!offer.cancelling) refresh(false);
}

function clearNextFileTimer(batchId: string) {
	clearTimeout(nextFileTimers.get(batchId));
	nextFileTimers.delete(batchId);
}
function waitForNextFile(batchId: string) {
	clearNextFileTimer(batchId);
	const batch = batchesIn.find(batchId);
	if (batch?.status !== 'receiving' || batch.settled >= batch.count) return;
	const timer = setTimeout(() => {
		nextFileTimers.delete(batchId);
		const now = batchesIn.find(batchId);
		const stalled = now?.status === 'receiving' && !now.transferId;
		if (stalled) endIncomingBatch(batchId, 'failed', STOPPED_SENDING);
	}, NEXT_FILE_TIMEOUT_MS);
	nextFileTimers.set(batchId, timer);
}
function endIncomingBatch(id: string, status: BatchEnd, error?: string) {
	const batch = batchesIn.find(id);
	if (!batch || isBatchOver(batch)) return;
	clearNextFileTimer(id);
	batchesIn.update(id, { status, error, transferId: undefined, cancelling: false });
	if (batch.automatic) {
		batchesIn.remove(id);
		const { sender, imported, skipped, failed } = batch;
		const rest = [skipped && `${skipped} already there`, failed && `${failed} failed`].filter(Boolean);
		if (imported) notifyAdded(sender.name, sender.id, countTracks(imported), rest.join(' · ') || undefined);
	}
	void finishIncomingPlaylist(id);
}

type PlaylistIn = Partial<Sent<PlaylistMeta>> & { saving: number; trackIds: string[] };
const incomingPlaylists = new Map<string, PlaylistIn>();
async function finishIncomingPlaylist(batchId: string) {
	const entry = incomingPlaylists.get(batchId);
	if (!entry || entry.saving > 0) return;
	const batch = batchesIn.find(batchId);
	if (batch && !isBatchOver(batch)) return;
	incomingPlaylists.delete(batchId);
	const trackIds = entry.trackIds.filter(Boolean);
	if (!entry.metadata || !trackIds.length) return;
	// The batch's popup says it was made, if it's still open; otherwise a notice does.
	const quiet = !!batchesIn.find(batchId);
	const playlistId = await addReceivedPlaylist(entry.metadata, trackIds, entry.artwork, quiet);
	if (playlistId) batchesIn.update(batchId, { playlistId });
}
async function receiveAutomatic(offer: TransferOffer) {
	const location = UserSettings.preferences.transferLocation;
	const { id, batch } = offer;
	if (!batch) {
		incoming.add({ offer, status: 'pending', received: 0, automatic: true });
		await acceptIncoming(id, location);
		if (incoming.find(id)?.status === 'pending') incoming.update(id, { automatic: false });
		return;
	}
	const isNew = !batchesIn.find(batch.id);
	receiveBatchOffer(offer, batch);
	if (!isNew) return;
	batchesIn.update(batch.id, { automatic: true });
	await acceptBatch(batch.id, { location });
	if (batchesIn.find(batch.id)?.status === 'pending') batchesIn.update(batch.id, { automatic: false });
}
function notifyAdded(device: string, senderId: string, what: string, description?: string) {
	const componentProps = { device, after: ` added ${what} to your library` };
	const options = { id: `added-${senderId}`, duration: NOTICE_MS, componentProps, description };
	toast.success(DeviceMessage, options);
}
function closeAutomatic(id: string) {
	const transfer = incoming.find(id);
	if (transfer?.automatic && !transfer.batchId && isOver(transfer)) closeIncoming(id);
}
function receiveBatchOffer(offer: TransferOffer, info: TransferBatch) {
	const transfer: IncomingTransfer = { offer, status: 'pending', received: 0, batchId: info.id };
	const batch = batchesIn.find(info.id);
	if (!batch) {
		const counts = { settled: 0, doneBytes: 0, imported: 0, skipped: 0, failed: 0 };
		const place = { known: [], start: info.index, position: 0, transferId: offer.id, results: [] };
		const save = { location: INTERNAL_LOCATION, onDuplicate: 'skip' as const };
		const list = { count: info.count - info.index, tracks: info.tracks?.slice(info.index) };
		const named = {
			album: info.album,
			albumArtist: info.albumArtist,
			playlist: info.playlist,
			status: 'pending' as const
		};
		const base = { id: info.id, sender: offer.sender, size: info.remainingBytes };
		batchesIn.add({ ...base, ...list, ...named, ...place, ...save, ...counts });
		return incoming.add(transfer);
	}
	const listed = batch.tracks?.[info.index - batch.start]?.file;
	const { name, size, type } = offer.file;
	const unlisted =
		!!batch.tracks && (listed?.name !== name || listed?.size !== size || listed?.type !== type);
	const busy = batch.status !== 'receiving' || batch.transferId || batch.cancelling;
	if (batch.sender.id !== offer.sender.id || busy || unlisted) {
		return void respondToOffer(offer.id, false); // this stops the sender too
	}
	clearNextFileTimer(batch.id);
	batchesIn.update(batch.id, { transferId: offer.id, position: info.index - batch.start });
	incoming.add(transfer);
	void answerOffer(offer.id, true);
}
export async function acceptBatch(
	id: string,
	options: { location?: string; onDuplicate?: BatchDuplicateChoice } = {}
) {
	const { location = INTERNAL_LOCATION, onDuplicate = 'skip' } = options;
	const batch = batchesIn.find(id);
	if (batch?.status !== 'pending' || !batch.transferId) return;
	batchesIn.update(id, { status: 'answering' });
	const folder = await folderAccess(location);
	const back = (b: IncomingBatch) => (b.status === 'answering' ? 'pending' : b.status);
	if (!folder) return batchesIn.update(id, (b) => ({ status: back(b) }));
	if (onDuplicate === 'replace' && batch.tracks) await requestReplaceAccess(batch.tracks);
	const now = batchesIn.find(id);
	if (now?.status !== 'answering' || !now.transferId) return; // ended meanwhile
	batchesIn.update(id, { status: 'receiving', location, folderName: folder.name, onDuplicate });
	await answerOffer(now.transferId, true);
}
async function requestReplaceAccess(tracks: TransferBatchTrack[]) {
	try {
		const { linkedFoldersToReplace } = await import('./library');
		for (const folderId of await linkedFoldersToReplace(tracks)) {
			await IFS.requestWriteAccess(folderId).catch(() => {});
		}
	} catch (error) {
		console.error("Couldn't ask for access to the linked folders:", error);
	}
}
export async function declineBatch(id: string) {
	const batch = batchesIn.find(id);
	if (batch?.status !== 'pending' || !batch.transferId) return;
	batchesIn.remove(id);
	await answerOffer(batch.transferId, false);
}
function incomingItemEnded(batchId: string, id: string, reason: Reason) {
	const batch = batchesIn.find(batchId);
	const transfer = incoming.find(id);
	if (!batch || batch.transferId !== id || isBatchOver(batch)) return closeIncoming(id);
	if (batch.status === 'pending' || batch.status === 'answering') {
		closeIncoming(id);
		if (reason === 'cancelled') return endIncomingBatch(batchId, 'cancelled', CANCELLED_BY_SENDER);
		if (reason !== 'expired') return endIncomingBatch(batchId, 'failed', ENDED_UNEXPECTEDLY);
		batchesIn.remove(batchId);
		return notifyExpired(batch.sender.name, countTracks(batch.count));
	}
	const bytes = transfer?.offer.file.size ?? 0;
	const settle = (b: IncomingBatch) => ({ settled: b.settled + 1, doneBytes: b.doneBytes + bytes });
	batchesIn.update(batchId, (b) => ({ ...settle(b), transferId: undefined }));
	if (transfer && isReceived(transfer)) {
		void addBatchItem(batchId, transfer, batch.position);
	} else {
		closeIncoming(id);
		if (reason === 'cancelled') {
			const error = batch.cancelling ? CANCELLED_BY_YOU : CANCELLED_BY_SENDER;
			return endIncomingBatch(batchId, 'cancelled', error);
		}
		if (reason !== 'completed' && reason !== 'failed') {
			return endIncomingBatch(batchId, 'failed', ENDED_UNEXPECTEDLY);
		}
		countBatchResult(batchId, 'failed', batch.position); // the sender goes on with the next
	}
	waitForNextFile(batchId);
}
async function addBatchItem(batchId: string, transfer: IncomingTransfer, at: number) {
	const batch = batchesIn.find(batchId);
	if (!batch) return closeIncoming(transfer.offer.id);
	const onDuplicate = batch.onDuplicate === 'skip' ? undefined : batch.onDuplicate;
	// Note the playlist's details and which tracks it gets, for finishIncomingPlaylist.
	const received = receivedFiles.get(transfer.offer.id);
	let entry = incomingPlaylists.get(batchId);
	if (!entry) incomingPlaylists.set(batchId, (entry = { saving: 0, trackIds: [] }));
	if (received?.playlist) entry.metadata = received.playlist;
	else if (!entry.metadata && batch.playlist) {
		entry.metadata = { name: batch.playlist, description: '' };
	}
	entry.artwork ??= received?.playlistArtwork;
	entry.saving++;
	const saved = await saveReceived(transfer, batch.location, batch.folderName, onDuplicate, true);
	entry.saving--;
	if (saved.trackId) entry.trackIds[at] = saved.trackId;
	countBatchResult(batchId, saved.outcome, at);
	void finishIncomingPlaylist(batchId);
}
function countBatchResult(batchId: string, result: Result, at: number) {
	const count = (b: IncomingBatch) => ({ [result]: b[result] + 1 });
	batchesIn.update(batchId, (b) => ({ ...count(b), results: setAt(b.results, at, result) }));
	const b = batchesIn.find(batchId);
	const all = !!b && b.imported + b.skipped + b.failed >= b.count;
	if (b?.status === 'receiving' && all) endIncomingBatch(batchId, 'done');
}
export async function cancelIncomingBatch(id: string) {
	const batch = batchesIn.find(id);
	if (batch?.status !== 'receiving' || batch.cancelling) return;
	const current = batch.transferId;
	if (!current) return endIncomingBatch(id, 'cancelled', CANCELLED_BY_YOU);
	batchesIn.update(id, { cancelling: true });
	await cancelIncoming(current);
	const now = batchesIn.find(id);
	if (!now?.cancelling || now.transferId !== current) return;
	const transfer = incoming.find(current);
	if (!transfer) endIncomingBatch(id, 'cancelled', CANCELLED_BY_YOU);
	else if (!transfer.cancelling) batchesIn.update(id, { cancelling: false });
}
export function closeIncomingBatch(id: string) {
	const batch = batchesIn.find(id);
	if (batch && isBatchOver(batch)) batchesIn.remove(id);
}

export const countTracks = (count: number) => `${count} ${count === 1 ? 'track' : 'tracks'}`;

export function formatSize(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

type Requests = 'peer:offer' | 'peer:respond' | 'peer:cancel' | 'peer:finish';
type ReplyTo<E extends Requests> = Parameters<Parameters<PeerClientEvents[E]>[1]>[0];
async function request<E extends Requests>(
	event: E,
	payload: Parameters<PeerClientEvents[E]>[0]
): Promise<ReplyTo<E> | typeof OFFLINE | typeof NO_REPLY> {
	if (!socket?.connected) return OFFLINE;
	const timed = socket.timeout(OFFER_TIMEOUT_MS) as unknown as {
		emitWithAck(...args: unknown[]): Promise<ReplyTo<E>>;
	};
	return timed.emitWithAck(event, payload).catch(() => NO_REPLY);
}
const cancelTransfer = (transferId: string) => request('peer:cancel', { transferId });
const finishTransfer = (transferId: string, outcome: 'completed' | 'failed') =>
	request('peer:finish', { transferId, outcome });
const respondToOffer = (transferId: string, accepted: boolean) =>
	request('peer:respond', { transferId, accepted });

function cleanTrackMetadata(song: Meta): Meta {
	const clean: Meta = {
		id: song.id,
		title: song.title,
		artist: song.artist,
		album: song.album,
		year: song.year,
		fileName: song.fileName,
		duration: song.duration,
		trackNumber: song.trackNumber,
		disk: song.disk,
		ext: song.ext
	};
	if (song.genre !== undefined) clean.genre = song.genre;
	if (song.artists !== undefined) clean.artists = [...song.artists];
	if (song.albumArtist !== undefined) clean.albumArtist = song.albumArtist;
	if (song.lyrics !== undefined) {
		clean.lyrics = song.lyrics.map((line) =>
			line.time !== undefined ? { text: line.text, time: line.time } : { text: line.text }
		);
	}
	return clean;
}

async function sendOffer(target: SendTarget, item: Item, batch?: TransferBatch, from?: Collection) {
	warmPeerManager();
	const song = cleanTrackMetadata(item.song);
	const { file, data, label } = item;
	const to = target.friend ? { friendId: target.id } : { targetDeviceId: target.id };
	const payload = { ...to, file, ...(batch && { batch }) };
	const reply = await request('peer:offer', payload);
	if (!reply.ok) return reply;
	const { transferId } = reply;
	const { album, playlist } = from ?? {};
	const base = { transferId, target, file, data, song, label, sent: 0, batchId: batch?.id };
	outgoing.add({ ...base, album, playlist, status: 'pending' });
	const cancel = () => void cancelOutgoing(transferId);
	if (!batch) showWaiting(transferId, target.name, ` to accept "${label}"`, cancel);
	return reply;
}
async function cancelOutgoing(transferId: string) {
	const offer = outgoing.find(transferId);
	if (!offer || offer.cancelling || isOver(offer)) return;
	if (offer.completed) return removeOutgoing(transferId); // nothing left to cancel
	const refresh = (cancelling: boolean) => {
		outgoing.update(transferId, { cancelling });
		const now = outgoing.find(transferId);
		if (now?.status === 'accepted' && !now.batchId) showSending(now);
	};
	refresh(true);
	const reply = await cancelTransfer(transferId);
	if (!outgoing.find(transferId)?.cancelling) return; // peer:ended already removed it
	if (reply.ok) {
		recordOutgoing(offer, 'cancelled', CANCELLED_BY_YOU);
		removeOutgoing(transferId);
		return toast.dismiss(transferId);
	}
	refresh(false);
	toast.error(`Couldn't cancel: ${reply.error}`);
}

type ManifestTrack = { id: string; title: string; artist: string };
let manifestCache: { value: ManifestTrack[] | null } | null = null;
let manifestPending: Promise<ManifestTrack[] | null> | null = null;
let manifestVersion = 0;

function invalidateManifestCache() {
	manifestVersion++;
	manifestCache = null;
	manifestPending = null;
}

function utf8ByteLength(str: string): number {
	let bytes = 0;
	for (let i = 0; i < str.length; i++) {
		const code = str.charCodeAt(i);
		if (code < 0x80) bytes += 1;
		else if (code < 0x800) bytes += 2;
		else if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
			const next = str.charCodeAt(i + 1);
			if (next >= 0xdc00 && next <= 0xdfff) {
				bytes += 4;
				i++;
			} else {
				bytes += 3;
			}
		} else {
			bytes += 3;
		}
	}
	return bytes;
}

// create the manifest for this device
async function ownManifest(): Promise<ManifestTrack[] | null> {
	if (manifestCache !== null) return manifestCache.value;
	if (manifestPending) return manifestPending;
	const version = manifestVersion;
	const pending = (async () => {
		const all = await OPFS.get().tracks();
		const tracks: ManifestTrack[] = new Array(all.length);
		let bytes = 2; // "[]"
		for (let i = 0; i < all.length; i++) {
			const { id, title, artist } = all[i];
			const entry = { id, title, artist };
			bytes += (i > 0 ? 1 : 0) + utf8ByteLength(JSON.stringify(entry));
			if (bytes > MAX_MANIFEST_BYTES) {
				if (manifestVersion === version) manifestCache = { value: null };
				return null;
			}
			tracks[i] = entry;
		}
		if (manifestVersion === version) manifestCache = { value: tracks };
		return tracks;
	})().finally(() => {
		if (manifestPending === pending) manifestPending = null;
	});
	manifestPending = pending;
	return pending;
}

// findDuplicate from library.ts
const trackKey = (t: { title: string; artist: string }) => `${t.title}\0${t.artist}`;

export async function planSync(deviceId: string) {
	if (!socket?.connected) return OFFLINE;
	const reply: ManifestReply = await socket
		.timeout(MANIFEST_TIMEOUT_MS)
		.emitWithAck('peer:manifest', { targetDeviceId: deviceId })
		.catch(() => NO_REPLY);
	if (!reply.ok) return reply;
	// get the ids and keys of the tracks in the manifest
	const ids = new Set(reply.tracks.map((t) => t.id));
	const keys = new Set(reply.tracks.map(trackKey));
	// find the tracks that are missing or duplicated
	const missing: Song[] = [];
	const duplicates: Song[] = [];
	for (const song of await OPFS.get().tracks()) {
		if (!ids.has(song.id)) (keys.has(trackKey(song)) ? duplicates : missing).push(song);
	}
	// return the missing and duplicated tracks
	return { ok: true as const, missing, duplicates };
}

async function mapLimited<T, R>(list: T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
	const results = new Array<R>(list.length);
	let next = 0;
	const run = async () => {
		while (next < list.length) {
			const at = next++;
			results[at] = await work(list[at]);
		}
	};
	await Promise.all(Array.from({ length: Math.min(limit, list.length) }, run));
	return results;
}

export async function sendSync(
	target: SendTarget,
	songs: Song[],
	from?: Collection,
	automatic = false
) {
	warmPeerManager();
	if (!automatic && get(outgoingBatch)?.automatic) await cancelOutgoingBatch();
	// get the tracks to send
	const { openTrackFile } = await import('./library');
	const picked = songs.slice(0, MAX_BATCH_TRACKS);
	// open the files
	const files = await mapLimited(picked, OPEN_FILES_LIMIT, (s) => openTrackFile(s).catch(() => undefined));
	// create the items to send
	const items = picked.flatMap((song, i): Item[] => {
		const data = files[i];
		if (!data) return [];
		const name = song.fileName || `${song.title}.${song.ext}`;
		return [{ song, label: song.title, data, file: { name, size: data.size, type: data.type } }];
	});
	// if no items, return an error
	if (!items.length) return { ok: false, error: "Couldn't read these tracks." };

	// One track goes as a single offer, unless it belongs to an album or a playlist. Those go as a
	// batch even with one track.
	if (items.length === 1 && !automatic && !from?.album && !from?.playlist) {
		return sendOffer(target, items[0], undefined, from);
	}
	return sendBatch(target, items, picked.length - items.length, from, automatic);
}
