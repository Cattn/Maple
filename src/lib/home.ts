import { get } from 'svelte/store';
import type { Album, Artist, Friend, Playlist, Song } from '#lib/types/index.ts';
import { dayKey, type StatsSnapshot } from '#lib/stats.ts';
import type { SourceVisit } from '#lib/session.ts';
import { albumItems, type CollectionKind } from '#lib/collections.ts';
import { artistText, artistTotals } from '#lib/artists.ts';
import { isGeneratedArtwork } from '#lib/artwork.ts';
import { startPlayback } from '#lib/player.ts';
import { shuffleEnabled } from '#lib/store.ts';

export type Library = {
	tracks: Song[];
	albums: Album[];
	artists: Artist[];
	playlists: Playlist[];
};

export function findSource<T extends Album | Artist>(items: T[], id: string): T | undefined {
	return items.find((item) => item.id === id || item.previousIds?.includes(id));
}

export type HomeCard = {
	kind: CollectionKind;
	item: Album | Artist | Playlist;
	caption: string;
};

export type History = Pick<
	StatsSnapshot,
	'perSongPlayCount' | 'perArtistPlayCount' | 'songLastPlayedAt' | 'dateAdded'
>;

export const DAY = 86_400_000;
const ROW_SIZE = 8;
const NEW_FOR_DAYS = 30;

export const countSongs = (count: number) =>
	`${count.toLocaleString()} ${count === 1 ? 'song' : 'songs'}`;

export function dailyShuffle<T>(items: T[], salt: string, now: number): T[] {
	let seed = Math.floor(now / DAY);
	for (const char of salt) seed = Math.imul(seed ^ char.codePointAt(0)!, 0x01000193);
	const random = () => {
		seed = (seed + 0x6d2b79f5) | 0;
		let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
		return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
	};
	const result = items.slice();
	for (let i = result.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1));
		[result[i], result[j]] = [result[j], result[i]];
	}
	return result;
}

const albumCard = (album: Album): HomeCard => ({
	kind: 'album',
	item: album,
	caption: artistText(album)
});

function newest(album: Album, times: Record<string, string>) {
	let latest = 0;
	for (const id of album.tracks ?? []) latest = Math.max(latest, Date.parse(times[id] ?? '') || 0);
	return latest;
}

function albumsByTime(albums: Album[], times: Record<string, string>, after = 0) {
	return albums
		.map((album) => ({ album, at: newest(album, times) }))
		.filter(({ at }) => at > after)
		.sort((a, b) => b.at - a.at)
		.map(({ album }) => album);
}

export function jumpBackIn(library: Library, visits: SourceVisit[], history: History): HomeCard[] {
	const cards = new Map<string, HomeCard>();
	const present = new Set(library.tracks.map(({ id }) => id));
	for (const { kind, id } of visits) {
		if (kind === 'album') {
			const album = findSource(library.albums, id);
			if (album && !cards.has(album.id)) cards.set(album.id, albumCard(album));
			continue;
		}
		const item =
			kind === 'playlist'
				? library.playlists.find((entry) => entry.id === id)
				: findSource(library.artists, id);
		if (!item || cards.has(item.id)) continue;
		const count = (item.tracks ?? []).filter((track) => present.has(track)).length;
		if (count) cards.set(item.id, { kind, item, caption: countSongs(count) });
	}
	for (const album of albumsByTime(library.albums, history.songLastPlayedAt)) {
		if (cards.size >= ROW_SIZE) break;
		if (!cards.has(album.id)) cards.set(album.id, albumCard(album));
	}
	return [...cards.values()].slice(0, ROW_SIZE);
}

export function newAlbums(albums: Album[], history: History, now = Date.now()): HomeCard[] {
	return albumsByTime(albums, history.dateAdded, now - NEW_FOR_DAYS * DAY)
		.slice(0, ROW_SIZE)
		.map(albumCard);
}

export function startedAlbums(library: Library, history: History): HomeCard[] {
	const present = new Set(library.tracks.map(({ id }) => id));
	return albumsByTime(library.albums, history.songLastPlayedAt).flatMap((album) => {
		const ids = (album.tracks ?? []).filter((id) => present.has(id));
		const heard = ids.filter((id) => history.perSongPlayCount[id]).length;
		if (ids.length < 3 || !heard || heard === ids.length) return [];
		return [{ ...albumCard(album), caption: `${heard} of ${ids.length} played` }];
	});
}

export type Spotlight = { artist: Artist; songs: Song[] };

export function spotlight(
	library: Library,
	history: History,
	skip: Set<string>,
	now = Date.now()
): Spotlight | null {
	const byId = new Map(library.tracks.map((song) => [song.id, song]));
	const songsOf = (artist: Artist) =>
		(artist.tracks ?? []).map((id) => byId.get(id)).filter((song): song is Song => !!song);
	const artist = dailyShuffle(library.artists, 'spotlight', now).find(
		(entry) => !skip.has(entry.name) && songsOf(entry).length >= 3
	);
	if (!artist) return null;
	const plays = (song: Song) => history.perSongPlayCount[song.id] ?? 0;
	const songs = dailyShuffle(songsOf(artist), artist.name, now).sort((a, b) => plays(b) - plays(a));
	return { artist, songs };
}

export type WeekDay = { key: string; short: string; name: string; seconds: number };

export function listeningWeek(days: Record<string, number>, now = Date.now()): WeekDay[] {
	return Array.from({ length: 7 }, (_, i) => {
		const date = new Date(now);
		date.setDate(date.getDate() - (6 - i));
		const key = dayKey(date);
		return {
			key,
			short: date.toLocaleDateString(undefined, { weekday: 'narrow' }),
			name: i === 6 ? 'Today' : date.toLocaleDateString(undefined, { weekday: 'long' }),
			seconds: days[key] ?? 0
		};
	});
}

export function topArtists({ artists, tracks }: Library, history: History): HomeCard[] {
	const totals = artistTotals(history.perArtistPlayCount, tracks);
	const ranked = artists
		.map((artist) => ({ artist, plays: totals[artist.name] ?? 0 }))
		.filter(({ plays }) => plays > 0)
		.sort((a, b) => b.plays - a.plays);
	if (ranked.length < 3) return [];
	return ranked.slice(0, ROW_SIZE).map(({ artist, plays }) => ({
		kind: 'artist',
		item: artist,
		caption: `${plays.toLocaleString()} ${plays === 1 ? 'play' : 'plays'}`
	}));
}

export function pickAlbums(albums: Album[], now = Date.now()): HomeCard[] {
	return dailyShuffle(albums, 'albums', now).slice(0, ROW_SIZE).map(albumCard);
}

export function searchLibrary(library: Library, query: string) {
	const needle = query.trim().toLowerCase();
	const words = needle.split(/\s+/).filter(Boolean);
	const starts = (text: string, word: string) => {
		for (let at = text.indexOf(word); at >= 0; at = text.indexOf(word, at + 1)) {
			if (at === 0 || !/[\p{L}\p{N}]/u.test(text[at - 1])) return true;
		}
		return false;
	};
	const find = <T>(
		items: T[],
		name: (item: T) => string,
		extra: (item: T) => string,
		limit: number
	) => {
		const matches: { item: T; rank: number }[] = [];
		for (const item of items) {
			const label = (name(item) ?? '').toLowerCase();
			const text = `${label} ${extra(item).toLowerCase()}`;
			if (!words.every((word) => text.includes(word))) continue;
			const rank = label.startsWith(needle)
				? 0
				: words.every((word) => starts(label, word))
					? 1
					: words.every((word) => starts(text, word))
						? 2
						: 3;
			matches.push({ item, rank });
		}
		return matches
			.sort((a, b) => a.rank - b.rank)
			.slice(0, limit)
			.map(({ item }) => item);
	};
	const songs = find(
		library.tracks,
		(t) => t.title,
		(t) => `${artistText(t)} ${t.album}`,
		12
	);
	const cards: HomeCard[] = [
		...find(
			library.artists,
			(a) => a.name,
			() => '',
			6
		).map((item) => ({
			kind: 'artist' as const,
			item,
			caption: 'Artist'
		})),
		...find(
			library.albums,
			(a) => a.name,
			artistText,
			12
		).map(albumCard),
		...find(
			library.playlists,
			(p) => p.name,
			(p) => p.description ?? '',
			6
		).map((item) => ({
			kind: 'playlist' as const,
			item,
			caption: 'Playlist'
		}))
	];
	return { songs, cards };
}

export function friendActivity(friends: Friend[]) {
	return friends
		.flatMap((friend) => {
			const { current, lastPlayed } = friend.listening ?? {};
			const track = current ?? lastPlayed;
			return track ? [{ friend, track, live: !!current?.playing, at: lastPlayed?.playedAt }] : [];
		})
		.sort((a, b) => Number(b.live) - Number(a.live) || (b.at ?? '').localeCompare(a.at ?? ''));
}

export function shortAgo(at: string | number | null | undefined, now: number) {
	const time = typeof at === 'number' ? at : Date.parse(at ?? '');
	if (!Number.isFinite(time)) return '';
	const minutes = Math.floor(Math.max(0, now - time) / 60_000);
	if (minutes < 1) return 'now';
	if (minutes < 60) return `${minutes}m`;
	if (minutes < 1440) return `${Math.floor(minutes / 60)}h`;
	const days = Math.floor(minutes / 1440);
	return days < 7
		? `${days}d`
		: days < 365
			? `${Math.floor(days / 7)}w`
			: `${Math.floor(days / 365)}y`;
}

export async function shuffleSongs(songs: Song[]) {
	if (!songs.length) return;
	shuffleEnabled.set(true);
	const start = songs[Math.floor(Math.random() * songs.length)];
	await startPlayback(songs.slice(), start, { type: 'tracks', label: 'Library' });
}

export function dailyQueue(songs: Song[], now = Date.now()) {
	const queue = dailyShuffle(songs, 'queue', now);
	const first = queue.findIndex(({ image }) => image && !isGeneratedArtwork(image));
	return first > 0 ? [queue[first], ...queue.slice(0, first), ...queue.slice(first + 1)] : queue;
}

export async function playInOrder(songs: Song[], start: Song) {
	const shuffled = get(shuffleEnabled);
	shuffleEnabled.set(false);
	try {
		await startPlayback(songs.slice(), start, { type: 'custom', label: 'Library' });
	} finally {
		shuffleEnabled.set(shuffled);
	}
}

export function albumOf(song: Song, library: Library) {
	const album = library.albums.find((entry) => entry.tracks?.includes(song.id));
	if (!album) return null;
	const ids = new Set(album.tracks);
	return { album, items: albumItems(library.tracks.filter(({ id }) => ids.has(id))) };
}

export async function playInAlbum(song: Song, library: Library) {
	const found = albumOf(song, library);
	if (!found) return startPlayback([song], song, { type: 'custom', label: song.title });
	const { album, items } = found;
	await startPlayback(items, song.id, { type: 'album', id: album.id, label: album.name });
}
