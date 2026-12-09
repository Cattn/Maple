import { derived, writable, get, type Readable } from 'svelte/store';
import { toast } from 'svelte-sonner';
import { v4 as uuidv4, validate as isUuid } from 'uuid';

import type { DeviceType, OwnDevice, PeerClientEvents, TransferBatch } from '$shared/types/peer';
import type { TransferBatchTrack, TransferEnded, TransferFile } from '$shared/types/peer';
import type { TransferOffer, TransferReply, ManifestReply } from '$shared/types/peer';

import type { DataConnection, Peer } from 'peerjs';
import {
	MAX_ARTWORK_BYTES,
	MAX_PLAYLIST_DESCRIPTION,
	type Album,
	type MapleSocket,
	type Playlist,
	type Song,
	type TransferredAlbumMetadata,
	type TransferredArtwork,
	type TransferredPlaylistMetadata,
	type TransferredTrackMetadata as Meta
} from './types';
import type { DuplicateChoice } from './library';
import { PEER_SERVER } from './api/server';
import DeviceMessage from './components/DeviceMessage.svelte';
import SendProgress from './components/SendProgress.svelte';
import { browser } from '$app/env';
import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { IFS } from './ifs';
import { OPFS } from './opfs';
import { onlineFriends } from './store';
import { INTERNAL_LOCATION } from './preferences/usersettings';
import { recordTransfer, type FinishedTransfer, type TransferOutcome } from './transferHistory';

// Transfers between this account's devices. Each file is its own transfer: offered through the
// server, then sent over a PeerJS connection. A batch sends several files one after another and
// the receiver answers once for all of them.

const OFFER_TIMEOUT_MS = 10_000;
const NEXT_FILE_TIMEOUT_MS = 30_000; // a receiver stops waiting for a batch's next file
const MANIFEST_TIMEOUT_MS = 15_000;
const MAX_MANIFEST_BYTES = 950_000; // 950 KB, as 1MB is the max
export const MAX_BATCH_TRACKS = 500;
const NOTICE_MS = 5_000;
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
const DEVICE_ID_KEY = 'maple-transfer-device-id';
const NAME_KEY = 'maple-device-custom-name';
const MAX_NAME = 40;
const REGISTER_DELAY_MS = 2_000;

type Reason = TransferEnded['reason'];
type Retry = () => void;
type Ended = 'cancelled' | 'failed';
type BatchEnd = 'done' | Ended;
type Result = 'imported' | 'skipped' | 'failed';
type Flags = { completed?: boolean; cancelling?: boolean; batchId?: string; error?: string };
type Duplicate = { duplicate?: { title: string; artist: string; linked: boolean } };
type InBase = { offer: TransferOffer; status: 'pending' | 'answering' | 'accepted' | Ended };
// Where a single track goes once it has arrived, picked when it was accepted.
type SaveTo = { saveTo?: { location: string; folderName?: string } };
export type IncomingTransfer = Flags & Duplicate & InBase & SaveTo & { received: number };
export type SendTarget = OwnDevice & { friend?: boolean };
type OutBase = { transferId: string; target: SendTarget; file: TransferFile; data: Blob };
type OutState = { status: 'pending' | 'accepted' | Ended; label: string; sent: number };
export type OutgoingOffer = Flags & OutBase & OutState & { track: Meta } & TracksCollection;
export type BatchDuplicateChoice = DuplicateChoice | 'skip';
export type OutgoingBatchItem = { song: Song; label: string; file: TransferFile; data: Blob };
type BatchFlags = { transferId?: string; cancelling?: boolean; error?: string };
type OutBatchBase = { id: string; target: SendTarget; items: OutgoingBatchItem[]; index: number };
type OutBatchCounts = { doneBytes: number; sent: number; failed: number; unreadable: number };
type OutBatchState = { status: 'offered' | 'sending' | BatchEnd; results: ('sent' | 'failed')[] };
type OutBatchAlbum = TracksCollection; // set when the batch is an album's or a playlist's tracks
export type OutgoingBatch = BatchFlags &
	OutBatchBase &
	OutBatchCounts &
	OutBatchState &
	OutBatchAlbum;
type Known = (Pick<TransferBatchTrack, 'title' | 'artist'> | undefined)[];
type InBatchBase = { id: string; sender: OwnDevice; count: number; size: number; known: Known };
type InBatchList = { tracks?: TransferBatch['tracks']; start: number; position: number };
type InBatchSave = { location: string; folderName?: string; onDuplicate: BatchDuplicateChoice };
type InBatchCounts = { settled: number; doneBytes: number; imported: number; skipped: number };
type InBatchStatus = 'pending' | 'answering' | 'receiving' | BatchEnd;
type InBatchState = { status: InBatchStatus; failed: number; results: Result[] };
type InBatchMore = InBatchSave & InBatchCounts & InBatchState;
// The album's or playlist's name, when the batch is its tracks, and the playlist made from it.
type InBatchAlbum = { album?: string; playlist?: string; playlistId?: string };
export type IncomingBatch = BatchFlags & InBatchBase & InBatchList & InBatchMore & InBatchAlbum;

export const devices = writable<OwnDevice[]>([]);
export const selfId = writable('');
export const incomingTransfers = writable<IncomingTransfer[]>([]);
export const outgoingOffers = writable<OutgoingOffer[]>([]);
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
	await IFS.requestReadAccess(toSend.songs.map((s) => s.source)).catch(() => {});
	tracksToSend.set(toSend);
}
export const outgoingBatch = writable<OutgoingBatch | null>(null);
export const incomingBatches = writable<IncomingBatch[]>([]);

/**
 * An album sent with its tracks: its metadata and cover go in each track's start message, so
 * the receiver files every track under the same album, with the same cover.
 */
export type AlbumToSend = { metadata: TransferredAlbumMetadata; artwork?: TransferredArtwork };

/**
 * What's sent of an album along with its tracks. Its cover is left out if it can't be read or
 * is too big to send; the receiver then uses the one in each track's file.
 */
export async function albumToSend(album: Album): Promise<AlbumToSend> {
	const metadata: TransferredAlbumMetadata = {
		// The receiver files the album under the same ID (it only accepts a UUID).
		...(isUuid(album.id) ? { id: album.id } : {}),
		name: album.name,
		artist: album.artist,
		year: album.year,
		...(album.genre ? { genre: album.genre } : {})
	};
	const artwork = await artworkToSend(album.image);
	return artwork ? { metadata, artwork } : { metadata };
}

/**
 * A playlist sent with its tracks: its details and cover go in the start messages, so the
 * receiver can make the same playlist from the tracks once they've arrived.
 */
export type PlaylistToSend = {
	metadata: TransferredPlaylistMetadata;
	artwork?: TransferredArtwork;
};

/** What's sent of a playlist along with its tracks (see albumToSend for the cover). */
export async function playlistToSend(playlist: Playlist): Promise<PlaylistToSend> {
	const metadata: TransferredPlaylistMetadata = {
		name: (playlist.name?.trim() || 'Untitled playlist').slice(0, 255),
		description: (playlist.description ?? '').slice(0, MAX_PLAYLIST_DESCRIPTION),
		...(playlist.createdAt ? { createdAt: playlist.createdAt } : {}),
		...(playlist.modifiedAt ? { modifiedAt: playlist.modifiedAt } : {})
	};
	const artwork = await artworkToSend(playlist.image);
	return artwork ? { metadata, artwork } : { metadata };
}

/** The album or playlist a track is sent as part of, if any. */
export type TracksCollection = { album?: AlbumToSend; playlist?: PlaylistToSend };

/** A cover to send, or nothing if it can't be read or is too big to send. */
async function artworkToSend(image?: string | Blob): Promise<TransferredArtwork | undefined> {
	try {
		const cover =
			image instanceof Blob
				? image
				: image
					? await (await OPFS.get().image(image)).blob()
					: undefined;
		if (cover && cover.size > 0 && cover.size <= MAX_ARTWORK_BYTES) {
			return { bytes: await cover.arrayBuffer(), type: await imageType(cover) };
		}
	} catch {
		// Sent without it.
	}
	return undefined;
}

/** A cover's MIME type. Covers saved in OPFS don't keep theirs, so it's read from the bytes. */
async function imageType(image: Blob): Promise<string> {
	if (image.type.startsWith('image/')) return image.type;
	const b = new Uint8Array(await image.slice(0, 12).arrayBuffer());
	if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
	if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
	if (b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46) return 'image/gif';
	if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57) {
		return 'image/webp';
	}
	return '';
}

let socket: MapleSocket | null = null;
let trackCount: number | undefined;
let registerTimer: ReturnType<typeof setTimeout> | undefined;
const peers = new Map<string, Promise<Peer>>();
const recorded = new Set<string>(); // so a transfer that ends two ways at once is listed once
type Received = {
	audio: Blob;
	track: Meta;
	album?: TransferredAlbumMetadata;
	artwork?: TransferredArtwork;
	playlist?: TransferredPlaylistMetadata;
	playlistArtwork?: TransferredArtwork;
};
const receivedFiles = new Map<string, Received>();
const nextFileTimers = new Map<string, ReturnType<typeof setTimeout>>();
const findIn = (id: string) => get(incomingTransfers).find((t) => t.offer.id === id);
const findOut = (id: string) => get(outgoingOffers).find((o) => o.transferId === id);
const findBatchIn = (id: string) => get(incomingBatches).find((b) => b.id === id);
const errorText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);
const setAt = <T>(list: T[], at: number, value: T) => Object.assign([...list], { [at]: value });
function updateIncoming(id: string, change: (t: IncomingTransfer) => IncomingTransfer) {
	incomingTransfers.update((list) => list.map((t) => (t.offer.id === id ? change(t) : t)));
}
function updateOutgoing(id: string, change: (o: OutgoingOffer) => OutgoingOffer) {
	outgoingOffers.update((list) => list.map((o) => (o.transferId === id ? change(o) : o)));
}
function updateOutgoingBatch(id: string, change: (b: OutgoingBatch) => OutgoingBatch) {
	outgoingBatch.update((b) => (b?.id === id ? change(b) : b));
}
function updateIncomingBatch(id: string, change: (b: IncomingBatch) => IncomingBatch) {
	incomingBatches.update((list) => list.map((b) => (b.id === id ? change(b) : b)));
}
function record(entry: Omit<FinishedTransfer, 'endedAt'>) {
	if (recorded.has(entry.id)) return;
	recorded.add(entry.id);
	recordTransfer({ ...entry, endedAt: Date.now() });
}
type Outcome = [outcome: TransferOutcome, detail?: string];
function recordOutgoing(o: OutgoingOffer, ...[outcome, detail]: Outcome) {
	const base = { id: o.transferId, title: o.label, artist: o.track.artist || undefined };
	const info = { size: o.file.size, peer: o.target.name, outcome, detail, batch: o.batchId };
	record({ ...base, ...info, ...batchOut(o), direction: 'out' });
}
type BatchOf = Pick<FinishedTransfer, 'batchName' | 'batchKind'>;
/**
 * The album's or playlist's name, and which it is, when the file is one of a batch of it (for
 * the Transfers tab). If it's both, it's shown as the album, as in the transfer popup.
 */
function batchOf(album?: string, playlist?: string): BatchOf {
	if (album !== undefined) return { batchName: album, batchKind: 'album' };
	if (playlist !== undefined) return { batchName: playlist, batchKind: 'playlist' };
	return {};
}
function batchOut(o: OutgoingOffer) {
	return o.batchId ? batchOf(o.album?.metadata.name, o.playlist?.metadata.name) : {};
}
function batchIn(t: IncomingTransfer) {
	const batch = t.batchId ? findBatchIn(t.batchId) : undefined;
	return batchOf(batch?.album, batch?.playlist);
}
function recordIncoming(t: IncomingTransfer, ...[outcome, detail, track]: [...Outcome, Meta?]) {
	const { id, file, sender } = t.offer;
	const base = { id, title: track?.title || file.name, artist: track?.artist || undefined };
	const info = { size: file.size, peer: sender.name, outcome, detail, batch: t.batchId };
	record({ ...base, ...info, ...batchIn(t), direction: 'in' });
}
function openPeer(transferId: string): Promise<Peer> {
	const opening = (async () => {
		if (!browser) throw new Error('Peers can only be opened in the browser.');
		// peerjs needs browser APIs and breaks server rendering, so it loads only when needed.
		const peer = (await import('./peerManager')).createPeer(PEER_SERVER);
		await new Promise<void>((resolve, reject) => {
			peer.once('open', () => resolve());
			peer.once('error', (error) => reject((peer.destroy(), error)));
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
export async function getBrowserDeviceId(): Promise<string> {
	const readOrCreate = () => {
		let id = localStorage.getItem(DEVICE_ID_KEY);
		if (!id) localStorage.setItem(DEVICE_ID_KEY, (id = uuidv4())); // randomUUID needs https
		return id;
	};
	return navigator.locks ? navigator.locks.request(DEVICE_ID_KEY, readOrCreate) : readOrCreate();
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

/** Whether this browser runs on a phone or tablet, for the icon other devices show for it. */
function detectDeviceType(): DeviceType {
	const hint = (navigator as Navigator & { userAgentData?: { mobile: boolean } }).userAgentData;
	if (hint?.mobile) return 'mobile';
	const ua = navigator.userAgent;
	// iPadOS reports itself as a Mac; a touch screen gives it away.
	const iPad = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
	return iPad || /Android|iPhone|iPad|iPod|Mobile/.test(ua) ? 'mobile' : 'desktop';
}

function currentName(): string {
	return localStorage.getItem(NAME_KEY)?.trim() || defaultName();
}

function registration(id: string, name = currentName()) {
	return { id, name, deviceType: detectDeviceType(), trackCount };
}

function register() {
	const id = get(selfId);
	if (socket?.connected && id) {
		socket.emit('peer:register', registration(id));
	}
}

// ask the server for the latest device list
export function refreshDevices() {
	if (!socket) return;
	if (socket.connected) register();
	else socket.connect();
}

// update how many tracks are in the library
export function reportTrackCount(count: number) {
	if (count === trackCount) return;
	const first = trackCount === undefined;
	trackCount = count;
	clearTimeout(registerTimer);
	registerTimer = setTimeout(register, first ? 0 : REGISTER_DELAY_MS);
}

/** Register this browser as a device whenever the socket (re)connects, and track the device list. */
export function watchDevices(client: MapleSocket) {
	socket = client;
	const myId = getBrowserDeviceId();
	myId.then((id) => selfId.set(id));

	client.on('connect', async () => {
		client.emit('peer:register', registration(await myId));
	});

	client.on('peer:devices', (list) => {
		const gone = get(devices).filter((d) => !list.some((device) => device.id === d.id));
		devices.set(list);
		dropDevices((id) => gone.some((d) => d.id === id));
	});

	client.on('peer:friends', (ids) => onlineFriends.set(new Set(ids)));

	client.on('peer:answered', ({ transferId }) => {
		const batchId = findIn(transferId)?.batchId;
		if (batchId) incomingBatches.update((list) => list.filter((b) => b.id !== batchId));
		closeIncoming(transferId);
	});

	client.on('peer:incoming', (offer) => {
		if (offer.batch) receiveBatchOffer(offer, offer.batch);
		else incomingTransfers.update((list) => [...list, { offer, status: 'pending', received: 0 }]);
	});

	client.on('peer:decision', ({ transferId, accepted }) => {
		const offer = findOut(transferId);
		if (offer?.status !== 'pending' || offer.cancelling) return;
		if (!accepted) return endOutgoing(offer, 'cancelled');
		// Make sure the other device hasn't gone offline since it answered.
		const online = offer.target.friend
			? get(onlineFriends).has(offer.target.id)
			: get(devices).some((d) => d.id === offer.target.id);
		if (!client.connected || !online) return endOutgoing(offer, 'disconnected');
		updateOutgoing(transferId, (o) => ({ ...o, status: 'accepted' }));
		const batch = get(outgoingBatch);
		if (!offer.batchId) showSending({ ...offer, status: 'accepted' });
		else if (batch?.id === offer.batchId && batch.status === 'offered') {
			const sending = { ...batch, status: 'sending' } as const;
			outgoingBatch.set(sending);
			showBatchSending(sending);
		}
		openPeer(transferId).catch(() => failOutgoing(transferId, NO_PEER_SERVER));
	});

	client.on('peer:connect', async ({ transferId, peerId }) => {
		const opening = peers.get(transferId);
		const offer = findOut(transferId);
		if (!opening || !offer) return;
		const { connectToPeer, sendStart, sendChunks, sendEnd } = await import('./peerManager');
		let conn: DataConnection;
		try {
			conn = await connectToPeer(await opening, peerId);
		} catch {
			return failOutgoing(transferId, NO_CONNECTION);
		}
		if (peers.get(transferId) !== opening) return conn.close();
		const progress = (sent: number) => updateOutgoing(transferId, (o) => ({ ...o, sent }));
		try {
			const collection = { album: offer.album, playlist: offer.playlist };
			await sendStart(conn, transferId, offer.data.size, offer.track, collection);
			await sendEnd(conn, await sendChunks(conn, offer.data, progress));
		} catch {
			if (peers.get(transferId) === opening) failOutgoing(transferId, NO_RESPONSE);
		}
	});

	client.on('peer:manifest', (reply) => {
		ownManifest().then(reply, () => reply(null));
	});

	client.on('peer:ended', ({ transferId, reason }) => {
		endIncoming(transferId, reason);
		const offer = findOut(transferId);
		if (offer) endOutgoing(offer, reason);
	});

	client.on('disconnect', () => {
		devices.set([]);
		onlineFriends.set(new Set());
		dropDevices(() => true);
	});
}
/** End everything that involves a device for which `gone` is true. */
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
	outgoingOffers.update((list) => list.filter((o) => o.transferId !== transferId));
}
function failOutgoing(transferId: string, error: string) {
	closePeer(transferId);
	const offer = findOut(transferId);
	if (!offer || isOver(offer) || offer.completed) return;
	recordOutgoing(offer, 'failed', error);
	if (!offer.batchId) {
		removeOutgoing(transferId);
		return notifyStopped(offer, 'failed', error);
	}
	updateOutgoing(transferId, (o) => ({ ...o, status: 'failed', error }));
	void finishTransfer(transferId, 'failed');
}
function endOutgoing(offer: OutgoingOffer, reason: Reason) {
	const state = findOut(offer.transferId) ?? offer;
	endOutgoingOffer(state, reason);
	if (state.batchId) outgoingItemEnded(state, reason);
}
function endOutgoingOffer(offer: OutgoingOffer, reason: Reason) {
	const id = offer.transferId;
	closePeer(id);
	if (isOver(offer) || offer.completed) return;
	if (reason === 'completed') {
		recordOutgoing(offer, 'sent');
		if (offer.batchId) {
			return updateOutgoing(id, (o) => ({ ...o, completed: true, sent: o.file.size }));
		}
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
		if (offer.batchId) return updateOutgoing(id, (o) => ({ ...o, status, error }));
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
type ToastTitle = { before: string; device: string };
/**
 * A send in progress is a toast and not a popup, so the rest of the page stays usable while it
 * runs. It takes over the "waiting" toast, which has the same ID.
 */
function showProgress(
	id: string,
	title: ToastTitle,
	progress: Readable<SendingProgress | undefined>,
	cancelling: boolean,
	cancel: () => Promise<unknown>
) {
	// Sonner passes componentProps to both the title (DeviceMessage) and the description
	// (SendProgress), and each takes only the props it knows.
	const componentProps = { ...title, progress };
	const action = {
		label: cancelling ? 'Canceling…' : 'Cancel',
		onClick: (event: MouseEvent) => {
			// Sonner closes a toast when its action is clicked, unless the click's default is
			// prevented. Keeping it up lets it show "Canceling…", and keeps Cancel there if the
			// cancel fails.
			event.preventDefault();
			void cancel();
		}
	};
	const description = SendProgress;
	const options = { id, componentProps, description, action, dismissable: false };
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
function notifySent(offer: OutgoingOffer) {
	const componentProps = { before: `Sent "${offer.label}" to `, device: offer.target.name };
	toast.success(DeviceMessage, { ...ENDED_TOAST, id: offer.transferId, componentProps });
}
function notifyStopped(offer: OutgoingOffer, status: Ended, error: string) {
	const options = { ...ENDED_TOAST, id: offer.transferId, description: `"${offer.label}"` };
	if (status === 'cancelled') toast.info(error, options);
	else toast.error(error, options);
}
async function retryOffer(offer: OutgoingOffer) {
	const { target, file, data, track, label, album, playlist } = offer;
	const reply = await sendOffer(target, file, data, track, label, undefined, { album, playlist });
	if (!reply.ok) toast.error(reply.error);
}
type Names = readonly [expired: string, declined: string, failed: string];
function notifyUnanswered(id: string, device: string, names: Names, reason: Reason, retry: Retry) {
	const [expired, declined, failed] = names;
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
export const isOver = (t: { status: string }) => t.status === 'cancelled' || t.status === 'failed';
function endIncoming(id: string, reason: Reason) {
	const batchId = findIn(id)?.batchId;
	endIncomingTransfer(id, reason);
	if (batchId) incomingItemEnded(batchId, id, reason);
}
function endIncomingTransfer(id: string, reason: Reason) {
	closePeer(id);
	const transfer = findIn(id);
	if (transfer?.completed) return;
	if (reason === 'completed') {
		if (!transfer || isOver(transfer)) return;
		updateIncoming(id, (t) => ({ ...t, completed: true, received: t.offer.file.size }));
		// A single track goes straight into the library, as a batch's do: accepting it was the
		// answer. Only a track the library already has waits, for keep both or replace.
		const { saveTo } = transfer;
		if (transfer.batchId || transfer.duplicate || !saveTo || !receivedFiles.has(id)) return;
		const done = findIn(id);
		if (done) void saveReceived(done, saveTo.location, saveTo.folderName);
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
	updateIncoming(id, (t) => ({ ...t, status, error }));
	recordIncoming(transfer, status, error);
}
function notifyExpired(device: string, description: string) {
	const componentProps = { before: 'The offer from ', device, after: ' expired' };
	toast.info(DeviceMessage, { componentProps, description, duration: NOTICE_MS });
}
/**
 * Accept a single track, to be saved in `location` once it has arrived. Write access to a linked
 * folder is asked for now, while the click still counts as a user gesture.
 */
export async function acceptIncoming(id: string, location = INTERNAL_LOCATION) {
	const transfer = findIn(id);
	if (transfer?.status !== 'pending' || transfer.batchId) return;
	updateIncoming(id, (t) => ({ ...t, status: 'answering' }));
	const folder = await folderAccess(location);
	if (findIn(id)?.status !== 'answering') return; // it ended meanwhile
	const saveTo = folder ? { location, folderName: folder.name } : undefined;
	updateIncoming(id, (t) => ({ ...t, status: 'pending', saveTo }));
	if (saveTo) await answerOffer(id, true);
}
export async function answerOffer(id: string, accepted: boolean) {
	const transfer = findIn(id);
	if (transfer?.status !== 'pending') return;
	if (!accepted) {
		recordIncoming(transfer, 'declined');
		closeIncoming(id);
		return void (await respondToOffer(id, false));
	}
	updateIncoming(id, (t) => ({ ...t, status: 'answering' }));
	const reply = await respondToOffer(id, true);
	if (findIn(id)?.status !== 'answering') return; // it ended meanwhile; keep that reason
	if (reply.ok) {
		updateIncoming(id, (t) => ({ ...t, status: 'accepted' }));
		return startReceiving(transfer.offer);
	}
	updateIncoming(id, (t) => ({ ...t, status: 'failed', error: reply.error }));
	recordIncoming(transfer, 'failed', reply.error);
	if (!transfer.batchId) return;
	closeIncoming(id);
	void cancelTransfer(id); // so the sender isn't left waiting for this file
	endIncomingBatch(transfer.batchId, 'failed', reply.error);
}
async function startReceiving(offer: TransferOffer) {
	const id = offer.id;
	const opening = openPeer(id);
	let peer: Peer;
	try {
		peer = await opening;
	} catch {
		return failIncoming(id, NO_PEER_SERVER);
	}
	if (peers.get(id) !== opening) return;
	// Loaded before listening, so nothing is awaited between connecting and the start message.
	const { receiveStart, receiveChunks } = await import('./peerManager');
	let connected = false;
	peer.on('connection', async (conn) => {
		if (connected) return conn.close();
		connected = true;

		const chunks: ArrayBuffer[] = [];
		let track: Meta;
		let album: TransferredAlbumMetadata | undefined;
		let artwork: TransferredArtwork | undefined;
		let playlist: TransferredPlaylistMetadata | undefined;
		let playlistArtwork: TransferredArtwork | undefined;
		try {
			const expected = { transferId: id, size: offer.file.size };
			const start = await receiveStart(conn, expected, async () => {});
			({ track, album, artwork, playlist, playlistArtwork } = start);
			const batchId = findIn(id)?.batchId;
			const known = { title: track.title, artist: track.artist };
			const at = offer.batch?.index ?? 0;
			if (batchId && offer.batch) {
				updateIncomingBatch(batchId, (b) => ({ ...b, known: setAt(b.known, at - b.start, known) }));
			}

			// Each start message says the batch is a playlist too, so the popup names it even if the
			// server didn't pass the playlist's name on with the offer.
			const name = playlist?.name;
			if (name && batchId) {
				updateIncomingBatch(batchId, (b) => (b.playlist || b.album ? b : { ...b, playlist: name }));
			}
			let received = 0;
			await receiveChunks(conn, start, async (bytes) => {
				chunks.push(bytes);
				received += bytes.byteLength;
				updateIncoming(id, (t) => ({ ...t, received }));
			});
		} catch (error) {
			if (peers.get(id) !== opening) return;
			const mismatch = error instanceof Error && error.message === 'Checksum mismatch';
			return failIncoming(id, mismatch ? CORRUPTED : ENDED_UNEXPECTEDLY);
		}
		if (peers.get(id) !== opening) return;
		try {
			const existing = await (await import('./library')).findDuplicateTrack(track);
			const linked = existing?.source?.kind === 'linked-folder';
			const duplicate = existing && { title: existing.title, artist: existing.artist, linked };
			if (duplicate) updateIncoming(id, (t) => ({ ...t, duplicate }));
		} catch {
			// Not knowing just means the popup doesn't ask; importing still won't overwrite it.
		}
		if (peers.get(id) !== opening) return;
		const audio = new Blob(chunks, { type: offer.file.type });
		receivedFiles.set(id, { audio, track, album, artwork, playlist, playlistArtwork });
		const reply = await finishTransfer(id, 'completed');
		if (!reply.ok && !findIn(id)?.completed) failIncoming(id, reply.error);
	});
	const reply = await request('peer:ready', { transferId: id, peerId: peer.id });
	if (!reply.ok) failIncoming(id, reply.error);
}
function failIncoming(id: string, error: string) {
	closePeer(id);
	receivedFiles.delete(id);
	const transfer = findIn(id);
	if (transfer && !isOver(transfer) && !transfer.completed) {
		updateIncoming(id, (t) => ({ ...t, status: 'failed', error }));
		recordIncoming(transfer, 'failed', error);
	}
	void finishTransfer(id, 'failed');
}
export function closeIncoming(id: string) {
	closePeer(id);
	receivedFiles.delete(id);
	incomingTransfers.update((list) => list.filter((t) => t.offer.id !== id));
}
export function isReceived(transfer: IncomingTransfer): boolean {
	return transfer.status === 'accepted' && !!transfer.completed;
}
export async function cancelIncoming(id: string) {
	const transfer = findIn(id);
	if (!transfer || transfer.cancelling || isOver(transfer)) return;
	if (transfer.completed) {
		recordIncoming(transfer, 'discarded');
		return closeIncoming(id);
	}
	updateIncoming(id, (t) => ({ ...t, cancelling: true }));
	const reply = await cancelTransfer(id);
	if (!findIn(id)?.cancelling) return; // peer:ended already closed it
	if (reply.ok) {
		recordIncoming(transfer, 'cancelled', CANCELLED_BY_YOU);
		return closeIncoming(id);
	}
	updateIncoming(id, (t) => ({ ...t, cancelling: false }));
	toast.error(`Couldn't cancel: ${reply.error}`);
}
/** Ask for write access to a linked folder, while the click still counts as a user gesture. */
async function folderAccess(location: string): Promise<{ name?: string } | null> {
	if (location === INTERNAL_LOCATION) return {};
	try {
		return { name: (await IFS.requestWriteAccess(location)).name };
	} catch (error) {
		toast.error(errorText(error, "Couldn't open that folder."));
		return null;
	}
}
type ConfirmOptions = { location?: string; onDuplicate?: DuplicateChoice };
export async function confirmIncoming(id: string, options: ConfirmOptions = {}) {
	const transfer = findIn(id);
	if (!transfer || !isReceived(transfer)) return;
	const { location = transfer.saveTo?.location ?? INTERNAL_LOCATION, onDuplicate } = options;
	const folder = await folderAccess(location);
	if (!folder || (location !== INTERNAL_LOCATION && !findIn(id))) return; // closed meanwhile
	await saveReceived(transfer, location, folder.name, transfer.duplicate ? onDuplicate : undefined);
}
type SaveArgs = [location: string, folder?: string, onDuplicate?: DuplicateChoice, quiet?: boolean];
type Saved = { outcome: Result; trackId?: string }; // trackId: the track's ID in this library
async function saveReceived(transfer: IncomingTransfer, ...args: SaveArgs): Promise<Saved> {
	const received = receivedFiles.get(transfer.offer.id);
	closeIncoming(transfer.offer.id);
	if (!received) {
		recordIncoming(transfer, 'failed', 'The file is no longer available.');
		return { outcome: 'failed' };
	}
	const saved = await addReceivedTrack(transfer, received, ...args);
	// One track sent from a playlist as a single offer: the playlist is made from it straight
	// away. This client sends such a track as a batch, but an older client sends a single offer.
	if (!transfer.batchId && received.playlist && saved.trackId) {
		void addReceivedPlaylist(received.playlist, [saved.trackId], received.playlistArtwork);
	}
	return saved;
}
async function addReceivedTrack(
	transfer: IncomingTransfer,
	received: Received,
	...[location, folderName, onDuplicate, quiet = false]: SaveArgs
): Promise<Saved> {
	const notify = (show: () => void) => !quiet && show();
	const { audio, track, album, artwork } = received;
	const title = `"${track.title}"`;
	try {
		const { importTransferredTrack } = await import('./library');
		const file = new File([audio], track.fileName, { type: audio.type });
		const cover = artwork && new Blob([artwork.bytes], { type: artwork.type });
		const imported = await importTransferredTrack(file, track, onDuplicate, location, cover, album);
		const { result, id: trackId } = imported;
		const where = folderName ? `Saved in “${folderName}”.` : undefined;
		if (result === 'already-exists') {
			recordIncoming(transfer, quiet ? 'discarded' : 'imported', 'Already in your library.', track);
			notify(() => toast.info(`${title} is already in your library.`));
			return { outcome: 'skipped', trackId };
		}
		const [text, message] = {
			imported: [undefined, `Added ${title} to your library.`],
			replaced: ['Replaced the copy in your library.', `Replaced ${title} in your library.`],
			'kept-both': ['Added as a second copy.', `Added another copy of ${title} to your library.`]
		}[result] as [string | undefined, string];
		const detail = [text, where].filter(Boolean).join(' ') || undefined;
		recordIncoming(transfer, 'imported', detail, track);
		notify(() => toast.success(message, { description: where }));
		return { outcome: 'imported', trackId };
	} catch (error) {
		const reason = errorText(error, 'Something went wrong.');
		recordIncoming(transfer, 'failed', `Couldn't add it to your library: ${reason}`, track);
		notify(() => toast.error(`Couldn't add ${title}: ${reason}`));
		return { outcome: 'failed' };
	}
}
/** Make a received playlist from its tracks' IDs here. Resolves with its ID, if it was made. */
async function addReceivedPlaylist(
	metadata: TransferredPlaylistMetadata,
	trackIds: string[],
	artwork?: TransferredArtwork,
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

export function isBatchOver(batch: { status: string }): boolean {
	return batch.status === 'done' || batch.status === 'cancelled' || batch.status === 'failed';
}
function endOutgoingBatch(status: BatchEnd, error?: string) {
	const batch = get(outgoingBatch);
	if (!batch || isBatchOver(batch)) return;
	outgoingBatch.set(null);
	if (batch.status !== 'offered') return notifyBatchEnded(batch, status, error);
	toast.dismiss(batch.id);
	const description = capitalize(describeBatch(batch));
	if (status === 'failed') toast.error(error ?? ENDED_UNEXPECTEDLY, { description });
}
function showBatchSending(batch: OutgoingBatch) {
	const { id, items, target } = batch;
	const total = items.reduce((sum, i) => sum + i.file.size, 0);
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
	const summary = [
		sent && `${sent} sent`,
		failed && `${failed} failed`,
		unreadable && `${unreadable} couldn't be read on this device`
	]
		.filter(Boolean)
		.join(' · ');
	if (status !== 'done') {
		const description = [capitalize(what), summary].filter(Boolean).join(' · ');
		const options = { ...ENDED_TOAST, id, description };
		if (status === 'cancelled') toast.info(error ?? CANCELLED_BY_YOU, options);
		else toast.error(error ?? ENDED_UNEXPECTEDLY, options);
		return;
	}
	const device = target.name;
	const description = failed || unreadable ? summary : undefined;
	const options = { ...ENDED_TOAST, id, description };
	if (!sent) {
		const componentProps = { before: `Couldn't send ${what} to `, device };
		toast.error(DeviceMessage, { ...options, componentProps });
	} else {
		const componentProps = { before: `Sent ${what} to `, device };
		if (failed) toast.warning(DeviceMessage, { ...options, componentProps });
		else toast.success(DeviceMessage, { ...options, componentProps });
	}
}
/** What notices call a batch: the album or playlist “Name”, or e.g. 12 tracks. */
function describeBatch(batch: OutgoingBatch): string {
	if (batch.album) return `the album “${batch.album.metadata.name}”`;
	if (batch.playlist) return `the playlist “${batch.playlist.metadata.name}”`;
	return `${batch.items.length} tracks`;
}
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
type BatchArgs = [SendTarget, OutgoingBatchItem[], unreadable?: number, from?: TracksCollection];
export async function sendBatch(...[target, items, unreadable = 0, from = {}]: BatchArgs) {
	const fail = (error: string): TransferReply => ({ ok: false, error });
	const fewest = from.album || from.playlist ? 1 : 2;
	if (items.length < fewest || items.length > MAX_BATCH_TRACKS) {
		return fail(`Pick between ${fewest} and ${MAX_BATCH_TRACKS} tracks.`);
	}
	const current = get(outgoingBatch);
	const busy = "Wait until the tracks you're sending now are done.";
	if (current && !isBatchOver(current)) return fail(busy);
	const id = uuidv4();
	const counts = { index: 0, doneBytes: 0, sent: 0, failed: 0, results: [] };
	const { album, playlist } = from;
	const batch: OutgoingBatch = { id, target, items, status: 'offered', unreadable, ...counts };
	outgoingBatch.set({ ...batch, album, playlist });
	// Up before the offer goes out, so an answer that comes back quickly can take it down.
	const after = ` to accept ${describeBatch({ ...batch, album, playlist })}`;
	showWaiting(id, target.name, after, () => void cancelOutgoingBatch());
	const reply = await offerBatchItem(id);
	if (reply.ok || get(outgoingBatch)?.id !== id) return reply;
	outgoingBatch.set(null);
	toast.dismiss(id);
	return reply;
}
function showWaiting(id: string, device: string, after: string, cancel: () => void) {
	const componentProps = { before: 'Waiting for ', device, after };
	const action = { label: 'Cancel', onClick: cancel };
	toast.info(DeviceMessage, { id, componentProps, duration: Number.POSITIVE_INFINITY, action });
}
async function offerBatchItem(batchId: string): Promise<TransferReply> {
	const batch = get(outgoingBatch);
	const gone: TransferReply = { ok: false, error: 'These tracks are no longer being sent.' };
	if (batch?.id !== batchId || isBatchOver(batch)) return gone;
	const { items, index } = batch;
	const remainingBytes = items.slice(index).reduce((sum, i) => sum + i.file.size, 0);
	const cut = (text: string) => text.slice(0, 200);
	const list = (i: OutgoingBatchItem) => ({
		title: cut(i.song.title || i.song.fileName || ''),
		artist: cut(i.song.artist || ''),
		file: i.file
	});
	const info = { id: batchId, index, count: items.length, remainingBytes };
	const listed = index === 0 ? { tracks: items.map(list) } : {};
	const named = batch.album
		? { album: batch.album.metadata.name }
		: batch.playlist
			? { playlist: batch.playlist.metadata.name }
			: {};
	const { file, data, song, label } = items[index];
	const details = { ...info, ...listed, ...named };
	// The playlist's cover only needs to arrive once.
	const { playlist } = batch;
	const lighter = playlist && batch.sent > 0 ? { metadata: playlist.metadata } : playlist;
	const from = { album: batch.album, playlist: lighter };
	const reply = await sendOffer(batch.target, file, data, song, label, details, from);
	if (!reply.ok) return reply;
	const now = get(outgoingBatch);
	if (now?.id !== batchId || isBatchOver(now)) void cancelOutgoing(reply.transferId);
	else updateOutgoingBatch(batchId, (b) => ({ ...b, transferId: reply.transferId }));
	return reply;
}
function outgoingItemEnded(offer: OutgoingOffer, reason: Reason) {
	removeOutgoing(offer.transferId);
	const batch = get(outgoingBatch);
	if (!batch || batch.id !== offer.batchId || batch.transferId !== offer.transferId) return;
	if (isBatchOver(batch)) return;
	if (batch.status === 'offered') {
		outgoingBatch.set(null);
		if (batch.cancelling) return toast.dismiss(batch.id);
		const what = describeBatch(batch);
		const retry = () => void retryBatch(batch);
		const names = [what, what, capitalize(what)] as const;
		return notifyUnanswered(batch.id, batch.target.name, names, reason, retry);
	}
	if (reason === 'completed' || (reason === 'failed' && !batch.cancelling)) {
		nextBatchItem(batch, reason === 'completed' ? 'sent' : 'failed');
	} else if (reason === 'cancelled' || batch.cancelling) {
		endOutgoingBatch('cancelled', batch.cancelling ? CANCELLED_BY_YOU : CANCELLED_BY_RECEIVER);
	} else {
		endOutgoingBatch('failed', ENDED_UNEXPECTEDLY);
	}
}
function nextBatchItem(batch: OutgoingBatch, outcome: 'sent' | 'failed') {
	const { index, items } = batch;
	const doneBytes = batch.doneBytes + items[index].file.size;
	const sent = batch.sent + (outcome === 'sent' ? 1 : 0);
	const failed = batch.failed + (outcome === 'failed' ? 1 : 0);
	const results = setAt(batch.results, index, outcome);
	const finished = { ...batch, transferId: undefined, doneBytes, sent, failed, results };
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
	const from = { album: batch.album, playlist: batch.playlist };
	const reply = await sendBatch(batch.target, batch.items, batch.unreadable, from);
	if (!reply.ok) toast.error(reply.error);
}
export async function cancelOutgoingBatch() {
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
		updateOutgoingBatch(batch.id, (b) => ({ ...b, cancelling }));
		const now = get(outgoingBatch);
		if (now?.id === batch.id && now.status === 'sending') showBatchSending(now);
	};
	refresh(true);
	await cancelOutgoing(id);
	const now = get(outgoingBatch);
	if (now?.id !== batch.id || !now.cancelling || now.transferId !== id) return;
	const offer = findOut(id);
	if (!offer) stop(now);
	else if (!offer.cancelling) refresh(false);
}
function clearNextFileTimer(batchId: string) {
	clearTimeout(nextFileTimers.get(batchId));
	nextFileTimers.delete(batchId);
}
function waitForNextFile(batchId: string) {
	clearNextFileTimer(batchId);
	const batch = findBatchIn(batchId);
	if (batch?.status !== 'receiving' || batch.settled >= batch.count) return;
	const timer = setTimeout(() => {
		nextFileTimers.delete(batchId);
		const now = findBatchIn(batchId);
		const stalled = now?.status === 'receiving' && !now.transferId;
		if (stalled) endIncomingBatch(batchId, 'failed', STOPPED_SENDING);
	}, NEXT_FILE_TIMEOUT_MS);
	nextFileTimers.set(batchId, timer);
}
function endIncomingBatch(id: string, status: BatchEnd, error?: string) {
	const batch = findBatchIn(id);
	if (!batch || isBatchOver(batch)) return;
	clearNextFileTimer(id);
	const ended = { status, error, transferId: undefined, cancelling: false };
	updateIncomingBatch(id, (b) => ({ ...b, ...ended }));
	void finishIncomingPlaylist(id);
}
/**
 * A playlist another device is sending as a batch: its details, and the IDs its tracks got here
 * by their place in the batch. It's made once the batch is over and every track is saved.
 */
type IncomingPlaylist = {
	metadata?: TransferredPlaylistMetadata;
	artwork?: TransferredArtwork;
	saving: number;
	trackIds: (string | undefined)[];
};
const incomingPlaylists = new Map<string, IncomingPlaylist>();
async function finishIncomingPlaylist(batchId: string) {
	const entry = incomingPlaylists.get(batchId);
	if (!entry || entry.saving > 0) return;
	const batch = findBatchIn(batchId);
	if (batch && !isBatchOver(batch)) return;
	incomingPlaylists.delete(batchId);
	const trackIds = entry.trackIds.filter((id): id is string => !!id);
	if (!entry.metadata || !trackIds.length) return;
	// The batch's popup says it was made, if it's still open; otherwise a notice does.
	const quiet = !!findBatchIn(batchId);
	const playlistId = await addReceivedPlaylist(entry.metadata, trackIds, entry.artwork, quiet);
	if (playlistId) updateIncomingBatch(batchId, (b) => ({ ...b, playlistId }));
}
function receiveBatchOffer(offer: TransferOffer, info: TransferBatch) {
	const transfer: IncomingTransfer = { offer, status: 'pending', received: 0, batchId: info.id };
	const batch = findBatchIn(info.id);
	if (!batch) {
		const counts = { settled: 0, doneBytes: 0, imported: 0, skipped: 0, failed: 0 };
		const place = { known: [], start: info.index, position: 0, transferId: offer.id, results: [] };
		const save = { location: INTERNAL_LOCATION, onDuplicate: 'skip' as const };
		const list = { count: info.count - info.index, tracks: info.tracks?.slice(info.index) };
		const base = { id: info.id, sender: offer.sender, size: info.remainingBytes, ...list };
		const named = { album: info.album, playlist: info.playlist };
		const all = { ...base, ...named, ...place, ...save, ...counts };
		const created: IncomingBatch = { ...all, status: 'pending' };
		incomingBatches.update((all) => [...all, created]);
		return incomingTransfers.update((all) => [...all, transfer]);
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
	const position = info.index - batch.start;
	updateIncomingBatch(batch.id, (b) => ({ ...b, transferId: offer.id, position }));
	incomingTransfers.update((all) => [...all, transfer]);
	void answerOffer(offer.id, true);
}
type AcceptOptions = { location?: string; onDuplicate?: BatchDuplicateChoice };
export async function acceptBatch(id: string, options: AcceptOptions = {}) {
	const { location = INTERNAL_LOCATION, onDuplicate = 'skip' } = options;
	const batch = findBatchIn(id);
	if (batch?.status !== 'pending' || !batch.transferId) return;
	updateIncomingBatch(id, (b) => ({ ...b, status: 'answering' }));
	const folder = await folderAccess(location);
	const back = (b: IncomingBatch) => (b.status === 'answering' ? 'pending' : b.status);
	if (!folder) return updateIncomingBatch(id, (b) => ({ ...b, status: back(b) }));
	const now = findBatchIn(id);
	if (now?.status !== 'answering' || !now.transferId) return; // ended meanwhile
	const settings = { location, folderName: folder.name, onDuplicate };
	updateIncomingBatch(id, (b) => ({ ...b, status: 'receiving', ...settings }));
	await answerOffer(now.transferId, true);
}
export async function declineBatch(id: string) {
	const batch = findBatchIn(id);
	if (batch?.status !== 'pending' || !batch.transferId) return;
	incomingBatches.update((list) => list.filter((b) => b.id !== id));
	await answerOffer(batch.transferId, false);
}
function incomingItemEnded(batchId: string, id: string, reason: Reason) {
	const batch = findBatchIn(batchId);
	const transfer = findIn(id);
	if (!batch || batch.transferId !== id || isBatchOver(batch)) return closeIncoming(id);
	if (batch.status === 'pending' || batch.status === 'answering') {
		closeIncoming(id);
		if (reason === 'cancelled') return endIncomingBatch(batchId, 'cancelled', CANCELLED_BY_SENDER);
		if (reason !== 'expired') return endIncomingBatch(batchId, 'failed', ENDED_UNEXPECTEDLY);
		incomingBatches.update((list) => list.filter((b) => b.id !== batchId));
		return notifyExpired(batch.sender.name, countTracks(batch.count));
	}
	const bytes = transfer?.offer.file.size ?? 0;
	const settle = (b: IncomingBatch) => ({ settled: b.settled + 1, doneBytes: b.doneBytes + bytes });
	updateIncomingBatch(batchId, (b) => ({ ...b, ...settle(b), transferId: undefined }));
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
	const batch = findBatchIn(batchId);
	if (!batch) return closeIncoming(transfer.offer.id);
	const onDuplicate = batch.onDuplicate === 'skip' ? undefined : batch.onDuplicate;
	// Note the playlist's details and which tracks it gets, for finishIncomingPlaylist.
	const received = receivedFiles.get(transfer.offer.id);
	let entry = incomingPlaylists.get(batchId);
	if (!entry) incomingPlaylists.set(batchId, (entry = { saving: 0, trackIds: [] }));
	if (received?.playlist) entry.metadata = received.playlist;
	else if (!entry.metadata && batch.playlist)
		entry.metadata = { name: batch.playlist, description: '' };
	entry.artwork ??= received?.playlistArtwork;
	entry.saving++;
	const save = [batch.location, batch.folderName, onDuplicate, true] as const;
	const { outcome, trackId } = await saveReceived(transfer, ...save);
	entry.saving--;
	entry.trackIds[at] = trackId;
	countBatchResult(batchId, outcome, at);
	void finishIncomingPlaylist(batchId);
}
function countBatchResult(batchId: string, result: Result, at: number) {
	const count = (b: IncomingBatch) => ({ ...b, [result]: b[result] + 1 });
	updateIncomingBatch(batchId, (b) => ({ ...count(b), results: setAt(b.results, at, result) }));
	const b = findBatchIn(batchId);
	const all = !!b && b.imported + b.skipped + b.failed >= b.count;
	if (b?.status === 'receiving' && all) endIncomingBatch(batchId, 'done');
}
export async function cancelIncomingBatch(id: string) {
	const batch = findBatchIn(id);
	if (batch?.status !== 'receiving' || batch.cancelling) return;
	const current = batch.transferId;
	if (!current) return endIncomingBatch(id, 'cancelled', CANCELLED_BY_YOU);
	updateIncomingBatch(id, (b) => ({ ...b, cancelling: true }));
	await cancelIncoming(current);
	const now = findBatchIn(id);
	if (!now?.cancelling || now.transferId !== current) return;
	const transfer = findIn(current);
	if (!transfer) endIncomingBatch(id, 'cancelled', CANCELLED_BY_YOU);
	else if (!transfer.cancelling) updateIncomingBatch(id, (b) => ({ ...b, cancelling: false }));
}
export function closeIncomingBatch(id: string) {
	const batch = findBatchIn(id);
	if (batch && isBatchOver(batch)) incomingBatches.update((l) => l.filter((b) => b.id !== id));
}

export const countTracks = (count: number) => `${count} ${count === 1 ? 'track' : 'tracks'}`;

export function formatSize(bytes: number): string {
	if (bytes < 1024) return `${bytes} B`;
	if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
	return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

type Ack = (err: Error | null, reply: TransferReply) => void;
type Requests = 'peer:offer' | 'peer:respond' | 'peer:cancel' | 'peer:ready' | 'peer:finish';
function request<E extends Requests>(event: E, payload: Parameters<PeerClientEvents[E]>[0]) {
	const client = socket;
	const offline: TransferReply = { ok: false, error: 'Not connected.' };
	if (!client?.connected) return Promise.resolve(offline);
	const timed = client.timeout(OFFER_TIMEOUT_MS) as unknown as { emit(...args: unknown[]): void };
	const failed: TransferReply = { ok: false, error: 'The server did not respond.' };
	return new Promise<TransferReply>((resolve) =>
		timed.emit(event, payload, ((err, reply) => resolve(err ? failed : reply)) satisfies Ack)
	);
}
type OfferArgs = [SendTarget, TransferFile, Blob, Song, label?: string, batch?: TransferBatch];
type FromArg = [from?: TracksCollection]; // sent with the track when it's part of one
export async function sendOffer(
	...[target, file, data, song, label, batch, from]: [...OfferArgs, ...FromArg]
) {
	label ??= file.name;
	const strip = (key: string, value: unknown) =>
		['image', 'source'].includes(key) ? undefined : value;
	const track: Meta = JSON.parse(JSON.stringify(song, strip));
	const to = target.friend ? { friendId: target.id } : { targetDeviceId: target.id };
	const payload = { ...to, file, ...(batch ? { batch } : {}) };
	const reply = await request('peer:offer', payload);
	if (!reply.ok) return reply;
	const { transferId } = reply;
	const { album, playlist } = from ?? {};
	const base = { transferId, target, file, data, track, label, sent: 0, batchId: batch?.id };
	const offer = { ...base, album, playlist };
	outgoingOffers.update((list) => [...list, { ...offer, status: 'pending' }]);
	const cancel = () => void cancelOutgoing(transferId);
	if (!batch) showWaiting(transferId, target.name, ` to accept "${label}"`, cancel);
	return reply;
}
export async function cancelOutgoing(transferId: string) {
	const offer = findOut(transferId);
	if (!offer || offer.cancelling || isOver(offer)) return;
	if (offer.completed) return removeOutgoing(transferId); // nothing left to cancel
	const refresh = (cancelling: boolean) => {
		updateOutgoing(transferId, (o) => ({ ...o, cancelling }));
		const now = findOut(transferId);
		if (now?.status === 'accepted' && !now.batchId) showSending(now);
	};
	refresh(true);
	const reply = await cancelTransfer(transferId);
	if (!findOut(transferId)?.cancelling) return; // peer:ended already removed it
	if (reply.ok) {
		recordOutgoing(offer, 'cancelled', CANCELLED_BY_YOU);
		removeOutgoing(transferId);
		return toast.dismiss(transferId);
	}
	refresh(false);
	toast.error(`Couldn't cancel: ${reply.error}`);
}
const cancelTransfer = (transferId: string) => request('peer:cancel', { transferId });
export const finishTransfer = (transferId: string, outcome: 'completed' | 'failed') =>
	request('peer:finish', { transferId, outcome });
export const respondToOffer = (transferId: string, accepted: boolean) =>
	request('peer:respond', { transferId, accepted });

export function renameSelf(name: string) {
	const trimmed = name.trim();
	const id = get(selfId);
	if (!trimmed || trimmed.length > MAX_NAME || !id) return;
	localStorage.setItem(NAME_KEY, trimmed);
	socket?.emit('peer:register', registration(id, trimmed));
}

// create the manifest for this device
async function ownManifest() {
	const tracks = (await OPFS.get().tracks()).map(({ id, title, artist }) => ({
		id,
		title,
		artist
	}));
	const size = new TextEncoder().encode(JSON.stringify(tracks)).length;
	return size > MAX_MANIFEST_BYTES ? null : tracks;
}

async function fetchManifest(targetDeviceId: string): Promise<ManifestReply> {
	if (!socket?.connected) return { ok: false, error: 'Not connected.' };
	try {
		return await socket
			.timeout(MANIFEST_TIMEOUT_MS)
			.emitWithAck('peer:manifest', { targetDeviceId });
	} catch {
		return { ok: false, error: 'The server did not respond.' };
	}
}

// findDuplicate from library.ts
const trackKey = (t: { title: string; artist: string }) => `${t.title}\0${t.artist}`;

export async function planSync(deviceId: string) {
	const reply = await fetchManifest(deviceId);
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

export async function sendSync(
	target: SendTarget,
	songs: Song[],
	from?: TracksCollection
): Promise<TransferReply> {
	// get the tracks to send
	const { openTrackFile } = await import('./library');
	const picked = songs.slice(0, MAX_BATCH_TRACKS);

	// open the files
	const files = await Promise.all(picked.map((s) => openTrackFile(s).catch(() => undefined)));

	// create the items to send
	const items = picked.flatMap((song, i): OutgoingBatchItem[] => {
		const data = files[i];
		if (!data) return [];
		const name = song.fileName || `${song.title}.${song.ext}`;
		return [{ song, label: song.title, data, file: { name, size: data.size, type: data.type } }];
	});

	// if no items, return an error
	if (!items.length) return { ok: false, error: "Couldn't read these tracks." };

	// One track goes as a single offer, unless it is an album's or a playlist's. Those go as a
	// batch even with one track, so the receiver sees the album or playlist before it accepts.
	if (items.length === 1 && !from?.album && !from?.playlist) {
		const { file, data, song, label } = items[0];
		return sendOffer(target, file, data, song, label, undefined, from);
	}
	return sendBatch(target, items, picked.length - items.length, from);
}
