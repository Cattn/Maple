<script lang="ts">
	import ExternalLyrics from './ExternalLyrics.svelte';
	import { artistsOf, artistText } from '#lib/artists.ts';
	import UserSettings from '#lib/preferences/usersettings.ts';
	import { onMount, type Snippet } from 'svelte';
	import type { Song, Playlist, Album, Artist } from '#lib/types/index.ts';
	import { playlists } from '#lib/global.svelte.ts';
	import { OPFS } from '#lib/opfs.ts';
	import Artwork from './Artwork.svelte';
	import { generatedArtwork, isGeneratedArtwork } from '#lib/artwork.ts';
	import { goto } from '$app/navigation';
	import { refreshLibrary } from '#lib/global.svelte.ts';
	import { v4 as uuidv4 } from 'uuid';
	import { startPlayback } from '#lib/player.ts';
	import { recentlyPlayedManager, type QueueSource } from '#lib/store.ts';
	import { confirmDialog } from '#lib/confirm.svelte.ts';
	import { openSendPopup, sendAlbum, sendPlaylist } from '#lib/devices.ts';
	import { addToQueue } from '#lib/queue.ts';
	import { longPress } from '#lib/longPress.ts';
	import { collectionSongs } from '#lib/collections.ts';

	const CONTEXT_MENU_EVENT = 'track-context-menu-open';

	let pos = $state({ x: 0, y: 0 });
	let menu = $state({ h: 0, w: 0 });
	let browser = $state({ h: 0, w: 0 });
	let showMenu = $state(false);
	let heldOpen = false;
	let showPlaylistSubmenu = $state(false);
	const spaceRight = $derived(browser.w - pos.x - menu.w);
	const submenuLeft = $derived(spaceRight < 220 && pos.x > spaceRight);
	let content: HTMLDivElement | undefined = $state(undefined);
	let card: HTMLDivElement | undefined = $state(undefined);
	let hideSubmenuTimeout: ReturnType<typeof setTimeout> | null = null;

	let {
		track,
		playlist,
		album,
		artist,
		type = 'track',
		queue = [],
		queueSource,
		onDelete,
		card: customCard
	}: {
		track?: Song;
		playlist?: Playlist;
		album?: Album;
		artist?: Artist;
		type?: string;
		queue?: Song[];
		queueSource?: { type?: QueueSource; id?: string; label?: string };
		onDelete?: () => void;
		card?: Snippet;
	} = $props();

	const coverAlt = $derived([track?.title, track && artistText(track)].filter(Boolean).join(' - '));

	function portalToBody(node: HTMLElement) {
		if (typeof document !== 'undefined' && node.parentNode !== document.body) {
			document.body.appendChild(node);
		}
		return {
			destroy() {
				if (typeof document !== 'undefined' && node.parentNode === document.body) {
					document.body.removeChild(node);
				}
			}
		};
	}

	onMount(() => {
		const handleOtherMenuOpen = (e: CustomEvent) => {
			if (e.detail !== content) {
				showMenu = false;
				showPlaylistSubmenu = false;
				if (hideSubmenuTimeout) {
					clearTimeout(hideSubmenuTimeout);
					hideSubmenuTimeout = null;
				}
			}
		};

		window.addEventListener(CONTEXT_MENU_EVENT, handleOtherMenuOpen as EventListener);

		return () => {
			window.removeEventListener(CONTEXT_MENU_EVENT, handleOtherMenuOpen as EventListener);
			if (hideSubmenuTimeout) {
				clearTimeout(hideSubmenuTimeout);
				hideSubmenuTimeout = null;
			}
		};
	});

	function rightClickContextMenu(e: MouseEvent): void {
		e.preventDefault();
		e.stopPropagation();
		heldOpen = false;
		openMenuAt(e.clientX, e.clientY);
	}

	function openMenuFromHold(x: number, y: number): void {
		heldOpen = true;
		openMenuAt(x, y);
	}

	function openMenuAt(x: number, y: number): void {
		window.dispatchEvent(
			new CustomEvent(CONTEXT_MENU_EVENT, {
				detail: content
			})
		);

		browser = {
			w: window.innerWidth,
			h: window.innerHeight
		};

		pos = {
			x,
			y
		};

		if (browser.h - pos.y < menu.h) pos.y -= menu.h;
		if (browser.w - pos.x < menu.w) pos.x -= menu.w;

		showMenu = false;
		showPlaylistSubmenu = false;
		if (hideSubmenuTimeout) {
			clearTimeout(hideSubmenuTimeout);
			hideSubmenuTimeout = null;
		}
		setTimeout(() => {
			showMenu = true;
		}, 0);
	}

	function onPageClick(e: MouseEvent): void {
		if (!content) return;

		const rect = content.getBoundingClientRect();
		const isOutside =
			e.clientX < rect.left ||
			e.clientX > rect.right ||
			e.clientY < rect.top ||
			e.clientY > rect.bottom;

		if (isOutside) {
			showMenu = false;
			showPlaylistSubmenu = false;
			if (hideSubmenuTimeout) {
				clearTimeout(hideSubmenuTimeout);
				hideSubmenuTimeout = null;
			}
		}
	}

	function onPageKeydown(e: KeyboardEvent): void {
		if (!showMenu || e.key !== 'Escape') return;
		showMenu = false;
		showPlaylistSubmenu = false;
		card?.focus();
	}

	function handleCardKeydown(e: KeyboardEvent): void {
		if (e.target === e.currentTarget && e.key === 'Enter') handleTrackClick();
	}

	function getContextMenuDimension(node: HTMLDivElement): void {
		menu = {
			h: node.offsetHeight,
			w: node.offsetWidth
		};
		pos = {
			x: Math.max(8, Math.min(pos.x, window.innerWidth - menu.w - 8)),
			y: Math.max(8, Math.min(pos.y, window.innerHeight - menu.h - 8))
		};
		content = node;
		if (!heldOpen) node.querySelector('button')?.focus({ preventScroll: true });
	}

	async function handleDelete() {
		showMenu = false;
		showPlaylistSubmenu = false;
		if (hideSubmenuTimeout) {
			clearTimeout(hideSubmenuTimeout);
			hideSubmenuTimeout = null;
		}

		const name = track?.title ?? playlist?.name ?? album?.name ?? artist?.name ?? 'this item';
		const kind = { track: 'track', playlist: 'playlist', album: 'album', artist: 'artist' }[type];
		if (!kind) return;
		let headline = `Delete ${kind}?`;
		let message: string;
		let confirmLabel: string | undefined;
		if (type === 'playlist') {
			message = `"${name}" will be permanently deleted. Its tracks will stay in your library.`;
		} else if (type === 'track') {
			if (track?.source?.kind === 'linked-folder') {
				headline = 'Remove track?';
				message = `"${name}" will be removed from your library. The file in your linked folder won't be deleted.`;
				confirmLabel = 'Remove';
			} else {
				message = `"${name}" will be permanently deleted from this device.`;
			}
		} else {
			const items =
				type === 'album' && album
					? await collectionSongs('album', album.id)
					: type === 'artist' && artist
						? (await OPFS.get().tracks()).filter(
								(song) => artist.tracks?.includes(song.id) || artistsOf(song).includes(artist.name)
							)
						: [];
			const linkedCount = items.filter((song) => song.source?.kind === 'linked-folder').length;
			if (items.length > 0 && linkedCount === items.length) {
				headline = `Remove ${kind}?`;
				message = `"${name}" and its tracks will be removed from your library. Files in linked folders won't be deleted.`;
				confirmLabel = 'Remove';
			} else if (linkedCount > 0) {
				message = `"${name}" will be removed from your library. Tracks stored on this device will be permanently deleted, while files in linked folders won't be deleted.`;
			} else {
				message = `"${name}" and all of its tracks will be permanently deleted from this device.`;
			}
		}
		if (!(await confirmDialog({ headline, message, confirmLabel }))) return;

		let deletedTracks: string[] = [];
		if (type === 'track' && track) {
			await OPFS.track().delete(track);
			deletedTracks = [track.id];
		} else if (type === 'playlist' && playlist) {
			await OPFS.playlist().delete(playlist);
		} else if (type === 'album' && album) {
			deletedTracks = await OPFS.album().deleteWithTracks(album);
		} else if (type === 'artist' && artist) {
			deletedTracks = await OPFS.artist().deleteWithTracks(artist);
		} else {
			return;
		}

		deletedTracks.forEach((id) => recentlyPlayedManager.remove(id));
		await refreshLibrary();
		onDelete?.();
	}

	async function handleDuplicate() {
		console.log('Duplicate clicked');
		showMenu = false;
		showPlaylistSubmenu = false;
		if (hideSubmenuTimeout) {
			clearTimeout(hideSubmenuTimeout);
			hideSubmenuTimeout = null;
		}

		if (type !== 'playlist' || !playlist) return;

		await refreshLibrary();
		const existing = await OPFS.get().playlist(playlist.id);
		if (!existing) return;

		const now = Date.now();
		let image: any = null;
		if (isGeneratedArtwork(existing.image)) {
			image = existing.image;
		} else if (typeof existing.image === 'string' && existing.image) {
			const res = await OPFS.get().image(existing.image);
			const buf = await res.arrayBuffer();
			image = new Blob([buf]);
		} else if (existing.image instanceof Blob) {
			image = existing.image;
		} else {
			image = generatedArtwork(existing.name);
		}

		const newId = uuidv4();
		const duplicated: Playlist = {
			...existing,
			id: newId,
			name: `${existing.name} (Copy)`,
			tracks: (existing.tracks ?? []) as unknown as string[],
			image,
			createdAt: now,
			modifiedAt: now
		};

		await OPFS.addPlaylist(duplicated);
		await refreshLibrary();
		goto(`/playlists/playlist/${newId}`);
	}

	function handleRemove() {
		console.log('Remove clicked');
		showMenu = false;
		showPlaylistSubmenu = false;
		if (hideSubmenuTimeout) {
			clearTimeout(hideSubmenuTimeout);
			hideSubmenuTimeout = null;
		}
	}

	async function handleAddToPlaylist(playlist?: any) {
		console.log('Add to playlist clicked', playlist);
		showMenu = false;
		showPlaylistSubmenu = false;
		if (hideSubmenuTimeout) {
			clearTimeout(hideSubmenuTimeout);
			hideSubmenuTimeout = null;
		}

		if (type === 'track' && track) {
			if (playlist === 'new') {
				goto(`/playlists/create?addTrack=${track.id}`);
				return;
			}
			if (playlist && typeof playlist === 'object') {
				await OPFS.track().addToPlaylist(track, playlist);
				await refreshLibrary();
			}
			return;
		}

		if (type === 'album' && album) {
			if (playlist === 'new') {
				goto(`/playlists/create?addAlbum=${album.id}`);
				return;
			}
			if (playlist && typeof playlist === 'object') {
				await refreshLibrary();
				const albumData = await OPFS.get().album(album.id);
				const existingPlaylist = await OPFS.get().playlist(playlist.id);
				if (!albumData || !existingPlaylist) return;
				const toAdd = (albumData.tracks ?? []) as unknown as string[];
				const merged = Array.from(new Set([...(existingPlaylist.tracks ?? ([] as any)), ...toAdd]));
				await OPFS.playlist().edit({ ...existingPlaylist, tracks: merged });
				await refreshLibrary();
			}
			return;
		}
	}

	async function handleAddToQueue() {
		showMenu = false;
		showPlaylistSubmenu = false;
		if (hideSubmenuTimeout) {
			clearTimeout(hideSubmenuTimeout);
			hideSubmenuTimeout = null;
		}
		if (type === 'track' && track) return addToQueue([track], track.title);
		if (type === 'album' && album) return addToQueue(await collectionSongs('album', album.id), album.name);
		if (type === 'playlist' && playlist) {
			return addToQueue(await collectionSongs('playlist', playlist.id), playlist.name);
		}
		if (type === 'artist' && artist) return addToQueue(await collectionSongs('artist', artist.id), artist.name);
	}

	function handleSendTrackToDevice() {
		showMenu = false;
		showPlaylistSubmenu = false;
		if (hideSubmenuTimeout) {
			clearTimeout(hideSubmenuTimeout);
			hideSubmenuTimeout = null;
		}
		// TransferDialog (in the root layout) shows the device picker.
		if (track) void openSendPopup({ songs: [track] });
	}

	async function handleSendAlbumToDevice() {
		showMenu = false;
		showPlaylistSubmenu = false;
		if (hideSubmenuTimeout) {
			clearTimeout(hideSubmenuTimeout);
			hideSubmenuTimeout = null;
		}
		if (album) await sendAlbum(album);
	}

	async function handleSendPlaylistToDevice() {
		showMenu = false;
		showPlaylistSubmenu = false;
		if (hideSubmenuTimeout) {
			clearTimeout(hideSubmenuTimeout);
			hideSubmenuTimeout = null;
		}
		if (playlist) await sendPlaylist(playlist);
	}

	function handlePlaylistHover(event: PointerEvent) {
		if (event.pointerType === 'mouse') openPlaylistSubmenu();
	}

	function openPlaylistSubmenu() {
		if (hideSubmenuTimeout) {
			clearTimeout(hideSubmenuTimeout);
			hideSubmenuTimeout = null;
		}
		showPlaylistSubmenu = true;
	}

	function handlePlaylistLeave(event: PointerEvent) {
		if (event.pointerType !== 'mouse') return;
		hideSubmenuTimeout = setTimeout(() => {
			showPlaylistSubmenu = false;
			hideSubmenuTimeout = null;
		}, 300);
	}

	function handleTrackClick() {
		if (type === 'track') {
			if (!track) return;
			const queueItems = queue.length ? queue : [track];
			startPlayback(queueItems.slice(), track.id, queueSource);
		} else if (type === 'playlist') {
			goto(`/playlists/playlist/${playlist?.id}`);
		} else if (type === 'album') {
			goto(`/albums/album/${album?.id}`);
		} else if (type === 'artist') {
			goto(`/artists/artist/${artist?.id}`);
		}
	}
</script>

{#if showMenu}
	<div
		bind:this={content}
		use:portalToBody
		use:getContextMenuDimension
		style="position: fixed; top: {pos.y}px; left: {pos.x}px; z-index: 1000;"
		class="scale-100 transform opacity-100 transition-all duration-100"
	>
		<div class="bg-surface-container border-outline min-w-48 rounded-xl border py-2 shadow-lg">
			{#snippet deleteItem()}
				<button
					onclick={handleDelete}
					class="text-on-surface hover:bg-surface-container-high flex w-full items-center px-4 py-3 text-left transition-colors duration-150"
				>
					<svg
						class="mr-3 flex-shrink-0"
						xmlns="http://www.w3.org/2000/svg"
						width="20"
						height="20"
						viewBox="0 0 24 24"
					>
						<path
							fill="currentColor"
							d="M7 21q-.825 0-1.412-.587T5 19V6H4V4h5V3h6v1h5v2h-1v13q0 .825-.587 1.413T17 21zM17 6H7v13h10zM9 17h2V8H9zm4 0h2V8h-2zM7 6v13z"
						/>
					</svg>
					<span class="text-sm font-medium">Delete</span>
				</button>
			{/snippet}
			<button
				onclick={handleAddToQueue}
				class="text-on-surface hover:bg-surface-container-high flex w-full items-center px-4 py-3 text-left transition-colors duration-150"
			>
				<svg class="mr-3 flex-shrink-0" xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24">
					<path fill="currentColor" d="M16 20q-1.25 0-2.125-.875T13 17t.875-2.125T16 14q.275 0 .525.038T17 14.2V7q0-.425.288-.712T18 6h3q.425 0 .713.288T22 7t-.288.713T21 8h-2v9q0 1.25-.875 2.125T16 20M4 16q-.425 0-.712-.288T3 15t.288-.712T4 14h6q.425 0 .713.288T11 15t-.288.713T10 16zm0-4q-.425 0-.712-.288T3 11t.288-.712T4 10h10q.425 0 .713.288T15 11t-.288.713T14 12zm0-4q-.425 0-.712-.288T3 7t.288-.712T4 6h10q.425 0 .713.288T15 7t-.288.713T14 8z" />
				</svg>
				<span class="text-sm font-medium">Add to queue</span>
			</button>
			<!-- Tracks, albums and playlists list Delete last, after what can be done with them. -->
			{#if type !== 'track' && type !== 'album' && type !== 'playlist'}
				{@render deleteItem()}
			{/if}

			{#if type === 'playlist'}
				<button
					onclick={handleDuplicate}
					class="text-on-surface hover:bg-surface-container-high flex w-full items-center px-4 py-3 text-left transition-colors duration-150"
				>
					<svg
						class="mr-3 flex-shrink-0"
						xmlns="http://www.w3.org/2000/svg"
						width="20"
						height="20"
						viewBox="0 0 24 24"
					>
						<path
							fill="currentColor"
							d="M7 17q-.825 0-1.412-.587T5 15V5q0-.825.588-1.412T7 3h8q.825 0 1.413.588T17 5v2h-2V5H7v10h2v2zm4 4q-.825 0-1.412-.587T9 19V9q0-.825.588-1.412T11 7h8q.825 0 1.413.588T21 9v10q0 .825-.587 1.413T19 21zm0-2h8V9h-8z"
						/>
					</svg>
					<span class="text-sm font-medium">Duplicate</span>
				</button>
				<button
					onclick={handleSendPlaylistToDevice}
					class="text-on-surface hover:bg-surface-container-high flex w-full items-center px-4 py-3 text-left transition-colors duration-150"
				>
					<svg class="mr-3 flex-shrink-0" xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24">
						<path fill="currentColor" d="M3 20V4l19 8zm2-3l11.85-5L5 7v3.5l6 1.5l-6 1.5zm0 0V7z" />
					</svg>
					<span class="text-sm font-medium">Send</span>
				</button>
				{@render deleteItem()}
			{/if}

			{#if type === 'track' || type === 'album'}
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
							>
								<path
									fill="currentColor"
									d="M11 17h2v-4h4v-2h-4V7h-2v4H7v2h4zm1 5q-2.075 0-3.9-.788t-3.175-2.137T2.788 15.9T2 12t.788-3.9t2.137-3.175T8.1 2.788T12 2t3.9.788t3.175 2.137T21.213 8.1T22 12t-.788 3.9t-2.137 3.175t-3.175 2.138T12 22m0-2q3.35 0 5.675-2.325T20 12t-2.325-5.675T12 4T6.325 6.325T4 12t2.325 5.675T12 20m0-8"
								/>
							</svg>
							<span class="text-sm font-medium">Add to Playlist</span>
						</div>
						<svg
							class="h-4 w-4 transform transition-transform duration-200 {showPlaylistSubmenu
								? 'rotate-90'
								: ''}"
							xmlns="http://www.w3.org/2000/svg"
							viewBox="0 0 24 24"
						>
							<path fill="currentColor" d="M8.59 16.58L13.17 12L8.59 7.41L10 6l6 6l-6 6z" />
						</svg>
					</button>

					{#if showPlaylistSubmenu}
						<div
							role="menu"
							tabindex="-1"
							onpointerenter={handlePlaylistHover}
							onpointerleave={handlePlaylistLeave}
							class={[
								'bg-surface-container border-outline absolute top-0 z-50 max-h-80 w-max min-w-40 overflow-y-auto rounded-xl border py-2 shadow-lg',
								submenuLeft ? 'right-full mr-1' : 'left-full ml-1'
							]}
							style:max-width="{Math.max(160, (submenuLeft ? pos.x : spaceRight) - 12)}px"
						>
							{#each playlists() as playlist}
								<button
									onclick={() => handleAddToPlaylist(playlist)}
									class="text-on-surface hover:bg-surface-container-high w-full px-4 py-2 text-left text-sm transition-colors duration-150"
								>
									{playlist.name}
								</button>
							{/each}
							<hr class="border-outline-variant my-2" />
							<button
								onclick={() => handleAddToPlaylist('new')}
								class="text-on-surface hover:bg-surface-container-high flex w-full items-center px-4 py-2 text-left text-sm transition-colors duration-150"
							>
								<svg class="mr-2 h-4 w-4" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
									<path fill="currentColor" d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z" />
								</svg>
								Create New Playlist
							</button>
						</div>
					{/if}
				</div>
			{/if}
			{#if type === 'album'}
				<button
					onclick={handleSendAlbumToDevice}
					class="text-on-surface hover:bg-surface-container-high flex w-full items-center px-4 py-3 text-left transition-colors duration-150"
				>
					<svg class="mr-3 flex-shrink-0" xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24">
						<path fill="currentColor" d="M3 20V4l19 8zm2-3l11.85-5L5 7v3.5l6 1.5l-6 1.5zm0 0V7z" />
					</svg>
					<span class="text-sm font-medium">Send</span>
				</button>
				{@render deleteItem()}
			{/if}
			{#if type === 'track'}
				<button
					onclick={handleSendTrackToDevice}
					class="text-on-surface hover:bg-surface-container-high flex w-full items-center px-4 py-3 text-left transition-colors duration-150"
				>
					<svg class="mr-3 flex-shrink-0" xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24">
						<path fill="currentColor" d="M3 20V4l19 8zm2-3l11.85-5L5 7v3.5l6 1.5l-6 1.5zm0 0V7z" />
					</svg>
					<span class="text-sm font-medium">Send</span>
				</button>
				{#if track && UserSettings.preferences.addExternalLyrics}
					<ExternalLyrics {track} onDone={() => (showMenu = false)} />
				{/if}
				{@render deleteItem()}
			{/if}
		</div>
	</div>
{/if}

<svelte:window on:click={onPageClick} on:keydown={onPageKeydown} />

{#if customCard}
	<div
		bind:this={card}
		class="custom-card focus-none"
		role="button"
		tabindex="0"
		aria-label={track?.title ?? playlist?.name ?? album?.name ?? artist?.name}
		onclick={handleTrackClick}
		onkeydown={handleCardKeydown}
		oncontextmenu={rightClickContextMenu}
		use:longPress={openMenuFromHold}
	>
		{@render customCard()}
	</div>
{:else}
	<div
		bind:this={card}
		class="track-card focus-none mt-4 ml-4 flex w-full min-w-0 flex-col md:mt-5 md:ml-0"
		role="button"
		tabindex="0"
		onkeydown={handleCardKeydown}
		oncontextmenu={rightClickContextMenu}
		use:longPress={openMenuFromHold}
	>
		<button
			type="button"
			tabindex="-1"
			class="cover-button h-44 w-44 shrink-0 cursor-pointer overflow-hidden rounded-lg border-none bg-transparent p-0 transition-all duration-300 ease-in-out select-none hover:scale-102 hover:shadow-lg active:scale-98 md:aspect-square md:h-auto md:w-full md:max-w-60 lg:max-w-64"
			onclick={handleTrackClick}
			aria-label={coverAlt}
		>
			<Artwork
				path={track?.image}
				label={track?.album || track?.title}
				kind="song"
				alt={coverAlt}
				class="h-full w-full"
			/>
		</button>
		<div class="flex w-44 flex-col select-none md:w-full md:max-w-60 lg:max-w-64">
			<p
				class="song-titles mt-2"
				title={track?.title}
			>
				{track?.title}
			</p>
			<p class="song-artists" title={track && artistText(track)}>
				{track && artistText(track)}
			</p>
		</div>
	</div>
{/if}

<style>
	.song-titles {
		color: var(--color-secondary);
		font-size: 16px;
		font-family: 'Roboto Flex', sans-serif;
		font-weight: 800;
		font-style: normal;
		line-height: 20px;
		font-variation-settings:
			'slnt' 0,
			'wdth' 120,
			'GRAD' 77,
			'XOPQ' 96,
			'XTRA' 468,
			'YOPQ' 75,
			'YTAS' 750,
			'YTDE' -203,
			'YTFI' 728,
			'YTLC' 514,
			'YTUC' 712;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		width: 100%;
	}

	.song-artists {
		color: var(--color-secondary-fixed);
		font-size: 14px;
		font-family: 'Roboto Flex', sans-serif;
		font-weight: 300;
		font-style: normal;
		line-height: 20px;
		font-variation-settings:
			'slnt' 0,
			'wdth' 100,
			'GRAD' -125,
			'XOPQ' 90,
			'XTRA' 468,
			'YOPQ' 88,
			'YTAS' 750,
			'YTDE' -203,
			'YTFI' 728,
			'YTLC' 514,
			'YTUC' 712;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		width: 100%;
	}

	.custom-card,
	.track-card {
		-webkit-touch-callout: none;
	}

	.custom-card {
		border-radius: 1.5rem;
		cursor: pointer;
		user-select: none;
	}

	.custom-card:focus-visible {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: -3px;
	}

	.track-card:focus-visible .cover-button {
		animation: var(--m3-util-refocus);
	}

	@media (min-width: 768px) {
		.song-titles {
			font-size: 20px;
		}
		.song-artists {
			font-size: 16px;
		}
	}
</style>
