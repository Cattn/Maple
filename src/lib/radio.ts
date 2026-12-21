import { IFS } from '$lib/ifs';
import { OPFS } from '$lib/opfs';
import type { Playlist, Song } from '$lib/types';
import { get } from 'svelte/store';
export async function buildRadioFile(folderId: string, folderName: string, songs: Song[], playlists: Playlist[], library = true) {
	const tracks = songs.filter((song) => song.source?.kind === 'linked-folder' && song.source.folderId === folderId);
	const ids = new Set(tracks.map((song) => song.id));
	return { version: 1, folder: { id: folderId, name: folderName }, updatedAt: new Date().toISOString(), tracks: tracks.map((song) => { const source = song.source; return { id: song.id, path: source?.kind === 'linked-folder' ? source.path : [], title: song.title, artist: song.artist, album: song.album, duration: song.duration }; }), stations: [...(library ? [{ id: 'library', name: 'Library', tracks: 'all' }] : []), ...playlists.filter((playlist) => playlist.radio).map((playlist) => ({ id: playlist.id, name: playlist.name, tracks: (playlist.tracks ?? []).filter((id) => ids.has(id)) }))] };
}
export async function writeRadioFiles(library = true) {
	const [songs, playlists] = await Promise.all([OPFS.get().tracks(), OPFS.get().playlists()]);
	const folders = get(IFS.linkedFolders);
	for (const folder of folders) try {
		const handle = await IFS.requestWriteAccess(folder.id);
		const writable = await (await handle.getFileHandle('.maple-radio.json', { create: true })).createWritable();
		await writable.write(JSON.stringify(await buildRadioFile(folder.id, folder.handle.name, songs, playlists, library)));
		await writable.close();
	} catch {}
}
