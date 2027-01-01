import type { Album, Artist, Song } from '#lib/types/index.ts';
import { generatedArtwork, isGeneratedArtwork } from '#lib/artwork.ts';
import { artistKey, artistsOf, sameAlbum, sameCover, VARIOUS_ARTISTS } from '#lib/artists.ts';
import { v4 as uuidv4 } from 'uuid';

type Group = { album: Album; songs: Song[] };

function taggedArtist(album: Album, songs: Song[]) {
	const tagged = songs.filter(({ albumArtist }) => albumArtist !== undefined);
	const keys = new Set(
		tagged.map((song) => song.albumArtist || (song.artist === album.artist ? artistKey(song) : ''))
	);
	const [key] = keys;
	return keys.size === 1 && key ? key : album.artist;
}

function sharesRelease(a: Group, b: Group) {
	const songs = [...a.songs, ...b.songs];
	const places = new Set(songs.map((song) => `${song.disk || 1}:${song.trackNumber}`));
	return (
		a.album.name !== 'Unknown Album' &&
		a.album.year === b.album.year &&
		sameCover(a.album, b.album) &&
		songs.every(({ albumArtist, trackNumber }) => albumArtist === '' && trackNumber > 0) &&
		places.size === songs.length
	);
}

function sharedArtist(songs: Song[]) {
	const [first, ...rest] = songs.map(artistsOf);
	return first?.find((name) => rest.every((names) => names.includes(name))) ?? VARIOUS_ARTISTS;
}

function groupAlbums(albums: Album[], byId: Map<string, Song>) {
	const groups = new Map<string, Group[]>();
	return albums
		.flatMap((original) => {
			const songs = (original.tracks ?? []).flatMap((id) => byId.get(id) ?? []);
			const artist = taggedArtist(original, songs);
			const album = artist === original.artist ? original : { ...original, artist };
			const group = { album, songs };
			const named = groups.get(album.name) ?? [];
			const into = named.find(
				(other) => sameAlbum(other.album, album) || sharesRelease(other, group)
			);
			if (!into) {
				groups.set(album.name, [...named, group]);
				return [group];
			}
			const kept = into.album;
			into.songs = [...into.songs, ...songs];
			into.album = {
				...kept,
				artist: artistKey(kept) === artistKey(album) ? kept.artist : sharedArtist(into.songs),
				year: kept.year || album.year,
				image: isGeneratedArtwork(kept.image) ? album.image : kept.image,
				tracks: [...new Set([...(kept.tracks ?? []), ...(album.tracks ?? [])])],
				previousIds: [...(kept.previousIds ?? []), album.id, ...(album.previousIds ?? [])]
			};
			return [];
		})
		.map(({ album }) => album);
}

function groupArtists(artists: Artist[], songs: Song[], byId: Map<string, Song>) {
	const wanted = new Map<string, Song[]>();
	for (const song of songs) {
		for (const name of artistsOf(song)) {
			const own = wanted.get(name);
			if (own) own.push(song);
			else wanted.set(name, [song]);
		}
	}
	const replaced = new Map<string, Artist[]>();
	const kept = artists.filter((artist) => {
		if (wanted.has(artist.name)) return true;
		const song = artist.tracks?.map((id) => byId.get(id)).find((found) => !!found);
		const name = song && artistsOf(song)[0];
		if (!name) return true;
		replaced.set(name, [...(replaced.get(name) ?? []), artist]);
		return false;
	});
	const names = new Set(kept.map(({ name }) => name));
	const added = [...wanted.keys()]
		.filter((name) => !names.has(name))
		.map((name): Artist => ({
			id: uuidv4(),
			name,
			image: generatedArtwork(name),
			...(replaced.get(name)?.every(({ removed }) => removed) && { removed: true })
		}));
	return [...kept, ...added].map((artist) => {
		const own = wanted.get(artist.name);
		const previous = replaced
			.get(artist.name)
			?.flatMap(({ id, previousIds = [] }) => [id, ...previousIds]);
		const current = new Set(artist.tracks);
		const same = !own || (own.length === current.size && own.every(({ id }) => current.has(id)));
		if (same && !previous) return artist;
		return {
			...artist,
			...(own && {
				tracks: own.map(({ id }) => id),
				albums: [...new Set(own.map(({ album }) => album))]
			}),
			...(previous && { previousIds: [...(artist.previousIds ?? []), ...previous] })
		};
	});
}

export function regroup(library: { tracks: Song[]; albums: Album[]; artists: Artist[] }) {
	const byId = new Map(library.tracks.map((song) => [song.id, song]));
	const albums = groupAlbums(library.albums, byId);
	const artists = groupArtists(library.artists, library.tracks, byId);
	const changed = <T>(before: T[], after: T[]) =>
		before.length !== after.length || before.some((item, i) => item !== after[i]);
	return {
		albums: changed(library.albums, albums) ? albums : undefined,
		artists: changed(library.artists, artists) ? artists : undefined
	};
}
