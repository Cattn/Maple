import type { IAudioMetadata } from 'music-metadata';
import type { Album, Song } from '#lib/types/index.ts';

type Credited = { artist?: string; artists?: string[] };

export const VARIOUS_ARTISTS = 'Various Artists';

export function splitArtists(text = ''): string[] {
	const names = text.split(';').map((name) => name.trim());
	return [...new Set(names.filter(Boolean))];
}

export function artistsOf(item: Credited): string[] {
	return item.artists?.length ? item.artists : splitArtists(item.artist);
}

export const formatArtists = (text?: string) => splitArtists(text).join(', ');
export const artistText = (item: Credited) => artistsOf(item).join(', ');
export const artistKey = (item: Credited) => artistsOf(item).join('; ');

function slashedName({ native, quality }: IAudioMetadata, frames: string[]) {
	for (const type of ['ID3v2.3', 'ID3v2.2']) {
		const values = (native[type] ?? []).filter(({ id }) => frames.includes(id));
		const separate = quality?.warnings.some(({ message }) =>
			frames.some((frame) => message.includes(`${frame} uses non standard null-separator`))
		);
		if (values.length > 1 && !separate) return [values.map(({ value }) => value).join('/')];
	}
}

export function readArtists(metadata: IAudioMetadata): Pick<Song, 'artists' | 'albumArtist'> {
	const { common } = metadata;
	const names =
		slashedName(metadata, ['TPE1', 'TP1']) ??
		((common.artists?.length ?? 0) > 1 ? common.artists! : [common.artist ?? '']);
	const artists = [...new Set(names.flatMap(splitArtists))];
	const albumArtists =
		slashedName(metadata, ['TPE2', 'TP2']) ?? common.albumartists ?? [common.albumartist ?? ''];
	return {
		...(artists.join(';') === splitArtists(common.artist).join(';') ? {} : { artists }),
		albumArtist: [...new Set(albumArtists.flatMap(splitArtists))].join('; ')
	};
}

export function albumArtistOf(song: Song) {
	return song.albumArtist || artistKey(song) || song.artist;
}

export function sameAlbum(a: Omit<Album, 'id'>, b: Omit<Album, 'id'>) {
	return (
		a.name === b.name &&
		artistKey(a) === artistKey(b) &&
		(a.artist !== VARIOUS_ARTISTS || a.year === b.year || sameCover(a, b))
	);
}

export function sameCover(a: Pick<Album, 'image'>, b: Pick<Album, 'image'>) {
	return (
		typeof a.image === 'string' && a.image.startsWith('/images/cover-') && a.image === b.image
	);
}

export function artistTotals(totals: Record<string, number>, songs: Song[]) {
	const known = new Map<string, string | null>();
	for (const song of songs) {
		const key = artistKey(song);
		known.set(song.artist, known.has(song.artist) && known.get(song.artist) !== key ? null : key);
	}
	const split: Record<string, number> = {};
	for (const [credit, total] of Object.entries(totals)) {
		for (const name of splitArtists(known.get(credit) ?? credit)) {
			split[name] = (split[name] ?? 0) + total;
		}
	}
	return split;
}
