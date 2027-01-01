import type { Album, Artist, Song } from '#lib/types/index.ts';
import type { StatsSnapshot } from '#lib/stats.ts';
import { artistsOf, artistText, artistTotals } from '#lib/artists.ts';
import { generatedArtwork, isGeneratedArtwork } from '#lib/artwork.ts';

export type WrappedSong = {
	id: string;
	song: Song;
	title: string;
	artist: string;
	album: string;
	image?: string;
	artwork: string[];
	plays: number;
	seconds: number;
};

export type WrappedArtist = {
	name: string;
	image?: string;
	artwork: string[];
	plays: number;
	seconds: number;
	share: number;
	topSong?: WrappedSong;
};

export type WrappedAlbum = {
	name: string;
	artist: string;
	image?: string;
	artwork: string[];
	plays: number;
	seconds: number;
};

export type WrappedGenre = { name: string; share: number };

export type WrappedDecade = { decade: number; share: number };

export type WrappedMonth = { label: string; short: string; count: number };

export type WrappedSource = { key: string; label: string; share: number };

export type PersonalityKey =
	| 'loyalist'
	| 'explorer'
	| 'curator'
	| 'purist'
	| 'shuffler'
	| 'nightOwl'
	| 'restless'
	| 'devotee';

export type WrappedPersonality = {
	key: PersonalityKey;
	title: string;
	tagline: string;
	description: string;
	traits: string[];
};

export const WRAPPED_MIN_MINUTES = 10;

export type WrappedData = {
	year: number;
	secondsListened: number;
	minutes: number;
	hours: number;
	days: number;
	plays: number;
	uniqueSongs: number;
	uniqueArtists: number;
	uniqueAlbums: number;
	librarySize: number;
	coverage: number;
	skips: number;
	skipRate: number;
	pauses: number;
	queueStarts: number;
	friendsCount: number;
	songsEquivalent: number;
	topSongs: WrappedSong[];
	topArtists: WrappedArtist[];
	topAlbums: WrappedAlbum[];
	genres: WrappedGenre[];
	decades: WrappedDecade[];
	averageYear: number | null;
	months: WrappedMonth[];
	discoveries: number;
	peakMonth: WrappedMonth | null;
	firstSong: { song: WrappedSong; date: string } | null;
	hours24: number[];
	peakHour: number | null;
	hourSamples: number;
	sources: WrappedSource[];
	personality: WrappedPersonality;
};

const SOURCE_LABELS: Record<string, string> = {
	album: 'Albums',
	playlist: 'Playlists',
	artist: 'Artist pages',
	tracks: 'Your library',
	recent: 'Recently played',
	custom: 'Custom queues'
};

const PERSONALITIES: Record<PersonalityKey, Omit<WrappedPersonality, 'key' | 'traits'>> = {
	loyalist: {
		title: 'The Loyalist',
		tagline: 'Once you love it, you love it.',
		description:
			'You find the songs that hit and you keep them close. Repeat is your love language.'
	},
	explorer: {
		title: 'The Explorer',
		tagline: 'Always digging deeper.',
		description:
			'You wandered every corner of your library, always chasing the next track you hadn’t heard yet.'
	},
	curator: {
		title: 'The Curator',
		tagline: 'Every moment has a playlist.',
		description:
			'You don’t just listen, you arrange. Your playlists did the heavy lifting this year.'
	},
	purist: {
		title: 'The Album Purist',
		tagline: 'Front to back, no shortcuts.',
		description: 'You listen the way artists intended: whole records, in order, start to finish.'
	},
	shuffler: {
		title: 'The Free Spirit',
		tagline: 'Let the library decide.',
		description: 'You hit play on the whole collection and let the songs find you.'
	},
	nightOwl: {
		title: 'The Night Owl',
		tagline: 'Your best listening starts after dark.',
		description:
			'When everyone else logs off, your queue comes alive. Late nights sound better with you.'
	},
	restless: {
		title: 'The Trailblazer',
		tagline: 'Next. Next. Perfect.',
		description:
			'You know exactly what you want, and you don’t wait around for it. Your skip button earned its keep.'
	},
	devotee: {
		title: 'The Devotee',
		tagline: 'One artist to rule them all.',
		description: 'One artist soundtracked your whole year, and you wouldn’t have it any other way.'
	}
};

const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));

const imageOf = (value: string | Blob | undefined) =>
	typeof value === 'string' && value ? value : undefined;

const MAX_ARTWORK_CANDIDATES = 10;

function artworkFrom(candidates: (string | Blob | undefined)[], missing: ReadonlySet<string>) {
	const artwork: string[] = [];
	let generated: string | undefined;
	for (const candidate of candidates) {
		const path = imageOf(candidate);
		if (!path) continue;
		if (isGeneratedArtwork(path)) {
			generated ??= path;
			continue;
		}
		if (!artwork.includes(path)) artwork.push(path);
		if (artwork.length >= MAX_ARTWORK_CANDIDATES) break;
	}
	return { artwork, image: artwork.find((path) => !missing.has(path)) ?? generated };
}

const toTitle = (value: string) =>
	value
		.toLowerCase()
		.replace(
			/(^|[\s-])(\p{L})/gu,
			(_match, lead: string, char: string) => lead + char.toUpperCase()
		);

function sum(values: Iterable<number>) {
	let total = 0;
	for (const value of values) total += value;
	return total;
}

function topEntries<T>(items: T[], score: (item: T) => [number, number], limit: number) {
	return items
		.slice()
		.sort((a, b) => {
			const [a1, a2] = score(a);
			const [b1, b2] = score(b);
			return b1 - a1 || b2 - a2;
		})
		.slice(0, limit);
}

function localHour(iso: string | null | undefined) {
	if (!iso) return null;
	const time = Date.parse(iso);
	if (!Number.isFinite(time)) return null;
	return new Date(time).getHours();
}

export function formatHour(hour: number) {
	const suffix = hour < 12 ? 'AM' : 'PM';
	const display = hour % 12 === 0 ? 12 : hour % 12;
	return `${display} ${suffix}`;
}

export function hourMood(hour: number) {
	if (hour >= 5 && hour < 12) return 'morning';
	if (hour >= 12 && hour < 17) return 'afternoon';
	if (hour >= 17 && hour < 22) return 'evening';
	return 'late night';
}

export function buildWrapped(
	stats: StatsSnapshot,
	library: { tracks: Song[]; artists: Artist[]; albums: Album[] },
	now = new Date(),
	missingArt: ReadonlySet<string> = new Set()
): WrappedData {
	const trackMap = new Map(library.tracks.map((track) => [track.id, track]));
	const artistMap = new Map(library.artists.map((artist) => [artist.name, artist]));
	const albumMap = new Map<string, Album>();
	const albumsByArtist = new Map<string, Album[]>();
	for (const album of library.albums) {
		if (!albumMap.has(album.name)) albumMap.set(album.name, album);
		for (const name of artistsOf(album)) {
			const byArtist = albumsByArtist.get(name) ?? [];
			byArtist.push(album);
			albumsByArtist.set(name, byArtist);
		}
	}
	const albumListening = (album: Album) =>
		stats.perAlbumSeconds[album.name] ?? (stats.perAlbumPlayCount[album.name] ?? 0) * 180;

	const songIds = new Set([
		...Object.keys(stats.perSongPlayCount),
		...Object.keys(stats.perSongSeconds)
	]);
	const resolvedSongs: WrappedSong[] = [];
	for (const id of songIds) {
		const song = trackMap.get(id);
		if (!song) continue;
		resolvedSongs.push({
			id,
			song,
			title: song.title || 'Untitled',
			artist: artistText(song) || 'Unknown artist',
			album: song.album || '',
			...artworkFrom([song.image, albumMap.get(song.album)?.image], missingArt),
			plays: stats.perSongPlayCount[id] ?? 0,
			seconds: stats.perSongSeconds[id] ?? 0
		});
	}

	const topSongs = topEntries(resolvedSongs, (s) => [s.plays, s.seconds], 5).filter(
		(s) => s.plays > 0 || s.seconds > 0
	);

	const songsByArtist = new Map<string, WrappedSong[]>();
	const songsByAlbum = new Map<string, WrappedSong[]>();
	for (const entry of resolvedSongs) {
		for (const name of artistsOf(entry.song)) {
			const byArtist = songsByArtist.get(name) ?? [];
			byArtist.push(entry);
			songsByArtist.set(name, byArtist);
		}
		const byAlbum = songsByAlbum.get(entry.song.album) ?? [];
		byAlbum.push(entry);
		songsByAlbum.set(entry.song.album, byAlbum);
	}

	const artistPlays = artistTotals(stats.perArtistPlayCount, library.tracks);
	const artistSeconds = artistTotals(stats.perArtistSeconds, library.tracks);
	const artistNames = new Set([...Object.keys(artistPlays), ...Object.keys(artistSeconds)]);
	const totalArtistSeconds = sum(Object.values(stats.perArtistSeconds));
	const totalArtistPlays = sum(Object.values(stats.perArtistPlayCount));
	const artistEntries: WrappedArtist[] = [...artistNames]
		.filter((name) => name && name.trim())
		.map((name) => {
			const seconds = artistSeconds[name] ?? 0;
			const plays = artistPlays[name] ?? 0;
			const songs = songsByArtist.get(name) ?? [];
			const rankedSongs = topEntries(songs, (s) => [s.plays, s.seconds], songs.length);
			const topSong = rankedSongs[0];
			const newestAlbums = (albumsByArtist.get(name) ?? [])
				.slice()
				.sort((a, b) => (b.year || 0) - (a.year || 0) || albumListening(b) - albumListening(a));
			const share =
				totalArtistSeconds > 0
					? seconds / totalArtistSeconds
					: totalArtistPlays > 0
						? plays / totalArtistPlays
						: 0;
			return {
				name,
				seconds,
				plays,
				share,
				topSong,
				...artworkFrom(
					[
						artistMap.get(name)?.image ?? generatedArtwork(name),
						...newestAlbums.map((album) => album.image),
						...rankedSongs.flatMap((entry) => entry.artwork)
					],
					missingArt
				)
			};
		});
	const topArtists = topEntries(artistEntries, (a) => [a.seconds, a.plays], 5).filter(
		(a) => a.plays > 0 || a.seconds > 0
	);

	const albumNames = new Set([
		...Object.keys(stats.perAlbumPlayCount),
		...Object.keys(stats.perAlbumSeconds)
	]);
	const albumEntries: WrappedAlbum[] = [...albumNames]
		.filter((name) => name && name.trim())
		.map((name) => {
			const album = albumMap.get(name);
			const songs = songsByAlbum.get(name) ?? [];
			const first = songs[0];
			const rankedSongs = topEntries(songs, (s) => [s.plays, s.seconds], songs.length);
			return {
				name,
				artist: (album && artistText(album)) || first?.artist || '',
				...artworkFrom([album?.image, ...rankedSongs.map((entry) => entry.song.image)], missingArt),
				plays: stats.perAlbumPlayCount[name] ?? 0,
				seconds: stats.perAlbumSeconds[name] ?? 0
			};
		});
	const topAlbums = topEntries(albumEntries, (a) => [a.seconds, a.plays], 5).filter(
		(a) => a.plays > 0 || a.seconds > 0
	);

	const weightOf = (entry: WrappedSong) =>
		entry.seconds > 0 ? entry.seconds : entry.plays * (entry.song.duration || 180);

	const genreWeights = new Map<string, { name: string; weight: number }>();
	const decadeWeights = new Map<number, number>();
	let yearWeight = 0;
	let yearTotal = 0;
	for (const entry of resolvedSongs) {
		const weight = weightOf(entry);
		if (weight <= 0) continue;
		const genres = (entry.song.genre ?? '')
			.split(/[;,/|]+/)
			.map((g) => g.trim())
			.filter((g) => g && g.toLowerCase() !== 'other' && g.toLowerCase() !== 'unknown');
		for (const genre of genres) {
			const key = genre.toLowerCase();
			const current = genreWeights.get(key) ?? {
				name: genre === genre.toLowerCase() ? toTitle(genre) : genre,
				weight: 0
			};
			current.weight += weight / genres.length;
			genreWeights.set(key, current);
		}
		const year = Number(entry.song.year);
		if (Number.isFinite(year) && year > 1900 && year <= now.getFullYear() + 1) {
			const decade = Math.floor(year / 10) * 10;
			decadeWeights.set(decade, (decadeWeights.get(decade) ?? 0) + weight);
			yearWeight += weight;
			yearTotal += year * weight;
		}
	}
	const genreTotal = sum([...genreWeights.values()].map((g) => g.weight));
	const genres = [...genreWeights.values()]
		.sort((a, b) => b.weight - a.weight)
		.slice(0, 5)
		.map((g) => ({ name: g.name, share: genreTotal > 0 ? g.weight / genreTotal : 0 }));
	const decadeTotal = sum(decadeWeights.values());
	const decades = [...decadeWeights.entries()]
		.sort((a, b) => a[0] - b[0])
		.map(([decade, weight]) => ({ decade, share: decadeTotal > 0 ? weight / decadeTotal : 0 }));
	const averageYear = yearWeight > 0 ? Math.round(yearTotal / yearWeight) : null;

	const months: WrappedMonth[] = [];
	const monthIndex = new Map<string, number>();
	for (let offset = 11; offset >= 0; offset--) {
		const date = new Date(now.getFullYear(), now.getMonth() - offset, 1);
		monthIndex.set(`${date.getFullYear()}-${date.getMonth()}`, months.length);
		months.push({
			label: date.toLocaleDateString(undefined, { month: 'long' }),
			short: date.toLocaleDateString(undefined, { month: 'narrow' }),
			count: 0
		});
	}
	let earliest: { id: string; time: number; iso: string } | null = null;
	for (const [id, iso] of Object.entries(stats.songFirstPlayedAt)) {
		const time = Date.parse(iso);
		if (!Number.isFinite(time)) continue;
		const date = new Date(time);
		const index = monthIndex.get(`${date.getFullYear()}-${date.getMonth()}`);
		if (index !== undefined) months[index].count += 1;
		if (trackMap.has(id) && (!earliest || time < earliest.time)) earliest = { id, time, iso };
	}
	const discoveries = sum(months.map((m) => m.count));
	const peakMonth = discoveries > 0 ? months.reduce((a, b) => (b.count > a.count ? b : a)) : null;
	const firstEntry = earliest ? resolvedSongs.find((s) => s.id === earliest!.id) : undefined;
	const firstSong = firstEntry && earliest ? { song: firstEntry, date: earliest.iso } : null;

	const hours24 = Array.from({ length: 24 }, () => 0);
	const hourSources = [
		...Object.values(stats.songFirstPlayedAt),
		...Object.values(stats.songLastPlayedAt)
	];
	for (const iso of hourSources) {
		const hour = localHour(iso);
		if (hour !== null) hours24[hour] += 1;
	}
	const hourSamples = sum(hours24);
	const peakHour = hourSamples > 0 ? hours24.indexOf(Math.max(...hours24)) : null;

	const sourceWeights =
		sum(Object.values(stats.perSourceSeconds)) > 0
			? stats.perSourceSeconds
			: stats.perSourcePlayCount;
	const sourceTotal = sum(
		Object.entries(sourceWeights)
			.filter(([key]) => SOURCE_LABELS[key])
			.map(([, value]) => value)
	);
	const sources = Object.entries(sourceWeights)
		.filter(([key, value]) => SOURCE_LABELS[key] && value > 0)
		.map(([key, value]) => ({ key, label: SOURCE_LABELS[key], share: value / sourceTotal }))
		.sort((a, b) => b.share - a.share);

	const seconds = stats.secondsListened;
	const minutes = Math.floor(seconds / 60);
	const durations = library.tracks.map((t) => t.duration).filter((d) => d > 0);
	const averageDuration = durations.length ? sum(durations) / durations.length : 210;
	const plays = stats.playCount;
	const uniqueSongs = Math.max(
		stats.uniqueSongIds.length,
		stats.uniqueSongsPlayed,
		resolvedSongs.length
	);
	const librarySize = library.tracks.length || stats.librarySize;
	const skipRate = plays > 0 ? clamp(stats.skips / plays) : 0;
	const shareOf = (key: string) => sources.find((s) => s.key === key)?.share ?? 0;
	const nightSamples = [22, 23, 0, 1, 2, 3, 4].reduce((total, hour) => total + hours24[hour], 0);

	const scores: Record<PersonalityKey, number> = {
		loyalist: clamp((plays / Math.max(1, uniqueSongs) - 1.5) / 4),
		explorer: librarySize > 0 ? clamp(uniqueSongs / librarySize) * 0.95 : 0,
		curator: shareOf('playlist') * 1.05,
		purist: shareOf('album'),
		shuffler: (shareOf('tracks') + shareOf('custom')) * 0.85,
		nightOwl: hourSamples >= 6 ? clamp((nightSamples / hourSamples) * 1.6) : 0,
		restless: clamp(skipRate * 1.6),
		devotee: clamp(((topArtists[0]?.share ?? 0) - 0.15) * 2)
	};
	const personalityKey = (Object.keys(scores) as PersonalityKey[]).reduce((best, key) =>
		scores[key] > scores[best] ? key : best
	);
	const traits = [
		`${Math.round((uniqueSongs / Math.max(1, librarySize)) * 100)}% of your library explored`,
		topArtists[0] ? `${Math.round(topArtists[0].share * 100)}% ${topArtists[0].name}` : null,
		peakHour !== null && hourSamples >= 6 ? `Peaks at ${formatHour(peakHour)}` : null,
		sources[0] ? `Mostly ${sources[0].label.toLowerCase()}` : null,
		`${Math.round(skipRate * 100)}% skip rate`
	].filter((t): t is string => Boolean(t));

	return {
		year: now.getFullYear(),
		secondsListened: seconds,
		minutes,
		hours: Math.floor(seconds / 3600),
		days: Math.round((seconds / 86400) * 10) / 10,
		plays,
		uniqueSongs,
		uniqueArtists: artistEntries.filter((a) => a.plays > 0 || a.seconds > 0).length,
		uniqueAlbums: albumEntries.filter((a) => a.plays > 0 || a.seconds > 0).length,
		librarySize,
		coverage: librarySize > 0 ? clamp(uniqueSongs / librarySize) : 0,
		skips: stats.skips,
		skipRate,
		pauses: stats.pauses,
		queueStarts: stats.queueStarts,
		friendsCount: stats.friendsCount,
		songsEquivalent: Math.round(seconds / averageDuration),
		topSongs,
		topArtists,
		topAlbums,
		genres,
		decades,
		averageYear,
		months,
		discoveries,
		peakMonth,
		firstSong,
		hours24,
		peakHour,
		hourSamples,
		sources,
		personality: {
			key: personalityKey,
			...PERSONALITIES[personalityKey],
			traits: traits.slice(0, 3)
		}
	};
}

export function wrappedProgress(data: Pick<WrappedData, 'secondsListened' | 'topSongs'>) {
	const required = WRAPPED_MIN_MINUTES * 60;
	const listened = Math.max(0, data.secondsListened);
	return {
		progress: Math.min(1, listened / required),
		minutesListened: Math.floor(listened / 60),
		minutesRemaining: Math.max(0, Math.ceil((required - listened) / 60)),
		hasTime: listened >= required,
		hasSongs: data.topSongs.length > 0
	};
}

export function hasEnoughForWrapped(data: WrappedData) {
	const { hasTime, hasSongs } = wrappedProgress(data);
	return hasTime && hasSongs;
}

export function collectArtwork(data: WrappedData) {
	const entries = [
		...data.topSongs,
		...data.topArtists,
		...data.topAlbums,
		...(data.firstSong ? [data.firstSong.song] : [])
	];
	return [...new Set(entries.flatMap((entry) => entry.artwork))];
}

export function collectDisplayedArt(data: WrappedData) {
	const entries = [
		...data.topSongs,
		...data.topArtists,
		...data.topAlbums,
		...(data.firstSong ? [data.firstSong.song] : [])
	];
	return [
		...new Set(
			entries
				.map((entry) => entry.image)
				.filter((path): path is string => !!path && !isGeneratedArtwork(path))
		)
	];
}
