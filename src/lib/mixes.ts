import { get, writable } from 'svelte/store';
import { v4 as uuidv4 } from 'uuid';
import { browser } from '$app/env';
import type { Playlist, Song } from '#lib/types/index.ts';
import { artistsOf, formatArtists } from '#lib/artists.ts';
import { generatedArtwork, isGeneratedArtwork } from '#lib/artwork.ts';
import { refreshLibrary } from '#lib/global.svelte.ts';
import { countSongs, DAY, dailyShuffle, type History } from '#lib/home.ts';
import { OPFS } from '#lib/opfs.ts';
import { startPlayback } from '#lib/player.ts';
import { shuffleEnabled } from '#lib/store.ts';

export type Mix = { id: string; title: string; caption: string; songs: Song[]; cover?: Song };
export type SavedMix = { id: string; at: number };

type GroupKind = 'genre' | 'decade' | 'artist';

const SAVED_KEY = 'maple.savedMixes';
const MIX_SIZE = 50;
const REPEAT_SIZE = 30;
const MIN_MIX = 4;
const SUGGESTED = 4;
const MAX_KEY = 100;
const SHORT_SECONDS = 180;
const LONG_SECONDS = 300;

const GROUPS: Record<GroupKind, (song: Song) => string[]> = {
	genre: (song) =>
		(song.genre ?? '')
			.split(/[;,/|]+/)
			.map((genre) => genre.trim())
			.filter((genre) => genre && !/^(other|unknown|music)$/i.test(genre)),
	decade: (song) => {
		const year = Number(song.year);
		return year > 1900 && year < 2100 ? [String(Math.floor(year / 10) * 10)] : [];
	},
	artist: artistsOf
};

function parseGroup(id: string) {
	const at = id.indexOf(':');
	const kind = id.slice(0, at);
	return at > 0 && Object.hasOwn(GROUPS, kind)
		? { kind: kind as GroupKind, key: id.slice(at + 1) }
		: null;
}

export const isMixId = (id: string) =>
	['repeat', 'rediscover', 'unheard', 'short', 'long'].includes(id) || !!parseGroup(id)?.key;

export const mixSlug = (id: string) => encodeURIComponent(id);

function groupTitle(kind: GroupKind, key: string) {
	if (kind === 'artist') return formatArtists(key);
	return kind === 'decade' ? `The ${Number(key) < 2000 ? key.slice(2) : key}s` : key;
}

function coverOf(songs: Song[], used?: Set<string>) {
	const real = songs.filter((song) => song.image && !isGeneratedArtwork(song.image));
	return real.find((song) => !used?.has(song.album)) ?? real[0] ?? songs[0];
}

function songsFor(id: string, songs: Song[], history: History, now: number) {
	const plays = (song: Song) => history.perSongPlayCount[song.id] ?? 0;
	const lastPlayed = (song: Song) => Date.parse(history.songLastPlayedAt[song.id] ?? '') || 0;
	const month = now - 30 * DAY;
	const byPlays = (list: Song[]) => list.sort((a, b) => plays(b) - plays(a));
	if (id === 'repeat') {
		const found = byPlays(songs.filter((song) => plays(song) > 1 && lastPlayed(song) >= month));
		const top = found.slice(0, REPEAT_SIZE);
		return { title: 'On repeat', caption: `${top.length} most played`, songs: top };
	}
	if (id === 'rediscover') {
		const found = byPlays(songs.filter((song) => plays(song) > 0 && lastPlayed(song) < month));
		return {
			title: 'Rediscover',
			caption: `${found.length.toLocaleString()} not played lately`,
			songs: found.slice(0, MIX_SIZE)
		};
	}
	if (id === 'unheard') {
		const found = songs.filter((song) => !plays(song));
		return {
			title: 'Unheard',
			caption: `${found.length.toLocaleString()} never played`,
			songs: dailyShuffle(found, 'unheard', now).slice(0, MIX_SIZE)
		};
	}
	if (id === 'short' || id === 'long') {
		const found = songs.filter(({ duration }) =>
			id === 'short' ? duration > 0 && duration < SHORT_SECONDS : duration > LONG_SECONDS
		);
		return {
			title: id === 'short' ? 'Short songs' : 'Long songs',
			caption: `${found.length.toLocaleString()} ${id === 'short' ? 'under 3 min' : 'over 5 min'}`,
			songs: dailyShuffle(found, id, now).slice(0, MIX_SIZE)
		};
	}
	const group = parseGroup(id);
	if (!group?.key) return null;
	const found = songs.filter(
		(song) =>
			GROUPS[group.kind](song).includes(group.key) ||
			(group.kind === 'artist' && song.artist === group.key)
	);
	return {
		title: groupTitle(group.kind, group.key),
		caption: countSongs(found.length),
		songs: dailyShuffle(found, group.key, now)
	};
}

export function findMix(id: string, songs: Song[], history: History, now = Date.now()): Mix | null {
	const found = songsFor(id, songs, history, now);
	return found && { id, ...found, cover: coverOf(found.songs) };
}

function rankedGroups(kind: GroupKind, songs: Song[], history: History) {
	const groups = new Map<string, { count: number; weight: number }>();
	for (const song of songs) {
		for (const key of new Set(GROUPS[kind](song))) {
			const group = groups.get(key) ?? { count: 0, weight: 0 };
			group.count++;
			group.weight += 1 + (history.perSongPlayCount[song.id] ?? 0);
			groups.set(key, group);
		}
	}
	return [...groups]
		.filter(([key, { count }]) => key.length <= MAX_KEY && count >= MIN_MIX && count < songs.length)
		.sort(([, a], [, b]) => b.weight - a.weight)
		.map(([key]) => `${kind}:${key}`);
}

export function buildMixes(
	songs: Song[],
	history: History,
	saved: SavedMix[] = [],
	now = Date.now()
): Mix[] {
	const today = Math.floor(now / DAY);
	const rotate = (ids: string[]) => {
		const top = ids.slice(0, 3);
		return top.map((_, i) => top[(i + today) % top.length]);
	};
	const decades = rotate(rankedGroups('decade', songs, history));
	const artists = rankedGroups('artist', songs, history);
	const varied = ['short', 'long', ...artists.slice(0, 2)];
	const heard = songs.some((song) => history.perSongPlayCount[song.id]);
	const find = (id: string) => findMix(id, songs, history, now);
	const kept = saved.map(({ id }) => find(id)).filter((mix): mix is Mix => !!mix?.songs.length);
	const suggested = [
		'repeat',
		'rediscover',
		...(heard ? ['unheard'] : []),
		...varied.map((_, i) => varied[(i + today) % varied.length]),
		...decades.slice(0, 1),
		...decades.slice(1),
		...artists.slice(2, 4)
	]
		.map(find)
		.filter((mix): mix is Mix => !!mix && mix.songs.length >= MIN_MIX)
		.slice(0, SUGGESTED)
		.filter((mix) => !kept.some(({ id }) => id === mix.id));
	const used = new Set<string>();
	return [...kept, ...suggested].map((mix) => {
		const cover = coverOf(mix.songs, used);
		used.add(cover.album);
		return { ...mix, cover };
	});
}

export type Decade = { id: string; title: string; count: number; cover: Song };

export function libraryDecades(songs: Song[]): Decade[] {
	const groups = new Map<string, Song[]>();
	for (const song of songs) {
		for (const key of GROUPS.decade(song)) groups.set(key, [...(groups.get(key) ?? []), song]);
	}
	return [...groups]
		.sort(([a], [b]) => Number(b) - Number(a))
		.map(([key, found]) => ({
			id: `decade:${key}`,
			title: `${key}s`,
			count: found.length,
			cover: coverOf(found)
		}));
}

function readSaved(): SavedMix[] {
	if (!browser) return [];
	try {
		const stored: unknown = JSON.parse(localStorage.getItem(SAVED_KEY) ?? '[]');
		return Array.isArray(stored)
			? stored.filter((entry) => typeof entry?.id === 'string' && isMixId(entry.id))
			: [];
	} catch {
		return [];
	}
}

export const savedMixes = writable<SavedMix[]>(readSaved());

export function toggleSavedMix(id: string) {
	const current = readSaved();
	const next = current.some((entry) => entry.id === id)
		? current.filter((entry) => entry.id !== id)
		: [{ id, at: Date.now() }, ...current];
	localStorage.setItem(SAVED_KEY, JSON.stringify(next));
	savedMixes.set(next);
}

export async function playMix(mix: Mix) {
	if (!mix.songs.length) return;
	const start = get(shuffleEnabled) ? Math.floor(Math.random() * mix.songs.length) : 0;
	await startPlayback(mix.songs.slice(), mix.songs[start], {
		type: 'custom',
		id: mix.id,
		label: mix.title
	});
}

export async function copyMix(mix: Mix): Promise<Playlist> {
	const now = Date.now();
	const date = new Date(now).toLocaleDateString(undefined, {
		year: 'numeric',
		month: 'short',
		day: 'numeric'
	});
	const name = `${mix.title} (${date})`;
	const playlist: Playlist = {
		id: uuidv4(),
		name,
		description: '',
		tracks: mix.songs.map(({ id }) => id),
		image: mix.cover?.image || generatedArtwork(name),
		createdAt: now,
		modifiedAt: now
	};
	await OPFS.addPlaylist(playlist);
	await refreshLibrary();
	return playlist;
}
