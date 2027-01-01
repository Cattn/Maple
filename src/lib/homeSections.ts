import { get } from 'svelte/store';
import {
	jumpBackIn,
	listeningWeek,
	newAlbums,
	pickAlbums,
	spotlight,
	startedAlbums,
	topArtists,
	type HomeCard,
	type Library
} from '#lib/home.ts';
import { artistsOf } from '#lib/artists.ts';
import { buildMixes, libraryDecades, savedMixes } from '#lib/mixes.ts';
import { viewSong } from '#lib/nowPlaying.ts';
import { savedSession, sourceVisits } from '#lib/session.ts';
import { queueState, recentlyPlayed, stats } from '#lib/store.ts';
import type { Song } from '#lib/types/index.ts';

const SMALL_LIBRARY = 20;
const ENOUGH_SECTIONS = 2;

export function buildHome(library: Library) {
	const { tracks, albums } = library;
	const history = get(stats);
	const byId = new Map(tracks.map((song) => [song.id, song]));
	const played = get(recentlyPlayed)
		.map((song) => song && byId.get(song.id))
		.filter((song): song is Song => !!song);
	const session = get(savedSession)?.snapshot;
	const top =
		byId.get(get(viewSong).id) ?? byId.get(session?.current.id ?? '') ?? played[0] ?? null;
	const source = get(queueState).source.id ?? (get(viewSong).id ? '' : session?.source.id);
	const seen = new Set([
		source,
		...albums.filter(({ tracks }) => top && tracks?.includes(top.id)).map(({ id }) => id)
	]);
	const take = (cards: HomeCard[], least: number) => {
		const left = cards.filter(({ item }) => !seen.has(item.id)).slice(0, 8);
		if (left.length < least) return [];
		for (const { item } of left) seen.add(item.id);
		return left;
	};
	const mixes = buildMixes(tracks, history, get(savedMixes));
	const cards = take(jumpBackIn(library, get(sourceVisits), history), 3);
	const songs = played.filter(({ id }) => id !== top?.id);
	const returning = cards.length > 0;
	const albumsLeft = take(returning ? newAlbums(albums, history) : pickAlbums(albums), 2);
	const started = take(startedAlbums(library, history), 2);
	const favourites = take(topArtists(library, history), 3);
	const days = listeningWeek(history.dailySeconds);
	const week = days.filter(({ seconds }) => seconds > 0).length > 1 ? days : null;
	const known = new Set([
		...(top ? artistsOf(top) : []),
		...favourites.map(({ item }) => item.name),
		...mixes.map(({ title }) => title)
	]);
	const recent = songs.length >= 3 ? songs.slice(0, 9) : [];
	const artist = week ? null : spotlight(library, history, known);
	const sections = [
		mixes.length,
		cards.length || recent.length,
		started.length,
		favourites.length,
		albumsLeft.length,
		week || artist
	].filter(Boolean).length;
	const sparse = tracks.length > 0 && tracks.length < SMALL_LIBRARY && sections < ENOUGH_SECTIONS;
	const decades = sparse ? [] : libraryDecades(tracks);
	return {
		sparse,
		all: sparse && !sections && tracks.length > 1 ? tracks : [],
		mixes,
		cards,
		songs: recent,
		returning,
		started,
		favourites,
		albumsLeft,
		week,
		artist,
		decades: decades.length > 1 ? decades : []
	};
}
