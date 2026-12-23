import { OPFS } from './opfs';
import type { Song } from './types';

export const DEFAULT_PLAYLIST_NAME = 'My Playlist';

export type CollectionKind = 'album' | 'playlist' | 'artist';

function albumOrder(a: Song, b: Song) {
	return (
		(a.disk || 1) - (b.disk || 1) ||
		(a.trackNumber || 0) - (b.trackNumber || 0) ||
		a.title.localeCompare(b.title)
	);
}

export type CollectionItem = Song & { position: number; number?: number; disc?: number };

export function albumItems(songs: Song[]): CollectionItem[] {
	const ordered = [...songs].sort(albumOrder);
	const tagged = new Set(ordered.map((song) => song.disk).filter((disk) => disk > 0)).size > 1;
	const repeats = new Map<number, number>();
	const discs = new Map<string, number>();
	for (const song of ordered) {
		const track = song.trackNumber || 0;
		const seen = track > 0 ? (repeats.get(track) ?? 0) + 1 : 1;
		repeats.set(track, seen);
		discs.set(song.id, tagged ? song.disk || 1 : seen);
	}
	const discOf = (song: Song) => discs.get(song.id)!;
	const multiDisc = new Set(discs.values()).size > 1;
	return ordered
		.sort((a, b) => discOf(a) - discOf(b) || albumOrder(a, b))
		.map((song, index) => ({
			...song,
			position: index + 1,
			number: song.trackNumber || index + 1,
			disc: multiDisc ? discOf(song) : undefined
		}));
}

export async function collectionSongs(kind: CollectionKind, id: string): Promise<Song[]> {
	const byId = new Map((await OPFS.get().tracks()).map((song) => [song.id, song]));
	const pick = (ids: string[] = []) =>
		[...new Set(ids)].map((trackId) => byId.get(trackId)).filter((song): song is Song => !!song);
	if (kind === 'album') return pick((await OPFS.get().album(id))?.tracks).sort(albumOrder);
	if (kind === 'playlist') return pick((await OPFS.get().playlist(id))?.tracks);
	return pick((await OPFS.get().artist(id))?.tracks).sort((a, b) => a.title.localeCompare(b.title));
}
