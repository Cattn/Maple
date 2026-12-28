<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import type { Playlist } from '#lib/types/index.ts';
	import type { CollectionItem } from '#lib/collections.ts';
	import { sendPlaylist } from '#lib/devices.ts';
	import { OPFS } from '#lib/opfs.ts';
	import { refreshLibrary, tracks } from '#lib/global.svelte.ts';
	import { title } from '#lib/store.ts';
	import { confirmDialog } from '#lib/confirm.svelte.ts';
	import CollectionView from '#lib/components/CollectionView.svelte';

	let { data }: { data: { playlistId: string } } = $props();

	let playlist = $state<Playlist | null>(null);
	let loaded = $state(false);

	const items = $derived.by(() => {
		const trackById = new Map(tracks().map((track) => [track.id, track]));
		return (playlist?.tracks ?? []).flatMap((id, index): CollectionItem[] => {
			const track = trackById.get(id);
			return track ? [{ ...track, position: index + 1 }] : [];
		});
	});

	async function reload() {
		await refreshLibrary();
		playlist = (await OPFS.get().playlist(data.playlistId)) ?? null;
		if (playlist) title.set(playlist.name);
		loaded = true;
	}

	async function update(changes: Partial<Playlist>) {
		if (!playlist) return;
		await OPFS.playlist().edit({ ...playlist, ...changes });
		await reload();
	}

	async function saveDetails(name: string, description: string, image: Blob | null) {
		if (!playlist) return;
		await update({
			name: name.trim() || playlist.name,
			description: description.trim(),
			image: image ?? playlist.image
		});
	}

	async function addTracks(ids: string[]) {
		await update({ tracks: [...new Set([...(playlist?.tracks ?? []), ...ids])] });
	}

	async function moveTrack(from: number, to: number) {
		const next = [...(playlist?.tracks ?? [])];
		if (from === to || !next[from]) return;
		const [moved] = next.splice(from, 1);
		next.splice(to, 0, moved);
		await update({ tracks: next });
	}

	async function removeTrack(index: number) {
		if (!playlist) return;
		await OPFS.playlist().remove(playlist, index);
		await reload();
	}

	async function deletePlaylist() {
		if (!playlist) return;
		const confirmed = await confirmDialog({
			headline: 'Delete playlist?',
			message: `"${playlist.name}" will be permanently deleted. Its tracks will stay in your library.`
		});
		if (!confirmed) return;
		await OPFS.playlist().delete(playlist);
		await refreshLibrary();
		goto('/playlists');
	}

	onMount(reload);
</script>

<CollectionView
	collection={playlist}
	{loaded}
	{items}
	onSave={saveDetails}
	onSend={() => playlist && sendPlaylist(playlist)}
	onDelete={deletePlaylist}
	onAdd={addTracks}
	onRemove={removeTrack}
	onMove={moveTrack}
/>
