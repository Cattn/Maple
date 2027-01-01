<script lang="ts">
	import { artistsOf } from '#lib/artists.ts';
	import type { Artist } from '#lib/types/index.ts';
	import CollectionView from '#lib/components/CollectionView.svelte';
	import { albums, refreshLibrary, tracks } from '#lib/global.svelte.ts';
	import { OPFS } from '#lib/opfs.ts';
	import { title } from '#lib/store.ts';

	let { data }: { data: { artistId: string } } = $props();

	let artist = $state.raw<Artist | null>(null);
	let loaded = $state(false);

	const items = $derived(
		tracks()
			.filter((track) => !!artist && artistsOf(track).includes(artist.name))
			.map((track, index) => ({ ...track, position: index + 1 }))
	);
	const artistAlbums = $derived.by(() => {
		const ids = new Set(items.map(({ id }) => id));
		return albums().filter(
			(album) =>
				!!artist &&
				(artistsOf(album).includes(artist.name) || album.tracks?.some((id) => ids.has(id)))
		);
	});
	const details = $derived(
		artistAlbums.length
			? [
					`${artistAlbums.length.toLocaleString()} ${artistAlbums.length === 1 ? 'album' : 'albums'}`
				]
			: []
	);

	async function load(id: string) {
		await refreshLibrary();
		const found = (await OPFS.get().artist(id)) ?? null;
		if (id !== data.artistId) return;
		artist = found;
		title.set(found?.name ?? 'Artist');
		loaded = true;
	}

	$effect(() => {
		void load(data.artistId);
	});
</script>

<CollectionView
	kind="artist"
	collection={artist}
	{loaded}
	{items}
	{details}
	albums={artistAlbums}
	onTrackDelete={() => load(data.artistId)}
/>
