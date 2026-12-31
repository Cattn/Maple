import { browser } from '$app/env';
//import { Peer } from 'peerjs';
import { derived, get, writable } from 'svelte/store';
import type { Friend, FriendRequests, MapleSocket, Song, User } from '#lib/types/index.ts';
import { normalizeStats, stats, statsManager, type StatsSnapshot } from './stats';
export { stats, statsManager };
import { OPFS } from '#lib/opfs.ts';
import { holdMediaSession, pauseMediaSession } from '#lib/mediaKeepAlive.ts';
import UserSettings from './preferences/usersettings';

export type QueueSource = 'none' | 'album' | 'playlist' | 'artist' | 'tracks' | 'recent' | 'custom';

export const pendingRequests = writable<FriendRequests>({ incoming: [], outgoing: [] });
export const friends = writable<Friend[]>([]);
export const onlineFriends = writable<ReadonlySet<string>>(new Set());
export const isLoggedIn = writable(false);
export const sessionReady = writable(false);
/** The "socket" preference. socketManager connects or disconnects whenever it changes. */
export const socketEnabled = writable(UserSettings.preferences.socket);
/** The "p2p" preference. While it's off this device doesn't register, so it can't send or receive. */
export const p2pEnabled = writable(UserSettings.preferences.p2p);
export const connectEnabled = writable(UserSettings.preferences.connect);
export const switchMode = writable(UserSettings.preferences.switchMode);
export const switchToasts = writable(UserSettings.preferences.switchToasts);
export type AppInstallPromptEvent = Event & {
	prompt(): Promise<void>;
	userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
};
export const appInstallPrompt = writable<AppInstallPromptEvent | null>(null);
export const appInstalled = writable(false);
export const appUpdateReady = writable<ServiceWorkerRegistration | null>(null);
if (browser) {
	window.addEventListener('beforeinstallprompt', (event) => {
		event.preventDefault();
		appInstallPrompt.set(event as AppInstallPromptEvent);
	});
	window.addEventListener('appinstalled', () => {
		appInstallPrompt.set(null);
		appInstalled.set(true);
	});
}
export const socket = writable<MapleSocket | null>(null);
//export const UserPeer = writable(null as Peer | null);
export const searchType = writable('tracks');
export const sortCache: Record<
	string,
	{ items: unknown[]; sortKey: string; descending: boolean; sorted: unknown[] }
> = {};
export const SavedUser = writable<User | null>(null);
export let accountRevision = 0;

export function clearAccount() {
	accountRevision++;
	isLoggedIn.set(false);
	SavedUser.set(null);
	friends.set([]);
	onlineFriends.set(new Set());
	pendingRequests.set({ incoming: [], outgoing: [] });
}
export const activeSong = writable({} as Song);
export const context = writable([] as Song[]);
export type QueueSnapshot = {
	items: Song[];
	currentIndex: number;
	source: { type: QueueSource; id?: string; label?: string; edited?: boolean };
};
export const queueState = writable<QueueSnapshot>({
	items: [],
	currentIndex: -1,
	source: { type: 'none' }
});
export const loopMode = writable<'off' | 'all' | 'one'>('all');
export const shuffleEnabled = writable(false);
export const originalQueue = writable<Song[]>([]);
export const recentlyPlayed = writable<Song[]>([]);
export const collapsed = writable(false);
// let currentTime = $derived($audioPlayer.audio?.currentTime ?? 0);
export const curTime = writable(0);
export const setCurTime = writable(0);
export const hideTips = writable(false);
hideTips.subscribe((value) => {
	if (value) {
		if (browser) {
			localStorage.setItem('hideTips', 'true');
		}
	}
});
export const isSmallDevice = writable(false);
function storedVolume() {
	if (!browser) return 100;
	const parsed = parseInt(localStorage.getItem('volume') ?? '100', 10);
	return Number.isFinite(parsed) ? Math.min(100, Math.max(0, parsed)) : 100;
}
const initialVolume = storedVolume();
const initialAudio = browser ? new Audio() : null;
if (initialAudio) {
	initialAudio.volume = initialVolume / 100;
}
export const audioPlayer = writable({
	audio: initialAudio,
	onEnded: () => {},
	playing: false,
	volume: initialVolume,
	currentTime: 0,
	changeVolume: false
});
export const recentlyPlayedManager = {
	add: (value: Song) => {
		recentlyPlayed.update((current) => {
			if (current[0]?.id === value.id) return current;
			const updated = [value, ...current.filter((song) => song?.id !== value.id)].slice(0, 10);
			if (browser) {
				localStorage.setItem('recentlyPlayed', JSON.stringify(updated));
			}
			return updated;
		});
	},
	load: () => {
		if (!browser) return;
		const stored = localStorage.getItem('recentlyPlayed') || '[]';
		if (stored === JSON.stringify(get(recentlyPlayed))) return;
		recentlyPlayed.set(JSON.parse(stored));
	},
	remove: (id: string) => {
		recentlyPlayed.update((current) => {
			const updated = current.filter((song) => song?.id !== id);
			if (updated.length === current.length) return current;
			if (browser) {
				localStorage.setItem('recentlyPlayed', JSON.stringify(updated));
			}
			return updated;
		});
	},
	clear: () => {
		if (browser) localStorage.removeItem('recentlyPlayed');
		recentlyPlayed.set([]);
	},
	get: () => {
		if (!browser) return [];
		return get(recentlyPlayed);
	}
};

let endedHandler: ((this: HTMLAudioElement, ev: Event) => void) | null = null;
let durationChangeHandler: ((this: HTMLAudioElement, ev: Event) => void) | null = null;
let listenersBoundTo: HTMLAudioElement | null = null;

export function syncAudioState(audio: HTMLAudioElement) {
	if (get(audioPlayer).audio !== audio) return;
	const playing = !audio.paused && !audio.ended && !audio.error;
	if (audio.error || (audio.paused && !audio.ended)) pauseMediaSession();
	const time = audio.src ? audio.currentTime : get(curTime);
	audioPlayer.update((state) => ({ ...state, playing, currentTime: time }));
	curTime.set(time);
	setCurTime.set(time);
	if ('mediaSession' in navigator) {
		navigator.mediaSession.playbackState = audio.src ? (playing ? 'playing' : 'paused') : 'none';
	}
}

const playbackEvents = ['play', 'pause', 'ended', 'error'];
const PAUSE_FLUSH_DELAY_MS = 500;
let pauseFlushTimer: ReturnType<typeof setTimeout> | undefined;

function flushStatsWhenIdle() {
	clearTimeout(pauseFlushTimer);
	pauseFlushTimer = setTimeout(() => {
		if (listenersBoundTo?.paused) flushStats();
	}, PAUSE_FLUSH_DELAY_MS);
}

const playbackStateHandler = (event: Event) => {
	if (listenersBoundTo) syncAudioState(listenersBoundTo);
	if (event.type === 'pause' || event.type === 'ended') {
		flushStatsWhenIdle();
	}
};

export const currentDuration = derived(audioPlayer, ($audioPlayer) => {
	return $audioPlayer.audio?.duration ?? 0;
});

let currentTime = 0;
let lastListenTime = 0;
let lastListenSongId = '';

function bindAudioListeners(audio: HTMLAudioElement) {
	if (listenersBoundTo === audio) return;

	if (listenersBoundTo) {
		for (const event of playbackEvents) {
			listenersBoundTo.removeEventListener(event, playbackStateHandler);
		}
		listenersBoundTo.removeEventListener('playing', holdMediaSession);
		if (endedHandler) {
			listenersBoundTo.removeEventListener('ended', endedHandler);
			endedHandler = null;
		}
		listenersBoundTo.ontimeupdate = null;
		if (durationChangeHandler) {
			listenersBoundTo.removeEventListener('durationchange', durationChangeHandler);
			durationChangeHandler = null;
		}
	}

	listenersBoundTo = audio;
	for (const event of playbackEvents) {
		audio.addEventListener(event, playbackStateHandler);
	}
	audio.addEventListener('playing', holdMediaSession);

	endedHandler = () => {
		get(audioPlayer).onEnded();
	};
	audio.addEventListener('ended', endedHandler);

	audio.ontimeupdate = () => {
		const player = get(audioPlayer);
		currentTime = player.audio?.currentTime ?? 0;
		if (player.playing) {
			curTime.set(player.audio?.currentTime ?? currentTime);
			setCurTime.set(player.audio?.currentTime ?? currentTime);
		}
		const song = get(activeSong);
		const state = get(queueState);
		if (player.playing && song?.id) {
			if (song.id !== lastListenSongId) {
				lastListenSongId = song.id;
				lastListenTime = player.audio?.currentTime ?? 0;
			} else {
				const nextTime = player.audio?.currentTime ?? 0;
				const delta = nextTime - lastListenTime;
				lastListenTime = nextTime;
				if (delta > 0 && delta <= 2.5) {
					statsManager.recordListeningSeconds(song, state.source, delta);
				}
			}
		}
	};

	durationChangeHandler = () => {
		audioPlayer.update((state) => ({ ...state }));
	};
	audio.addEventListener('durationchange', durationChangeHandler);
}

audioPlayer.subscribe((value) => {
	if (!browser || !(value.audio instanceof HTMLAudioElement)) return;

	if (value.changeVolume) {
		if (value.volume !== undefined) {
			value.audio.volume = value.volume / 100;
			localStorage.setItem('volume', value.volume.toString());
		}
		value.changeVolume = false;
		return;
	}

	bindAudioListeners(value.audio);
});

if (browser) {
	document.addEventListener('visibilitychange', () => {
		if (document.visibilityState === 'hidden') {
			flushStats();
			return;
		}
		const audio = get(audioPlayer).audio;
		if (document.visibilityState === 'visible' && audio) syncAudioState(audio);
	});
	window.addEventListener('pagehide', flushStats);
}
function createTitle() {
	const { subscribe, set } = writable('');

	return {
		subscribe,
		set: (value: string) => {
			set(`${value} • Maple`);
		},
		clear: () => {
			set('Maple');
		}
	};
}

function loadPreferences() {
	return {
		load: () => {
			if (browser) {
				const storedVolume = localStorage.getItem('volume');
				const volume = parseInt(storedVolume ?? '100');
				if (storedVolume) {
					audioPlayer.update((state) => ({ ...state, volume: volume, changeVolume: true }));
				}
			}
		}
	};
}

export const loadPreferencesStore = loadPreferences();

export const title = createTitle();

if (browser) {
	const storedhideTips = localStorage.getItem('hideTips');
	if (storedhideTips && storedhideTips === 'true') {
		hideTips.set(true);
	} else {
		hideTips.set(false);
	}

	localStorage.removeItem('UserInfo');

	recentlyPlayedManager.load();
}

const STATS_SAVE_INTERVAL_MS = 12_000;
let statsReady = false;
export const statsLoaded = writable(false);
let statsSaveTimer: ReturnType<typeof setTimeout> | null = null;
let pendingStats: StatsSnapshot | null = null;

export function flushStats() {
	if (statsSaveTimer !== null) {
		clearTimeout(statsSaveTimer);
		statsSaveTimer = null;
	}
	if (!browser || !statsReady || !pendingStats) return;
	const snapshot = pendingStats;
	pendingStats = null;
	void OPFS.saveStats(snapshot);
}

function scheduleStatsSave(value: StatsSnapshot) {
	pendingStats = value;
	if (statsSaveTimer === null) {
		statsSaveTimer = setTimeout(flushStats, STATS_SAVE_INTERVAL_MS);
	}
}

const loadStats = async () => {
	if (!browser) return;
	const stored = await OPFS.getStats();
	if (stored) {
		stats.set(normalizeStats(stored));
	}
	statsReady = true;
	statsLoaded.set(true);
};
loadStats();

stats.subscribe((value) => {
	if (browser && statsReady) {
		scheduleStatsSave(value);
	}
});

friends.subscribe((value) => {
	statsManager.setFriendsCount(value.length);
});
