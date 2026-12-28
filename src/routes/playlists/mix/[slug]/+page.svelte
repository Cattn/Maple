<script lang="ts">
	import { untrack } from 'svelte';
	import { get } from 'svelte/store';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import CollectionView from '#lib/components/CollectionView.svelte';
	import { isLibraryLoaded, tracks } from '#lib/global.svelte.ts';
	import { copyMix, findMix, savedMixes, toggleSavedMix } from '#lib/mixes.ts';
	import { stats, statsLoaded, title } from '#lib/store.ts';
	import { toast } from '#lib/toast.ts';

	let { data }: { data: { mixId: string } } = $props();

	const ready = $derived((isLibraryLoaded() || tracks().length > 0) && $statsLoaded);
	const mix = $derived.by(() => {
		if (!ready) return null;
		const songs = tracks();
		const id = data.mixId;
		return untrack(() => findMix(id, songs, get(stats)));
	});
	const items = $derived(
		(mix?.songs ?? []).map((song, index) => ({ ...song, position: index + 1 }))
	);
	const saved = $derived($savedMixes.some(({ id }) => id === data.mixId));

	$effect(() => title.set(mix?.title ?? 'Mix'));

	async function copy() {
		if (!mix?.songs.length) return;
		try {
			const { id, name } = await copyMix(mix);
			toast.success(`Saved ${name}`, {
				action: {
					label: 'Open',
					onClick: () => void goto(resolve('/playlists/playlist/[slug]', { slug: id }))
				}
			});
		} catch (error) {
			console.error('Unable to copy mix:', error);
			toast.error('Could not duplicate this mix.');
		}
	}
</script>

<CollectionView
	collection={mix && { id: mix.id, name: mix.title, image: mix.cover?.image }}
	loaded={ready}
	{items}
	details={['Mix']}
	mix={{ saved, onToggle: () => toggleSavedMix(data.mixId), onCopy: copy }}
/>
