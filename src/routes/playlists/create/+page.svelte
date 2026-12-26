<script lang="ts">
	import { onMount } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { v4 as uuidv4 } from 'uuid';
	import CollectionView from '#lib/components/CollectionView.svelte';
	import { generatedArtwork } from '#lib/artwork.ts';
	import { DEFAULT_PLAYLIST_NAME } from '#lib/collections.ts';
	import { refreshLibrary, tracks } from '#lib/global.svelte.ts';
	import { OPFS } from '#lib/opfs.ts';
	import { title } from '#lib/store.ts';

	const picked = new SvelteSet<string>();
	let loaded = $state(false);

	async function createPlaylist(draftName: string, description: string, image: Blob | null) {
		const id = uuidv4();
		const name = draftName.trim() || DEFAULT_PLAYLIST_NAME;
		const now = Date.now();
		await OPFS.addPlaylist({
			id,
			name,
			description: description.trim(),
			tracks: [...picked],
			image: image ?? generatedArtwork(name),
			createdAt: now,
			modifiedAt: now
		});
		await refreshLibrary();
		await goto(resolve('/playlists/playlist/[slug]', { slug: id }));
	}

	onMount(async () => {
		title.set('Create Playlist');
		await refreshLibrary();
		const library = new Set(tracks().map((track) => track.id));
		const params = page.url.searchParams;
		const track = params.get('addTrack');
		const albumId = params.get('addAlbum');
		const album = albumId ? await OPFS.get().album(albumId) : undefined;
		for (const id of [track, ...(album?.tracks ?? [])]) {
			if (id && library.has(id)) picked.add(id);
		}
		loaded = true;
	});
</script>

<CollectionView
	creating
	{loaded}
	{picked}
	onSave={createPlaylist}
	onCancel={() => goto(resolve('/playlists'))}
/>
