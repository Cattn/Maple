import { browser } from '$app/env';
import { get } from 'svelte/store';
import type { PlaybackReply, PlaybackUpdate } from '#shared/types/playback.ts';
import { artistText } from '#lib/artists.ts';
import { UserManager } from '#lib/api/UserManager.ts';
import { audioPlayer, isLoggedIn, socket } from '#lib/store.ts';
import type { MapleSocket, Song } from '#lib/types/index.ts';

const HEARTBEAT_MS = 25000;
const MAX_SECONDS = 86400;

interface Claim {
	id: string;
	song: Song;
	artwork: () => Promise<File | undefined>;
	recorded: boolean;
	uploaded: boolean;
	replaced: boolean;
}

let claim: Claim | undefined;
let owned = false;
let ownerPlaybackId: string | null = null;
let justConnected = false;
const ownIds = new Set<string>();
let heartbeat: ReturnType<typeof setInterval> | undefined;
let uploadQueue: Promise<void> = Promise.resolve();

function seconds(value: number | undefined) {
	return value !== undefined && Number.isFinite(value)
		? Math.min(Math.max(value, 0), MAX_SECONDS)
		: 0;
}

function text(value: string | undefined) {
	return (value ?? '').trim().slice(0, 512);
}

function snapshot(id: string): PlaybackUpdate {
	const audio = get(audioPlayer).audio;
	const duration = seconds(audio?.duration);
	return {
		playbackId: id,
		playing: !!audio?.src && !audio.paused && !audio.ended,
		position: seconds(audio?.currentTime),
		playbackRate: Math.min(Math.max(audio?.playbackRate || 1, 0.1), 16),
		duration: duration > 0 ? duration : null
	};
}

async function send(
	request: (client: ReturnType<MapleSocket['timeout']>) => Promise<PlaybackReply>
) {
	const client = get(socket);
	if (!client?.connected) return undefined;
	try {
		return await request(client.timeout(10000));
	} catch {
		return undefined;
	}
}

function release() {
	owned = false;
	clearInterval(heartbeat);
	heartbeat = undefined;
}

export function ownsPlayback() {
	return owned || (!!claim && !claim.replaced && !get(socket)?.connected);
}

export function sendUpdate() {
	if (!owned || !claim) return;
	const { id } = claim;
	void send((client) => client.emitWithAck('playbackUpdate', snapshot(id))).then((reply) => {
		if (reply && !reply.ok && claim?.id === id) release();
	});
}

export function stopPlayback() {
	const id = claim?.id;
	claim = undefined;
	release();
	if (id) void send((client) => client.emitWithAck('playbackStop', { playbackId: id }));
}

export async function claimPlayback(song: Song, artwork: () => Promise<File | undefined>) {
	release();
	claim = undefined;
	if (!get(isLoggedIn)) return;
	const id = crypto.randomUUID();
	ownIds.add(id);
	claim = { id, song, artwork, recorded: false, uploaded: false, replaced: false };
	await start(claim);
}

async function start(started: Claim) {
	const { id, song, artwork } = started;
	if (!get(isLoggedIn)) return;
	const connection = get(socket);
	const resume = started.recorded || ownerPlaybackId === id;
	const state = snapshot(id);
	const reply = await send((client) =>
		client.emitWithAck('playbackStart', {
			...state,
			title: text(song.title) || 'Unknown Title',
			artist: text(artistText(song)),
			album: text(song.album),
			duration: state.duration ?? (song.duration > 0 ? seconds(song.duration) : null),
			resume
		})
	);
	if (reply?.ok) started.recorded = true;
	else if (reply && resume) started.replaced = true;
	else if (reply) console.error('Unable to report playback:', reply.error);
	if (
		!reply?.ok ||
		claim !== started ||
		ownerPlaybackId !== id ||
		!get(isLoggedIn) ||
		get(socket) !== connection ||
		!connection?.connected
	)
		return;
	owned = true;
	ownIds.clear();
	ownIds.add(id);
	clearInterval(heartbeat);
	heartbeat = setInterval(sendUpdate, HEARTBEAT_MS);
	sendUpdate();
	// Track uploads separately from playback, and serialize writes to the account's cover.
	uploadQueue = uploadQueue.then(async () => {
		if (!owned || claim !== started || started.uploaded) return;
		try {
			const file = await artwork();
			if (!file || !owned || claim !== started) return;
			started.uploaded = !('error' in (await UserManager.setAlbumArt(file, id)));
		} catch (error) {
			console.error('Unable to upload artwork:', error);
		}
	});
}

function reclaim() {
	if (claim && !claim.replaced) {
		if (ownerPlaybackId === claim.id || snapshot(claim.id).playing) return void start(claim);
	}
	const id = ownerPlaybackId;
	if (id) void send((client) => client.emitWithAck('playbackStop', { playbackId: id }));
}

export function watchPlayback(client: MapleSocket) {
	client.on('connect', () => {
		if (get(socket) === client) justConnected = true;
	});
	// Ownership broadcasts carry the owner's playbackId; they never claim playback for an old tab.
	client.on('playbackOwnership', (data) => {
		if (get(socket) !== client) return;
		const reconnected = justConnected;
		justConnected = false;
		ownerPlaybackId = data.playbackId;
		if (reconnected && (!data.playbackId || ownIds.has(data.playbackId))) return reclaim();
		if (data.playbackId !== claim?.id) release();
		if (claim && data.playbackId) claim.replaced = data.playbackId !== claim.id;
	});
	client.on('disconnect', () => {
		if (get(socket) !== client) return;
		ownerPlaybackId = null;
		release();
	});
}

if (browser) {
	let boundAudio: HTMLAudioElement | null = null;
	const updates = ['playing', 'pause', 'seeked', 'ratechange', 'durationchange'];
	const stops = ['ended', 'error'];
	const unsubscribeAudio = audioPlayer.subscribe(({ audio }) => {
		if (audio === boundAudio) return;
		for (const event of updates) boundAudio?.removeEventListener(event, sendUpdate);
		for (const event of stops) boundAudio?.removeEventListener(event, stopPlayback);
		boundAudio = audio;
		for (const event of updates) audio?.addEventListener(event, sendUpdate);
		for (const event of stops) audio?.addEventListener(event, stopPlayback);
	});
	const unsubscribeLogin = isLoggedIn.subscribe((loggedIn) => {
		if (!loggedIn) stopPlayback();
	});
	window.addEventListener('pagehide', stopPlayback);
	import.meta.hot?.dispose(() => {
		stopPlayback();
		unsubscribeAudio();
		unsubscribeLogin();
		for (const event of updates) boundAudio?.removeEventListener(event, sendUpdate);
		for (const event of stops) boundAudio?.removeEventListener(event, stopPlayback);
		window.removeEventListener('pagehide', stopPlayback);
	});
}
