<script lang="ts">
	import { resolve } from '$app/paths';
	import { artistsOf } from '#lib/artists.ts';
	import type { Album, Song } from '#lib/types/index.ts';
	import CollectionView from '#lib/components/CollectionView.svelte';
	import { albumItems } from '#lib/collections.ts';
	import { sendAlbum } from '#lib/devices.ts';
	import { artists, refreshLibrary, tracks } from '#lib/global.svelte.ts';
	import { OPFS } from '#lib/opfs.ts';
	import { title } from '#lib/store.ts';

	let { data }: { data: { albumId: string } } = $props();

	let album = $state.raw<Album | null>(null);
	let loaded = $state(false);

	const items = $derived.by(() => {
		const byId = new Map(tracks().map((track) => [track.id, track]));
		const songs = (album?.tracks ?? []).map((id) => byId.get(id));
		return albumItems(songs.filter((song): song is Song => !!song));
	});
	const credits = $derived.by(() => {
		const byName = new Map(artists().map((entry) => [entry.name, entry]));
		return (album ? artistsOf(album) : []).map((name) => ({ name, artist: byName.get(name) }));
	});
	const details = $derived(album?.year ? [String(album.year)] : []);

	async function load(id: string) {
		await refreshLibrary();
		const found = (await OPFS.get().album(id)) ?? null;
		if (id !== data.albumId) return;
		album = found;
		title.set(found?.name ?? 'Album');
		loaded = true;
	}

	$effect(() => {
		void load(data.albumId);
	});
</script>

<CollectionView
	kind="album"
	collection={album}
	{loaded}
	{items}
	{details}
	onSend={() => album && sendAlbum(album)}
	onTrackDelete={() => load(data.albumId)}
>
	{#snippet subtitle()}
		{#each credits as { name, artist }, i (name)}
			{i ? ', ' : ''}{#if artist}<a href={resolve('/artists/artist/[slug]', { slug: artist.id })}>{name}</a
				>{:else}{name}{/if}
		{/each}
	{/snippet}
</CollectionView>
