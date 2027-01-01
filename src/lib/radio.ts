import { artistText } from '#lib/artists.ts';
import { IFS } from '#lib/ifs.ts';
import { findMix, savedMixes } from '#lib/mixes.ts';
import { LIBRARY_CHANGED_EVENT, OPFS } from '#lib/opfs.ts';
import UserSettings from '#lib/preferences/usersettings.ts';
import { stats } from '#lib/store.ts';
import type { Playlist, Song } from '#lib/types/index.ts';
import { get } from 'svelte/store';

export const RADIO_FILE = '.maple-radio.json';
const WRITE_DELAY_MS = 1000;

type RadioTrack = {
	id: string;
	path: string[];
	title: string;
	artist: string;
	album: string;
	duration: number;
};

type RadioStation = { id: string; name: string; tracks: 'all' | string[] };

export type RadioFile = {
	version: 1;
	folder: { id: string; name: string };
	updatedAt: string;
	tracks: RadioTrack[];
	stations: RadioStation[];
};

export function buildRadioFile(
	folder: { id: string; name: string },
	songs: Song[],
	playlists: Pick<Playlist, 'id' | 'name' | 'tracks'>[],
	library: boolean
): RadioFile {
	const tracks: RadioTrack[] = [];
	for (const song of songs) {
		const source = song.source;
		if (source?.kind !== 'linked-folder' || source.folderId !== folder.id) continue;
		tracks.push({
			id: song.id,
			path: source.path,
			title: song.title,
			artist: artistText(song),
			album: song.album,
			duration: song.duration
		});
	}
	const here = new Set(tracks.map(({ id }) => id));
	const stations: RadioStation[] = library
		? [{ id: 'library', name: 'Library', tracks: 'all' }]
		: [];
	for (const playlist of playlists) {
		stations.push({
			id: playlist.id,
			name: playlist.name,
			tracks: (playlist.tracks ?? []).filter((id) => here.has(id))
		});
	}
	return { version: 1, folder, updatedAt: new Date().toISOString(), tracks, stations };
}

export async function grantRadioAccess(): Promise<boolean> {
	let all = true;
	for (const folder of get(IFS.linkedFolders)) {
		try {
			await IFS.requestWriteAccess(folder.id);
		} catch {
			all = false;
		}
	}
	return all;
}

export async function radioNeedsAccess(): Promise<boolean> {
	for (const folder of get(IFS.linkedFolders)) {
		if (!(await IFS.canWrite(folder.id).catch(() => false))) return true;
	}
	return false;
}

export async function writeRadioFiles(): Promise<void> {
	if (!UserSettings.preferences.inGameRadio) return;
	const folders = get(IFS.linkedFolders);
	if (!folders.length) return;
	const [songs, playlists] = await Promise.all([OPFS.get().tracks(), OPFS.get().playlists()]);
	const mixes = get(savedMixes).flatMap(({ id }) => {
		const mix = findMix(id, songs, get(stats));
		return mix ? [{ id, name: mix.title, tracks: mix.songs.map((song) => song.id) }] : [];
	});
	for (const folder of folders) {
		try {
			if (!(await IFS.canWrite(folder.id))) continue;
			const file = buildRadioFile(
				{ id: folder.id, name: folder.handle.name },
				songs,
				[...playlists, ...mixes],
				UserSettings.preferences.libraryRadio
			);
			const handle = await folder.handle.getFileHandle(RADIO_FILE, { create: true });
			const writable = await handle.createWritable();
			try {
				await writable.write(JSON.stringify(file));
				await writable.close();
			} catch (error) {
				await writable.abort().catch(() => {});
				throw error;
			}
		} catch (error) {
			console.warn(
				`In-game radio: could not update ${RADIO_FILE} in “${folder.handle.name}”`,
				error
			);
		}
	}
}

let timer: ReturnType<typeof setTimeout> | undefined;

export function scheduleRadioWrite() {
	if (!UserSettings.preferences.inGameRadio) return;
	clearTimeout(timer);
	timer = setTimeout(() => void writeRadioFiles(), WRITE_DELAY_MS);
}

export function startRadio(): () => void {
	window.addEventListener(LIBRARY_CHANGED_EVENT, scheduleRadioWrite);
	const stops = [IFS.linkedFolders, savedMixes].map((store) => store.subscribe(scheduleRadioWrite));
	return () => {
		window.removeEventListener(LIBRARY_CHANGED_EVENT, scheduleRadioWrite);
		for (const stop of stops) stop();
		clearTimeout(timer);
	};
}
