import { get, writable } from 'svelte/store';
import { browser } from '$app/env';
import type { ContinueSnapshot } from '#shared/types/connect.ts';
import type { CollectionKind } from '#lib/collections.ts';
import { connectTarget, continueFromSnapshot, localSnapshot, restoreFromSnapshot } from '#lib/connect.ts';
import { activeSong, audioPlayer, curTime, queueState } from '#lib/store.ts';

export type SavedSession = { snapshot: ContinueSnapshot; savedAt: number };
export type SourceVisit = { kind: CollectionKind; id: string; at: number };

const SESSION_KEY = 'maple.session';
const POSITION_KEY = 'maple.session.position';
const VISITS_KEY = 'maple.recentSources';
const MAX_VISITS = 24;
const SAVE_DELAY_MS = 600;
const POSITION_EVERY_MS = 5_000;

function read<T>(key: string): T | null {
	if (!browser) return null;
	try {
		return JSON.parse(localStorage.getItem(key) ?? 'null') as T | null;
	} catch {
		return null;
	}
}

function write(key: string, value: unknown) {
	try {
		localStorage.setItem(key, JSON.stringify(value));
	} catch {
		return;
	}
}

function readSession(): SavedSession | null {
	const saved = read<SavedSession>(SESSION_KEY);
	if (!saved?.snapshot?.current?.id || !Array.isArray(saved.snapshot.queue)) return null;
	const last = read<{ id: string; position: number; at: number }>(POSITION_KEY);
	if (last?.id !== saved.snapshot.current.id) return saved;
	return { snapshot: { ...saved.snapshot, position: last.position }, savedAt: last.at };
}

function readVisits(): SourceVisit[] {
	const saved = read<SourceVisit[]>(VISITS_KEY);
	return Array.isArray(saved) ? saved.filter((visit) => visit?.id && visit.kind) : [];
}

export const savedSession = writable<SavedSession | null>(readSession());
export const restoringSession = writable(false);
export const sourceVisits = writable<SourceVisit[]>(readVisits());

function saveSession() {
	const snapshot = localSnapshot();
	if (!snapshot) return;
	const session = { snapshot, savedAt: Date.now() };
	write(SESSION_KEY, session);
	savedSession.set(session);
}

function savePosition() {
	const id = get(activeSong)?.id;
	const audio = get(audioPlayer).audio;
	if (!id || get(queueState).items[get(queueState).currentIndex]?.id !== id) return;
	write(POSITION_KEY, { id, position: audio?.src ? audio.currentTime || 0 : get(curTime), at: Date.now() });
}

function recordVisit(kind: CollectionKind, id: string) {
	sourceVisits.update((visits) => {
		const next = [{ kind, id, at: Date.now() }, ...visits.filter((visit) => visit.id !== id)];
		const kept = next.slice(0, MAX_VISITS);
		write(VISITS_KEY, kept);
		return kept;
	});
}

export function startSession() {
	let saveTimer: ReturnType<typeof setTimeout> | undefined;
	let lastPosition = 0;
	let lastSource = '';
	let wasPlaying = false;

	const scheduleSave = () => {
		clearTimeout(saveTimer);
		saveTimer = setTimeout(saveSession, SAVE_DELAY_MS);
	};
	const onHide = () => {
		if (document.visibilityState === 'hidden') savePosition();
	};

	const stops = [
		activeSong.subscribe((song) => {
			if (song?.id) scheduleSave();
		}),
		queueState.subscribe(({ items, source }) => {
			if (!items.length) return;
			scheduleSave();
			const { type, id = '' } = source;
			if (lastSource === id) return;
			lastSource = id;
			if (id && (type === 'album' || type === 'playlist' || type === 'artist'))
				recordVisit(type, id);
		}),
		audioPlayer.subscribe(({ playing }) => {
			if (playing) restoringSession.set(false);
			if (wasPlaying && !playing) savePosition();
			wasPlaying = playing;
		}),
		curTime.subscribe(() => {
			if (!wasPlaying || Date.now() - lastPosition < POSITION_EVERY_MS) return;
			lastPosition = Date.now();
			savePosition();
		})
	];
	document.addEventListener('visibilitychange', onHide);
	window.addEventListener('pagehide', savePosition);

	return () => {
		clearTimeout(saveTimer);
		for (const stop of stops) stop();
		document.removeEventListener('visibilitychange', onHide);
		window.removeEventListener('pagehide', savePosition);
	};
}

export async function resumeSession({ snapshot }: SavedSession) {
	connectTarget.set(null);
	const { matched } = await continueFromSnapshot({ ...snapshot, playing: true });
	return matched;
}

export async function restoreSavedSession(session: SavedSession | null) {
	if (!session) return false;
	const { snapshot } = session;
	if (get(connectTarget) || get(activeSong)?.id || get(queueState).items.length) return false;
	restoringSession.set(true);
	try {
		const matched = await restoreFromSnapshot(
			snapshot,
			() => !get(connectTarget) && !get(activeSong)?.id && !get(queueState).items.length
		);
		if (!matched) restoringSession.set(false);
		return matched;
	} catch {
		restoringSession.set(false);
		return false;
	}
}
