import { embeddedLyrics } from '#lib/lyrics.ts';
import { browser } from '$app/env';
import { get } from 'svelte/store';
import { OPFS } from '#lib/opfs.ts';
import { isGeneratedArtwork } from '#lib/artwork.ts';
import { artistText } from '#lib/artists.ts';
import { openTrackFile } from '#lib/library.ts';
import { endMediaSession, holdMediaSession } from '#lib/mediaKeepAlive.ts';
import { toast } from '#lib/toast.ts';
import type { Song } from '#lib/types/index.ts';
import {
	activeSong,
	audioPlayer,
	context,
	curTime,
	isLoggedIn,
	queueState,
	recentlyPlayedManager,
	SavedUser,
	setCurTime,
	loopMode,
	shuffleEnabled,
	originalQueue,
	syncAudioState
} from '#lib/store.ts';
import { statsManager } from '#lib/stats.ts';
import type { QueueSnapshot } from '#lib/store.ts';
import UserSettings from '#lib/preferences/usersettings.ts';
import { SERVER } from '#lib/api/urls.ts';
import { claimPlayback, ownsPlayback } from '#lib/playback.ts';
import { refreshLibrary } from '#lib/global.svelte.ts';
import { connectTarget, remoteSnapshot, routeRemote } from '#lib/remotePlayer.ts';

let mediaSessionInitialized = false;
let currentAudioUrl: string | null = null;
let metadataListeners: AbortController | undefined;
let playbackRequest = 0;
type LoadedAudio = { blob: Blob; url: string };
type PreparedAudio = {
	key: string;
	audio?: LoadedAudio;
	loading: Promise<LoadedAudio | undefined>;
};
let preparedAudio: PreparedAudio | null = null;
let prepareTimer: ReturnType<typeof setTimeout> | undefined;

const PREPARE_DELAY_MS = 150;
const START_WAIT_MS = 100;

const AUDIO_MIME: Record<string, string> = {
	mp3: 'audio/mpeg',
	mpeg: 'audio/mpeg',
	mpga: 'audio/mpeg',
	m4a: 'audio/mp4',
	mp4: 'audio/mp4',
	aac: 'audio/aac',
	wav: 'audio/wav',
	wave: 'audio/wav',
	flac: 'audio/flac',
	ogg: 'audio/ogg',
	oga: 'audio/ogg',
	opus: 'audio/ogg',
	webm: 'audio/webm'
};

function audioMimeType(ext: string) {
	const key = ext.toLowerCase().replace(/^\./, '');
	return AUDIO_MIME[key] ?? `audio/${key}`;
}

function revokeCurrentAudioUrl() {
	if (!currentAudioUrl) return;
	URL.revokeObjectURL(currentAudioUrl);
	currentAudioUrl = null;
}

function setMediaAction(action: MediaSessionAction, handler: MediaSessionActionHandler) {
	try {
		navigator.mediaSession.setActionHandler(action, handler);
	} catch (error) {
		if (!(error instanceof DOMException) || error.name !== 'NotSupportedError') throw error;
	}
}

function playAudio(audio: HTMLAudioElement) {
	return audio
		.play()
		.then(() => true)
		.catch((error) => {
			syncAudioState(audio);
			if (error.name !== 'AbortError') console.error('Unable to play audio:', error);
			return false;
		});
}

function initMediaSession() {
	if (!browser || mediaSessionInitialized || !('mediaSession' in navigator)) return;
	mediaSessionInitialized = true;

	setMediaAction('play', () => {
		const state = get(audioPlayer);
		if (state.audio instanceof HTMLAudioElement && state.audio.paused) {
			statsManager.recordResume();
			resume(state.audio);
		}
	});

	setMediaAction('pause', () => {
		const state = get(audioPlayer);
		if (state.audio instanceof HTMLAudioElement && !state.audio.paused) {
			statsManager.recordPause();
			state.audio.pause();
		}
	});

	setMediaAction('previoustrack', () => {
		previous();
	});

	setMediaAction('nexttrack', () => {
		next();
	});

	setMediaAction('seekbackward', (details) => {
		const state = get(audioPlayer);
		if (state.audio instanceof HTMLAudioElement) {
			const skipTime = details.seekOffset ?? 15;
			seekTo(Math.max(state.audio.currentTime - skipTime, 0));
		}
	});

	setMediaAction('seekforward', (details) => {
		const state = get(audioPlayer);
		if (state.audio instanceof HTMLAudioElement) {
			const skipTime = details.seekOffset ?? 15;
			if (Number.isFinite(state.audio.duration)) {
				seekTo(Math.min(state.audio.currentTime + skipTime, state.audio.duration));
			}
		}
	});

	setMediaAction('seekto', (details) => {
		if (details.seekTime !== undefined) {
			seekTo(details.seekTime);
		}
	});

	setMediaAction('stop', () => {
		const state = get(audioPlayer);
		if (state.audio instanceof HTMLAudioElement) {
			state.audio.pause();
			seekTo(0);
			syncAudioState(state.audio);
		}
	});
}

function storedArtworkPath(song: Song) {
	return typeof song.image === 'string' && song.image && !isGeneratedArtwork(song.image)
		? song.image
		: undefined;
}

function updateMediaSessionMetadata(song: Song, artworkUrl?: string | null) {
	if (!browser || !('mediaSession' in navigator)) return;
	initMediaSession();

	const artwork: MediaImage[] = artworkUrl
		? [{ src: artworkUrl, sizes: '512x512', type: 'image/jpeg' }]
		: artworkUrl === null
			? [
					{
						src: new URL('/placeholder.png', location.href).href,
						sizes: '800x800',
						type: 'image/png'
					}
				]
			: [];

	navigator.mediaSession.metadata = new MediaMetadata({
		title: song.title || 'Unknown Title',
		artist: artistText(song) || 'Unknown Artist',
		album: song.album || 'Unknown Album',
		artwork
	});
}

function updateMediaSessionPositionState(audio: HTMLAudioElement) {
	if (!browser || !('mediaSession' in navigator) || !audio.duration || !isFinite(audio.duration))
		return;
	try {
		navigator.mediaSession.setPositionState({
			duration: audio.duration,
			playbackRate: audio.playbackRate,
			position: audio.currentTime
		});
	} catch {}
}

type QueueSourceState = QueueSnapshot['source'];

function updateQueue(items: Song[], index: number, source?: QueueSourceState) {
	queueState.set({
		items,
		currentIndex: index,
		source: source ?? { type: 'custom', id: undefined, label: undefined }
	});
	context.set(items);
}

async function getImageFile(imagePath: string, fileName = imagePath): Promise<File> {
	const response = await OPFS.get().image(imagePath);
	if (!response.ok) throw new Error('Unable to read album artwork');
	const blob = await response.blob();
	return new File([blob], fileName, { type: 'image/jpeg' });
}

async function albumArtFile(song: Song): Promise<File | undefined> {
	if (!song.image) return undefined;

	try {
		if (typeof song.image !== 'string') {
			return song.image.size
				? new File([song.image], 'album.jpg', { type: 'image/jpeg' })
				: undefined;
		}
		const image = await getImageFile(song.image, 'album.jpg');
		return image.size ? image : undefined;
	} catch (error) {
		console.error('Error uploading album art:', error);
		return undefined;
	}
}

function claim(song: Song) {
	void claimPlayback(song, () => albumArtFile(song));
}

async function resume(audio: HTMLAudioElement) {
	const song = get(activeSong);
	const request = playbackRequest;
	if ((await playAudio(audio)) && song?.id && request === playbackRequest && !ownsPlayback())
		claim(song);
}

async function sendWebhook(song: Song) {
	if (!UserSettings.webhook.enabled || !UserSettings.webhook.url) return;

	if (!get(isLoggedIn)) return;

	if (!song.image || typeof song.image !== 'string') return;

	try {
		const image = await getImageFile(song.image);
		const user = get(SavedUser);
		const formData = new FormData();
		formData.append('file', image, 'album.jpg');
		formData.append(
			'payload_json',
			JSON.stringify({
				embeds: [
					{
						title: 'Now Playing',
						description: `**${song.title}** by ${artistText(song)}`,
						color: 0x8f4a4c,
						fields: [
							{
								name: 'Album',
								value: song.album
							},
							{
								name: 'Year',
								value: song.year ? song.year.toString() : 'N/A'
							},
							{
								name: 'Track Number',
								value: song.trackNumber ? song.trackNumber.toString() : 'N/A'
							}
						],
						image: {
							url: 'attachment://album.jpg'
						}
					}
				],
				username: user?.name || 'User',
				avatar_url: `${SERVER}/public/get/pfp/${user?.id}`
			})
		);

		await fetch(UserSettings.webhook.url, {
			method: 'POST',
			body: formData
		});
	} catch (error) {
		console.error('Error sending webhook:', error);
	}
}

function audioKey(song: Song) {
	return `${song.id}.${song.ext}`;
}

async function loadAudio(song: Song): Promise<LoadedAudio | undefined> {
	const file = await openTrackFile(song);
	if (!file) return;
	const blob = file.slice(0, file.size, audioMimeType(song.ext));
	return { blob, url: URL.createObjectURL(blob) };
}

function releasePreparedAudio() {
	const prepared = preparedAudio;
	preparedAudio = null;
	void prepared?.loading.then((audio) => audio && URL.revokeObjectURL(audio.url));
}

function takePreparedAudio(song: Song) {
	if (preparedAudio?.key !== audioKey(song)) return;
	const prepared = preparedAudio;
	preparedAudio = null;
	return prepared;
}

function prepareAudio(song: Song) {
	const key = audioKey(song);
	if (preparedAudio?.key === key) return;
	releasePreparedAudio();
	const prepared: PreparedAudio = {
		key,
		loading: loadAudio(song).catch((error) => {
			console.error('Unable to prepare track:', error);
			return undefined;
		})
	};
	preparedAudio = prepared;
	void prepared.loading.then((audio) => {
		prepared.audio = audio;
	});
}

function prepareNextAudio() {
	clearTimeout(prepareTimer);
	if (!get(audioPlayer).audio?.src) return;
	const state = get(queueState);
	if (!state.items.length) {
		releasePreparedAudio();
		return;
	}
	if (state.currentIndex === state.items.length - 1 && get(loopMode) === 'off') {
		releasePreparedAudio();
		return;
	}
	const song = state.items[(state.currentIndex + 1) % state.items.length];
	const nextArtwork = storedArtworkPath(song);
	if (nextArtwork) void OPFS.getImageUrl(nextArtwork).catch(() => {});
	prepareAudio(song);
}

if (browser) {
	queueState.subscribe(() => {
		clearTimeout(prepareTimer);
		prepareTimer = setTimeout(prepareNextAudio, PREPARE_DELAY_MS);
	});
}

async function checkLyrics(song: Song, blob: Blob) {
	try {
		const stored = await OPFS.get().track(song.id);
		if (!stored) return;
		let updated = stored;
		if (stored.lyrics === undefined) {
			const { parseBlob } = await import('music-metadata');
			const metadata = await parseBlob(blob, { skipCovers: true });
			updated = await OPFS.setLyrics(song.id, embeddedLyrics(metadata.common.lyrics) ?? [], true);
		}
		const current = get(activeSong);
		if (
			current.id === song.id &&
			JSON.stringify(current.lyrics) !== JSON.stringify(updated.lyrics)
		) {
			activeSong.set({ ...current, lyrics: updated.lyrics });
		}
	} catch (error) {
		console.error('Unable to check track lyrics:', error);
	}
}

async function backfillTrackDuration(id: string, duration: number) {
	try {
		const savedDuration = await OPFS.setDurationIfMissing(id, duration);
		if (savedDuration === undefined) return;
		const updateDuration = (track: Song) =>
			track.id === id ? { ...track, duration: savedDuration } : track;
		const state = get(queueState);
		if (state.items.some((track) => track.id === id)) {
			updateQueue(state.items.map(updateDuration), state.currentIndex, state.source);
		}
		if (get(activeSong).id === id) activeSong.update(updateDuration);
		originalQueue.update((items) => items.map(updateDuration));
		await refreshLibrary();
	} catch (error) {
		console.error('Unable to save track duration:', error);
	}
}

function endSessionAfterLastTrack() {
	if (get(audioPlayer).audio?.ended) endMediaSession();
}

async function playAtIndex(index: number, startPosition = 0) {
	const state = get(queueState);
	if (!state.items.length) return;
	const length = state.items.length;
	const normalized = ((index % length) + length) % length;
	let song = state.items[normalized];
	const request = ++playbackRequest;
	const prepared = takePreparedAudio(song);
	let loaded: LoadedAudio | undefined;
	try {
		loaded = prepared?.audio ?? (await prepared?.loading) ?? (await loadAudio(song));
	} catch (error) {
		if (request !== playbackRequest) return;
		console.error('Unable to open track:', error);
		endSessionAfterLastTrack();
		toast.error(
			song.source?.kind === 'linked-folder'
				? `Could not open ${song.fileName}. Check the file and link its folder again.`
				: `Could not open ${song.fileName}.`
		);
		return;
	}
	if (!loaded) {
		if (request === playbackRequest) endSessionAfterLastTrack();
		return;
	}
	const { blob, url: audioUrl } = loaded;
	if (request !== playbackRequest) {
		URL.revokeObjectURL(audioUrl);
		return;
	}
	const latestQueue = get(queueState);
	const queue = latestQueue.items[normalized]?.id === song.id ? latestQueue : state;
	song = queue.items[normalized];
	let started: Promise<boolean> | undefined;
	audioPlayer.update((value) => {
		const audio = value.audio ?? (browser ? new Audio() : null);
		if (audio) {
			if (audio.src) holdMediaSession();
			audio.pause();
			revokeCurrentAudioUrl();
			currentAudioUrl = audioUrl;
			metadataListeners?.abort();
			metadataListeners = new AbortController();
			const { signal } = metadataListeners;
			if (!Number.isFinite(song.duration) || song.duration <= 0) {
				const readDuration = () => {
					const duration = audio.duration;
					if (!Number.isFinite(duration) || duration <= 0) return;
					audio.removeEventListener('durationchange', readDuration);
					audio.removeEventListener('loadedmetadata', readDuration);
					void backfillTrackDuration(song.id, duration);
				};
				audio.addEventListener('durationchange', readDuration, { signal });
				audio.addEventListener('loadedmetadata', readDuration, { signal });
			}
			audio.addEventListener(
				'loadedmetadata',
				() => {
					updateMediaSessionPositionState(audio);
				},
				{ once: true, signal }
			);
			audio.src = audioUrl;
			if (startPosition > 0) audio.currentTime = startPosition;
			started = playAudio(audio);
			return { ...value, audio, playing: !audio.paused, currentTime: 0, onEnded: songEnded };
		}
		return value;
	});
	curTime.set(startPosition);
	setCurTime.set(startPosition);
	updateQueue(queue.items, normalized, queue.source);
	await Promise.race([started, new Promise((resolve) => setTimeout(resolve, START_WAIT_MS))]);
	if (request === playbackRequest) {
		const queued = get(queueState).items[normalized];
		if (queued?.id === song.id) song = queued;
		activeSong.set(song);
	}
	const artworkPath = storedArtworkPath(song);
	const cachedArtwork = artworkPath && OPFS.cachedImageUrl(artworkPath);
	if (request === playbackRequest) {
		updateMediaSessionMetadata(song, artworkPath ? cachedArtwork : null);
	}
	if ((await started) && request === playbackRequest) claim(song);
	setTimeout(() => {
		statsManager.recordPlay(song, queue.source);
		recentlyPlayedManager.add(song);
		void sendWebhook(song);
		if (request !== playbackRequest) return;
		prepareNextAudio();
		void checkLyrics(song, blob);
		if (artworkPath && !cachedArtwork) void loadMediaArtwork(song, artworkPath, request);
	}, 0);
}

async function loadMediaArtwork(song: Song, path: string, request: number) {
	const url = await OPFS.getImageUrl(path).catch(() => null);
	if (request === playbackRequest) updateMediaSessionMetadata(song, url);
}

async function localStartPlayback(
	items: Song[],
	start: Song | string,
	source?: { type?: QueueSourceState['type']; id?: string; label?: string }
) {
	const unshuffled = items.filter(Boolean);
	if (!unshuffled.length) return;
	originalQueue.set(unshuffled.slice());
	const startId = typeof start === 'string' ? start : start.id;
	const startIndex = Math.max(
		unshuffled.findIndex((s) => s.id === startId),
		0
	);
	const startSong = unshuffled[startIndex];
	if (startSong.source?.kind !== 'linked-folder') prepareAudio(startSong);
	let queue = unshuffled.slice();
	if (get(shuffleEnabled) && queue.length > 1) {
		const otherSongs = queue.filter((_, i) => i !== startIndex);
		for (let i = otherSongs.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[otherSongs[i], otherSongs[j]] = [otherSongs[j], otherSongs[i]];
		}
		queue = [startSong, ...otherSongs];
	}
	updateQueue(queue, get(shuffleEnabled) ? 0 : startIndex, {
		type: source?.type ?? 'custom',
		id: source?.id,
		label: source?.label
	});
	statsManager.recordQueueStart(get(queueState).source, queue.length);
	await playAtIndex(get(shuffleEnabled) ? 0 : startIndex);
}

function localPlayQueueIndex(index: number) {
	return playAtIndex(index);
}

async function localNext() {
	const state = get(queueState);
	if (!state.items.length) return endSessionAfterLastTrack();
	const isLastTrack = state.currentIndex >= state.items.length - 1;
	if (isLastTrack && get(loopMode) === 'off') {
		audioPlayer.update((value) => {
			if (value.audio instanceof HTMLAudioElement) {
				value.audio.pause();
			}
			return { ...value, playing: false };
		});
		endSessionAfterLastTrack();
		return;
	}
	const playing = playAtIndex(state.currentIndex + 1);
	statsManager.recordSkip();
	await playing;
}

function songEnded() {
	const audio = get(audioPlayer).audio;
	if (get(loopMode) !== 'one' || !audio) return localNext();
	statsManager.recordPlay(get(activeSong), get(queueState).source);
	localSeekTo(0);
	void playAudio(audio);
}

async function localPrevious() {
	const state = get(queueState);
	if (!state.items.length) return;
	const playing = playAtIndex(state.currentIndex - 1);
	statsManager.recordSkip();
	await playing;
}

function localTogglePlay() {
	const state = get(audioPlayer);
	if (!(state.audio instanceof HTMLAudioElement)) return;
	if (!state.audio.src) {
		const queue = get(queueState);
		const song = get(activeSong);
		if (song?.id && queue.currentIndex >= 0) void playAtIndex(queue.currentIndex, get(curTime));
		return;
	}
	if (!state.audio.paused) {
		statsManager.recordPause();
		state.audio.pause();
	} else {
		statsManager.recordResume();
		resume(state.audio);
	}
	updateMediaSessionPositionState(state.audio);
}

function localSetVolumeLevel(volume: number) {
	audioPlayer.update((value) => ({ ...value, volume, changeVolume: true }));
}

function localSeekTo(time: number) {
	curTime.set(time);
	setCurTime.set(time);
	audioPlayer.update((value) => {
		if (value.audio instanceof HTMLAudioElement) {
			value.audio.currentTime = time;
			updateMediaSessionPositionState(value.audio);
			return { ...value, currentTime: time };
		}
		return value;
	});
}

export function seekBy(direction: 1 | -1) {
	const remote = get(connectTarget) ? get(remoteSnapshot) : null;
	if (remote) {
		const step = remote.duration < 30 ? 5 : 15;
		seekTo(Math.min(Math.max(remote.position + direction * step, 0), remote.duration));
		return;
	}
	const state = get(audioPlayer);
	if (!(state.audio instanceof HTMLAudioElement)) return;
	const duration = Number.isFinite(state.audio.duration) ? state.audio.duration : get(activeSong).duration;
	if (!Number.isFinite(duration) || duration <= 0) return;
	const step = duration < 30 ? 5 : 15;
	const time = state.audio.src ? state.audio.currentTime : get(curTime);
	seekTo(Math.min(Math.max(time + direction * step, 0), duration));
}

export async function playRecent(index = 0) {
	const recent = recentlyPlayedManager.get().filter(Boolean);
	if (!recent.length) return;
	const startIndex = index >= 0 && index < recent.length ? index : 0;
	await startPlayback(recent, recent[startIndex].id, { type: 'recent' });
}

export function setQueueSource(source: QueueSourceState) {
	const state = get(queueState);
	updateQueue(state.items, state.currentIndex, source);
}

function localToggleShuffle() {
	const current = get(shuffleEnabled);
	shuffleEnabled.set(!current);
	const state = get(queueState);
	if (state.items.length <= 1) return;
	const currentSong = state.items[state.currentIndex];
	if (!current) {
		const otherSongs = state.items.filter((_, i) => i !== state.currentIndex);
		for (let i = otherSongs.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[otherSongs[i], otherSongs[j]] = [otherSongs[j], otherSongs[i]];
		}
		const shuffled = [currentSong, ...otherSongs];
		updateQueue(shuffled, 0, state.source);
	} else {
		const original = get(originalQueue);
		if (!original.length) return;
		const newIndex = original.findIndex((s) => s.id === currentSong.id);
		updateQueue(original.slice(), newIndex >= 0 ? newIndex : 0, state.source);
	}
	prepareNextAudio();
}

function localToggleLoop() {
	loopMode.update((mode) => (mode === 'off' ? 'all' : mode === 'all' ? 'one' : 'off'));
	prepareNextAudio();
}

const LOOP_ORDER = ['off', 'all', 'one'] as const;

export function replaceQueue(items: Song[], index: number, source: QueueSourceState) {
	originalQueue.set(items.slice());
	updateQueue(items, index, source);
	prepareNextAudio();
}

export const localPlayer = {
	startPlayback: localStartPlayback,
	restorePlayback(items: Song[], index: number, song: Song, position: number, source: QueueSourceState) {
		originalQueue.set(items.slice());
		updateQueue(items, index, source);
		activeSong.set(song);
		curTime.set(Math.max(0, position));
		setCurTime.set(Math.max(0, position));
		const audio = get(audioPlayer).audio;
		if (audio instanceof HTMLAudioElement) {
			endMediaSession();
			audio.pause();
			audio.removeAttribute('src');
			audio.load();
			audioPlayer.update((value) => ({ ...value, playing: false, currentTime: Math.max(0, position) }));
		}
	},
	playQueueIndex: localPlayQueueIndex,
	next: localNext,
	previous: localPrevious,
	togglePlay: localTogglePlay,
	setVolumeLevel: localSetVolumeLevel,
	seekTo: localSeekTo,
	toggleShuffle: localToggleShuffle,
	toggleLoop: localToggleLoop
};

export async function startPlayback(...args: Parameters<typeof localStartPlayback>) {
	if (get(connectTarget)) connectTarget.set(null);
	return localStartPlayback(...args);
}

export function playQueueIndex(index: number) {
	return localPlayQueueIndex(index);
}

export async function next() {
	if (!routeRemote({ type: 'next' })) await localNext();
}

export async function previous() {
	if (!routeRemote({ type: 'previous' })) await localPrevious();
}

export function togglePlay() {
	if (!routeRemote({ type: 'toggle' })) localTogglePlay();
}

export function setVolumeLevel(volume: number) {
	if (!routeRemote({ type: 'volume', volume })) localSetVolumeLevel(volume);
}

export function seekTo(time: number) {
	if (!routeRemote({ type: 'seek', position: Math.max(0, time) })) localSeekTo(time);
}

export function toggleShuffle() {
	const remote = get(remoteSnapshot);
	if (!routeRemote({ type: 'shuffle', enabled: !remote?.shuffle })) localToggleShuffle();
}

export function toggleLoop() {
	const remote = get(remoteSnapshot);
	const mode = LOOP_ORDER[(LOOP_ORDER.indexOf(remote?.loop ?? 'off') + 1) % LOOP_ORDER.length];
	if (!routeRemote({ type: 'loop', mode })) localToggleLoop();
}
