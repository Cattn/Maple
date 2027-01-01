import { OPFS } from './opfs';
import type { Song, Playlist, Artist, Album } from './types';
import { browser } from '$app/env';
import { toast } from '#lib/toast.ts';
import { recentlyPlayedManager } from './store';
import { reportTrackCount } from './devices';

let tracksState: Song[] = $state([]);
let playlistsState: Playlist[] = $state([]);
let artistsState: Artist[] = $state([]);
let albumsState: Album[] = $state([]);
let libraryLoaded = $state(false);

async function initialize() {
	void OPFS.requestPersistentStorage();

	for (let attempt = 0; attempt < 3; attempt++) {
		try {
			const [loadedTracks, loadedPlaylists, loadedArtists, loadedAlbums] = await Promise.all([
				OPFS.get().tracks(),
				OPFS.get().playlists(),
				OPFS.get().artists(),
				OPFS.get().albums()
			]);
			tracksState = loadedTracks;
			playlistsState = loadedPlaylists;
			artistsState = loadedArtists;
			albumsState = loadedAlbums;

			const expected = OPFS.expectedLibrarySize();
			if (tracksState.length > 0) {
				OPFS.rememberLibrarySize(tracksState.length);
				return;
			}
			if (expected > 0 && attempt < 2) {
				console.warn(`OPFS: library empty on attempt ${attempt + 1}, retrying`);
				OPFS.invalidateLibraryCache();
				await new Promise((resolve) => setTimeout(resolve, 200 * (attempt + 1)));
				continue;
			}
			if (expected > 0 && tracksState.length === 0) {
				console.error(`OPFS: expected ${expected} tracks but library is empty`);
				toast.error(
					`Library data is missing (${expected} tracks). The browser may have cleared storage — please re-upload.`
				);
			}
			recentlyPlayedManager.clear();
			return;
		} catch (error) {
			console.error('Failed to initialize tracks and playlists:', error);
			if (attempt === 2) return;
			await new Promise((resolve) => setTimeout(resolve, 200 * (attempt + 1)));
		}
	}
}

export async function refreshLibrary() {
	try {
		const [loadedTracks, loadedPlaylists, loadedArtists, loadedAlbums] = await Promise.all([
			OPFS.get().tracks(),
			OPFS.get().playlists(),
			OPFS.get().artists(),
			OPFS.get().albums()
		]);
		tracksState = loadedTracks;
		playlistsState = loadedPlaylists;
		artistsState = loadedArtists;
		albumsState = loadedAlbums;
		if (tracksState.length > 0) {
			OPFS.rememberLibrarySize(tracksState.length);
		} else {
			recentlyPlayedManager.clear();
		}
	} catch (error) {
		console.error('Failed to refresh library:', error);
	}
}

let storageCheckTimer: ReturnType<typeof setTimeout> | null = null;
let storageCheckInFlight: Promise<void> | null = null;

async function checkLibraryStorage() {
	if (document.visibilityState !== 'visible') return;
	if (storageCheckInFlight) return storageCheckInFlight;
	storageCheckInFlight = (async () => {
		try {
			recentlyPlayedManager.load();
			if (await OPFS.libraryExists()) return;
			tracksState = [];
			playlistsState = [];
			artistsState = [];
			albumsState = [];
			recentlyPlayedManager.clear();
			OPFS.rememberLibrarySize(0);
		} catch (error) {
			console.error('Failed to check library storage:', error);
		} finally {
			storageCheckInFlight = null;
		}
	})();
	return storageCheckInFlight;
}

function scheduleLibraryStorageCheck() {
	if (document.visibilityState !== 'visible') return;
	if (storageCheckTimer !== null) clearTimeout(storageCheckTimer);
	storageCheckTimer = setTimeout(() => {
		storageCheckTimer = null;
		void checkLibraryStorage();
	}, 150);
}

if (browser) {
	initialize()
		.then(() => (libraryLoaded = true))
		.then(checkLibraryStorage)
		.then(async () => {
			if (tracksState.every(({ albumArtist }) => albumArtist !== undefined)) return;
			const { upgradeLibrary } = await import('./upgrade');
			await upgradeLibrary();
		})
		.catch((error) => {
			console.error('Initialization failed:', error);
		});
	window.addEventListener('storage', scheduleLibraryStorageCheck);
	window.addEventListener('focus', scheduleLibraryStorageCheck);
	document.addEventListener('visibilitychange', scheduleLibraryStorageCheck);

	// update the track count whenever the library is loaded
	$effect.root(() => {
		$effect(() => {
			if (libraryLoaded) reportTrackCount(tracksState.length);
		});
	});
}

export const tracks = () => tracksState;
export const playlists = () => playlistsState;
export const artists = () => artistsState;
export const albums = () => albumsState;
export const isLibraryLoaded = () => libraryLoaded;
