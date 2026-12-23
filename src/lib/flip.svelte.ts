import { tick, untrack } from 'svelte';
import { captureFlip } from '$lib/animate';

export class FlipList<T> {
	#items = $state.raw<T[]>([]);

	constructor(items: () => T[], list: () => HTMLElement | undefined) {
		$effect.pre(() => {
			const next = items();
			const node = untrack(list);
			const play = node && captureFlip(node);
			this.#items = next;
			if (play) void tick().then(play);
		});
	}

	get items() {
		return this.#items;
	}
}
