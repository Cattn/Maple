<script module lang="ts">
	const MARGIN = '400px';

	type Watch = {
		root: Element | null;
		observer: IntersectionObserver;
		waiting: Map<Element, () => void>;
	};

	let watches: Watch[] = [];
	const scrollers = new WeakMap<Element, Element>();

	function scrollerOf(node: Element) {
		const passed: Element[] = [];
		let found: Element | null = null;
		for (let parent = node.parentElement; parent && !found; parent = parent.parentElement) {
			found = scrollers.get(parent) ?? null;
			if (!found && /auto|scroll/.test(getComputedStyle(parent).overflowY)) found = parent;
			passed.push(parent);
		}
		if (found) for (const parent of passed) scrollers.set(parent, found);
		return found;
	}

	function whenNear(node: Element, run: () => void) {
		const root = scrollerOf(node);
		let watch = watches.find((entry) => entry.root === root);
		if (!watch) {
			const waiting = new Map<Element, () => void>();
			const observer = new IntersectionObserver(
				(entries) => {
					for (const { isIntersecting, target } of entries) {
						if (!isIntersecting) continue;
						const near = waiting.get(target);
						stop(target);
						near?.();
					}
				},
				{ root, rootMargin: MARGIN }
			);
			watch = { root, observer, waiting };
			watches.push(watch);
		}
		const { observer, waiting } = watch;
		const stop = (target: Element) => {
			observer.unobserve(target);
			if (!waiting.delete(target) || waiting.size) return;
			observer.disconnect();
			watches = watches.filter((entry) => entry.observer !== observer);
		};
		waiting.set(node, run);
		observer.observe(node);
		return () => stop(node);
	}
</script>

<script lang="ts">
	import type { ArtworkKind } from '#shared/types/connect.ts';
	import { artworkKey, remoteArtwork, requestArtwork } from '#lib/connect.ts';
	import Artwork from './Artwork.svelte';

	let {
		deviceId,
		kind,
		id,
		label = '',
		inline,
		class: className = ''
	}: {
		deviceId: string;
		kind: ArtworkKind;
		id: string;
		label?: string;
		inline?: string;
		class?: string;
	} = $props();

	let node = $state<HTMLElement>();
	const key = $derived(artworkKey(deviceId, { kind, id }));
	const path = $derived(inline ?? $remoteArtwork[key] ?? undefined);
	const missing = $derived(!inline && $remoteArtwork[key] === undefined);

	$effect(() => {
		if (!node || !missing) return;
		const device = deviceId;
		const ref = { kind, id };
		return whenNear(node, () => requestArtwork(device, ref));
	});
</script>

<span class="remote-art" bind:this={node}>
	<Artwork
		{path}
		{label}
		alt=""
		kind={kind === 'track' ? 'song' : kind}
		lazy={false}
		class={className}
	/>
</span>

<style>
	.remote-art {
		display: block;
		width: 100%;
		height: 100%;
	}
</style>
