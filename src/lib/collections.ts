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

export async function collectionSongs(kind: CollectionKind, id: string): Promise<Song[]> {
	const byId = new Map((await OPFS.get().tracks()).map((song) => [song.id, song]));
	const pick = (ids: string[] = []) =>
		[...new Set(ids)].map((trackId) => byId.get(trackId)).filter((song): song is Song => !!song);
	if (kind === 'album') return pick((await OPFS.get().album(id))?.tracks).sort(albumOrder);
	if (kind === 'playlist') return pick((await OPFS.get().playlist(id))?.tracks);
	return pick((await OPFS.get().artist(id))?.tracks).sort((a, b) => a.title.localeCompare(b.title));
}
