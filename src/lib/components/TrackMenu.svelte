<script lang="ts" module>
	export const CONTEXT_MENU_EVENT = 'track-context-menu-open';
</script>

<script lang="ts">
	import ExternalLyrics from './ExternalLyrics.svelte';
	import UserSettings from '#lib/preferences/usersettings.ts';
	import type { Song } from '#lib/types/index.ts';
	import { playlists, refreshLibrary } from '#lib/global.svelte.ts';
	import { OPFS } from '#lib/opfs.ts';
	import { goto } from '$app/navigation';
	import { recentlyPlayedManager } from '#lib/store.ts';
	import { confirmDialog } from '#lib/confirm.svelte.ts';
	import { addToQueue } from '#lib/queue.ts';

	let {
		track,
		position,
		onClose,
		onRemove,
		onDelete,
		queueable = true
	}: {
		track: Song;
		position: { top: number; left: number; above?: number };
		onClose: () => void;
		onRemove?: () => void;
		onDelete?: () => void;
		queueable?: boolean;
	} = $props();

	let showPlaylistSubmenu = $state(false);
	let menuHeight = $state(0);
	const flips = $derived(position.above !== undefined);
	const top = $derived(
		flips && position.top + menuHeight > window.innerHeight - 8
			? Math.max(8, position.above! - menuHeight)
			: position.top
	);
	let content: HTMLDivElement | undefined = $state(undefined);
	let hideSubmenuTimeout: ReturnType<typeof setTimeout> | null = null;

	function portalToBody(node: HTMLElement) {
		if (typeof document !== 'undefined' && node.parentNode !== document.body) {
			document.body.appendChild(node);
		}
		const onOtherMenuOpen = (e: Event) => {
			if ((e as CustomEvent).detail !== node) close();
		};
		window.dispatchEvent(new CustomEvent(CONTEXT_MENU_EVENT, { detail: node }));
		window.addEventListener(CONTEXT_MENU_EVENT, onOtherMenuOpen);
		return {
			destroy() {
				window.removeEventListener(CONTEXT_MENU_EVENT, onOtherMenuOpen);
				if (typeof document !== 'undefined' && node.parentNode === document.body) {
					document.body.removeChild(node);
				}
			}
		};
	}

	function clearSubmenuTimeout() {
		if (hideSubmenuTimeout) {
			clearTimeout(hideSubmenuTimeout);
			hideSubmenuTimeout = null;
		}
	}

	function close() {
		showPlaylistSubmenu = false;
		clearSubmenuTimeout();
		onClose();
	}

	function onPageClick(e: MouseEvent) {
		if (!content) return;
		const rect = content.getBoundingClientRect();
		const isOutside =
			e.clientX < rect.left ||
			e.clientX > rect.right ||
			e.clientY < rect.top ||
			e.clientY > rect.bottom;
		if (isOutside) close();
	}

	function handleAddToQueue() {
		const song = track;
		close();
		void addToQueue([song], song.title);
	}

	async function handleDelete() {
		const song = track;
		const deleted = onDelete;
		close();
		const linked = song.source?.kind === 'linked-folder';
		const confirmed = await confirmDialog({
			headline: linked ? 'Remove track?' : 'Delete track?',
			message: linked
				? `"${song.title}" will be removed from your library. The file in your linked folder won't be deleted.`
				: `"${song.title}" will be permanently deleted from this device.`,
			confirmLabel: linked ? 'Remove' : undefined
		});
		if (!confirmed) return;
		await OPFS.track().delete(song);
		recentlyPlayedManager.remove(song.id);
		await refreshLibrary();
		deleted?.();
	}

	function handleRemove() {
		onRemove?.();
		close();
	}

	function handleAddToPlaylist(playlist?: any) {
		const song = track;
		close();
		if (playlist === 'new') {
			goto(`/playlists/create?addTrack=${song.id}`);
			return;
		}
		if (playlist && typeof playlist === 'object') {
			OPFS.track()
				.addToPlaylist(song, playlist)
				.then(() => refreshLibrary());
		}
	}

	function handlePlaylistHover(event: PointerEvent) {
		if (event.pointerType === 'mouse') openPlaylistSubmenu();
	}

	function openPlaylistSubmenu() {
		clearSubmenuTimeout();
		showPlaylistSubmenu = true;
	}

	function handlePlaylistLeave(event: PointerEvent) {
		if (event.pointerType !== 'mouse') return;
		hideSubmenuTimeout = setTimeout(() => {
			showPlaylistSubmenu = false;
			hideSubmenuTimeout = null;
		}, 300);
	}

	$effect(() => clearSubmenuTimeout);
</script>

<svelte:window onclick={onPageClick} />

<div
	bind:this={content}
	bind:offsetHeight={menuHeight}
	use:portalToBody
	class="track-menu fixed opacity-100"
	style="z-index: 3000;"
	style:top={`${top}px`}
	style:visibility={flips && !menuHeight ? 'hidden' : undefined}
	style:left={`${position.left}px`}
>
	<div class="bg-surface border-outline min-w-48 rounded-xl border py-2 shadow-2xl">
		{#if queueable}
			<button
				onclick={handleAddToQueue}
				class="text-on-surface hover:bg-surface-container-high flex w-full items-center px-4 py-3 text-left transition-colors duration-150"
			>
				<svg class="mr-3 flex-shrink-0" xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24">
					<path fill="currentColor" d="M16 20q-1.25 0-2.125-.875T13 17t.875-2.125T16 14q.275 0 .525.038T17 14.2V7q0-.425.288-.712T18 6h3q.425 0 .713.288T22 7t-.288.713T21 8h-2v9q0 1.25-.875 2.125T16 20M4 16q-.425 0-.712-.288T3 15t.288-.712T4 14h6q.425 0 .713.288T11 15t-.288.713T10 16zm0-4q-.425 0-.712-.288T3 11t.288-.712T4 10h10q.425 0 .713.288T15 11t-.288.713T14 12zm0-4q-.425 0-.712-.288T3 7t.288-.712T4 6h10q.425 0 .713.288T15 7t-.288.713T14 8z" />
				</svg>
				<span class="text-sm font-medium">Add to queue</span>
			</button>
		{/if}
		<div class="relative">
			<button
				onpointerenter={handlePlaylistHover}
				onpointerleave={handlePlaylistLeave}
				onclick={openPlaylistSubmenu}
				class="text-on-surface hover:bg-surface-container-high flex w-full items-center justify-between px-4 py-3 text-left transition-colors duration-150"
			>
				<div class="flex items-center">
					<svg
						class="mr-3 flex-shrink-0"
						xmlns="http://www.w3.org/2000/svg"
						width="20"
						height="20"
						viewBox="0 0 24 24"
						><path
							fill="currentColor"
							d="M11 17h2v-4h4v-2h-4V7h-2v4H7v2h4zm1 5q-2.075 0-3.9-.788t-3.175-2.137T2.788 15.9T2 12t.788-3.9t2.137-3.175T8.1 2.788T12 2t3.9.788t3.175 2.137T21.213 8.1T22 12t-.788 3.9t-2.137 3.175t-3.175 2.138T12 22m0-2q3.35 0 5.675-2.325T20 12t-2.325-5.675T12 4T6.325 6.325T4 12t2.325 5.675T12 20m0-8"
						/></svg
					>
					<span class="text-sm font-medium">Add to Playlist</span>
				</div>
				<svg
					class="h-4 w-4 transform transition-transform duration-200 {showPlaylistSubmenu
						? 'rotate-90'
						: ''}"
					xmlns="http://www.w3.org/2000/svg"
					viewBox="0 0 24 24"
					><path fill="currentColor" d="M8.59 16.58L13.17 12L8.59 7.41L10 6l6 6l-6 6z" /></svg
				>
			</button>

			{#if showPlaylistSubmenu}
				<div
					role="menu"
					tabindex="-1"
					onpointerenter={handlePlaylistHover}
					onpointerleave={handlePlaylistLeave}
					class="bg-surface border-outline absolute top-0 mr-1 min-w-40 rounded-xl border py-2 shadow-2xl"
					style:right={'100%'}
					style="z-index: 2100;"
				>
					{#each playlists() as p}
						<button
							onclick={() => handleAddToPlaylist(p)}
							class="text-on-surface hover:bg-surface-container-high w-full px-4 py-2 text-left text-sm transition-colors duration-150"
						>
							{p.name}
						</button>
					{/each}
					<hr class="border-outline-variant my-2" />
					<button
						onclick={() => handleAddToPlaylist('new')}
						class="text-on-surface hover:bg-surface-container-high flex w-full items-center px-4 py-2 text-left text-sm transition-colors duration-150"
					>
						<svg class="mr-2 h-4 w-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"
							><path fill="currentColor" d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z" /></svg
						>
						Create New Playlist
					</button>
				</div>
			{/if}
		</div>
		{#if UserSettings.preferences.addExternalLyrics}
			<ExternalLyrics {track} onDone={close} />
		{/if}
		<button
			onclick={onRemove ? handleRemove : handleDelete}
			class="text-on-surface hover:bg-surface-container-high flex w-full items-center px-4 py-3 text-left transition-colors duration-150"
		>
			<svg
				class="mr-3 flex-shrink-0"
				xmlns="http://www.w3.org/2000/svg"
				width="20"
				height="20"
				viewBox="0 0 24 24"
				><path
					fill="currentColor"
					d="M7 21q-.825 0-1.412-.587T5 19V6H4V4h5V3h6v1h5v2h-1v13q0 .825-.587 1.413T17 21zM17 6H7v13h10zM9 17h2V8H9zm4 0h2V8h-2zM7 6v13z"
				/></svg
			>
			<span class="text-sm font-medium">{onRemove ? 'Remove' : 'Delete'}</span>
		</button>
	</div>
</div>
