import { get } from 'svelte/store';
import { originalQueue, queueState } from '#lib/store.ts';
import type { Song } from '#lib/types/index.ts';
import { localPlayer } from '#lib/player.ts';
import { queueRemotely } from '#lib/remotePlayer.ts';

export function moveQueueItem(fromIndex: number, toIndex: number) {
	const state = get(queueState);
	if (fromIndex === toIndex) return;
	const firstVisibleIndex = Math.max(0, state.currentIndex);
	if (
		fromIndex < firstVisibleIndex ||
		toIndex < firstVisibleIndex ||
		fromIndex >= state.items.length ||
		toIndex >= state.items.length
	)
		return;

	const next = [...state.items];
	const [moved] = next.splice(fromIndex, 1);
	next.splice(toIndex, 0, moved);

	let newCurrentIndex = state.currentIndex;
	if (state.currentIndex === fromIndex) {
		newCurrentIndex = toIndex;
	} else if (state.currentIndex > fromIndex && state.currentIndex <= toIndex) {
		newCurrentIndex = state.currentIndex - 1;
	} else if (state.currentIndex < fromIndex && state.currentIndex >= toIndex) {
		newCurrentIndex = state.currentIndex + 1;
	}

	queueState.set({
		items: next,
		currentIndex: newCurrentIndex,
		source: { ...state.source, edited: true }
	});
}

export function removeQueueItem(index: number) {
	const state = get(queueState);
	if (index < 0 || index >= state.items.length) return;

	const next = state.items.filter((_, i) => i !== index);
	let newCurrentIndex = state.currentIndex;

	if (index < state.currentIndex) {
		newCurrentIndex = state.currentIndex - 1;
	} else if (index === state.currentIndex && next.length > 0) {
		newCurrentIndex = Math.min(state.currentIndex, next.length - 1);
	} else if (next.length === 0) {
		newCurrentIndex = -1;
	}

	queueState.set({
		items: next,
		currentIndex: newCurrentIndex,
		source: { ...state.source, edited: true }
	});
}

export async function addToQueue(songs: Song[], label: string) {
	if (!songs.length) return false;
	const remote = queueRemotely(songs);
	if (remote) return remote;
	await enqueue(songs, label);
	return true;
}

export async function enqueue(songs: Song[], label?: string, next = false) {
	const state = get(queueState);
	if (!state.items.length || state.currentIndex < 0) {
		await localPlayer.startPlayback(songs, songs[0], { type: 'custom', label });
		return;
	}
	const current = state.items[state.currentIndex];
	const insert = (items: Song[], index: number) =>
		next ? [...items.slice(0, index + 1), ...songs, ...items.slice(index + 1)] : [...items, ...songs];
	queueState.set({
		items: insert(state.items, state.currentIndex),
		currentIndex: state.currentIndex,
		source: { ...state.source, edited: true }
	});
	originalQueue.update((items) =>
		items.length ? insert(items, items.findIndex(({ id }) => id === current.id)) : items
	);
}
