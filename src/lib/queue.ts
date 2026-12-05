import { get } from 'svelte/store';
import { queueState } from '$lib/store';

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
		source: state.source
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
		source: state.source
	});
}
