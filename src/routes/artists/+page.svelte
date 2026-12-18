<script lang="ts">
	import type { Artist } from '$lib/types';
	import Track from '$lib/components/Track.svelte';
	import Filters from '$lib/components/Filters.svelte';
	import { artists } from '$lib/global.svelte';
	import { visibleFlip } from '$lib/animate';
	import { cubicOut } from 'svelte/easing';
	import { onMount } from 'svelte';
	import { title } from '$lib/store';

	let sortedArtists: Artist[] = $state([]);

	function handleFiltersChange(payload: {
		sorted: Artist[];
		sortKey: string;
		descending: boolean;
	}) {
		sortedArtists = payload.sorted;
	}

	onMount(async () => {
		title.set('Artists');
	});
</script>

<Filters
	items={artists()}
	sortOptions={[{ key: 'name', label: 'Name' }]}
	initialSortKey="name"
	onChange={handleFiltersChange}
/>

<div
	class="mr-8 ml-2 mb-10 grid grid-cols-2 gap-x-2 gap-y-2 sm:gap-x-3 md:mx-8 md:mb-0 md:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] md:gap-x-4 @4xl:gap-x-6 @4xl:mx-16"
>
	{#each sortedArtists as artist (artist.id)}
		<div class="min-w-0" animate:visibleFlip={{ duration: 300, easing: cubicOut }}>
			<Track artist={artist as Artist} type="artist" />
		</div>
	{/each}
</div>
