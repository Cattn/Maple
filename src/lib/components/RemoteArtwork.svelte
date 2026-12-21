<script lang="ts">
	import type { ArtworkKind } from '$shared/types/connect';
	import { artworkKey, remoteArtwork, requestArtwork } from '$lib/connect';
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

	$effect(() => {
		if (!node || inline || $remoteArtwork[key] !== undefined) return;
		const target = { kind, id };
		const observer = new IntersectionObserver(
			(entries) => {
				if (!entries.some((entry) => entry.isIntersecting)) return;
				requestArtwork(deviceId, target);
				observer.disconnect();
			},
			{ rootMargin: '240px' }
		);
		observer.observe(node);
		return () => observer.disconnect();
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
