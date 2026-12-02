<script lang="ts">
	import ExternalLyrics from './ExternalLyrics.svelte';
	import UserSettings from '$lib/preferences/usersettings';
	import { onMount } from 'svelte';
	import type { Song, Playlist, Album, Artist } from '$lib/types';
	import { playlists, tracks } from '$lib/global.svelte';
	import { OPFS } from '$lib/opfs';
	import Lazy from 'svelte-lazy';
	import { goto } from '$app/navigation';
	import { refreshLibrary } from '$lib/global.svelte';
	import { v4 as uuidv4 } from 'uuid';
	import { startPlayback } from '$lib/player';
	import { recentlyPlayedManager, type QueueSource } from '$lib/store';
	import { confirmDialog } from '$lib/confirm.svelte';
	import { openSendPopup } from '$lib/devices';

	const DEFAULT_PLACEHOLDER =
		'https://raw.githubusercontent.com/Cattn/Maple/8c1ab06960d3cec36714bf99cd6cee4ebb53913a/static/temp/MapleD.svg';

	const CONTEXT_MENU_EVENT = 'track-context-menu-open';

	let pos = $state({ x: 0, y: 0 });
	let menu = $state({ h: 0, w: 0 });
	let browser = $state({ h: 0, w: 0 });
	let showMenu = $state(false);
	let showPlaylistSubmenu = $state(false);
	let content: HTMLDivElement | undefined = $state(undefined);
	let card: HTMLDivElement | undefined = $state(undefined);
	let hideSubmenuTimeout: number | null = null;

	let {
		track,
		playlist,
		album,
		artist,
		type = 'track',
		queue = [],
		queueSource,
		onDelete
	}: {
		track?: Song;
		playlist?: Playlist;
		album?: Album;
		artist?: Artist;
		type?: string;
		queue?: Song[];
		queueSource?: { type?: QueueSource; id?: string; label?: string };
		onDelete?: () => void;
	} = $props();

	const USE_ARTIST_SVG = true;

	let imagePath = $derived(
		(track?.image || playlist?.image || album?.image || artist?.image) as string | undefined
	);
	let cachedImageUrl = $derived(imagePath && OPFS.cachedImageUrl(imagePath));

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
			x: e.clientX,
			y: e.clientY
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
		content = node;
		node.querySelector('button')?.focus({ preventScroll: true });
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
		const message =
			type === 'album' || type === 'artist'
				? `"${name}" and all of its tracks will be permanently deleted from this device.`
				: type === 'playlist'
					? `"${name}" will be permanently deleted. Its tracks will stay in your library.`
					: `"${name}" will be permanently deleted from this device.`;
		if (!(await confirmDialog({ headline: `Delete ${kind}?`, message }))) return;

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
		if (typeof existing.image === 'string' && existing.image) {
			const res = await OPFS.get().image(existing.image);
			const buf = await res.arrayBuffer();
			image = new Blob([buf]);
		} else if (existing.image instanceof Blob) {
			image = existing.image;
		} else {
			const placeholder = await fetch('/placeholder.png');
			image = await placeholder.blob();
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
		if (!album) return;
		// The album's tracks, in album order (disc, then track number), so they arrive that way.
		const current = (await OPFS.get().album(album.id)) ?? album;
		const ids = new Set(current.tracks ?? []);
		const songs = tracks()
			.filter((song) => ids.has(song.id))
			.sort(
				(a, b) =>
					(a.disk || 1) - (b.disk || 1) ||
					(a.trackNumber || 0) - (b.trackNumber || 0) ||
					a.title.localeCompare(b.title)
			);
		if (songs.length) await openSendPopup({ songs, album: current });
	}

	async function handleSendPlaylistToDevice() {
		showMenu = false;
		showPlaylistSubmenu = false;
		if (hideSubmenuTimeout) {
			clearTimeout(hideSubmenuTimeout);
			hideSubmenuTimeout = null;
		}
		if (!playlist) return;
		// The playlist's tracks in its own order, so the other device's playlist matches.
		const current = (await OPFS.get().playlist(playlist.id)) ?? playlist;
		const byId = new Map(tracks().map((song) => [song.id, song]));
		const songs = [...new Set(current.tracks ?? [])].flatMap((id) => byId.get(id) ?? []);
		if (songs.length) await openSendPopup({ songs, playlist: current });
	}

	function handlePlaylistHover() {
		if (hideSubmenuTimeout) {
			clearTimeout(hideSubmenuTimeout);
			hideSubmenuTimeout = null;
		}
		showPlaylistSubmenu = true;
	}

	function handlePlaylistLeave() {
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
						<path fill="currentColor" d="M2 21q-.425 0-.712-.288T1 20t.288-.712T2 19h20q.425 0 .713.288T23 20t-.288.713T22 21zm2-3q-.825 0-1.412-.587T2 16V5q0-.825.588-1.412T4 3h16q.825 0 1.413.588T22 5v11q0 .825-.587 1.413T20 18zm0-2h16V5H4zm0 0V5z" />
					</svg>
					<span class="text-sm font-medium">Send to Device</span>
				</button>
				{@render deleteItem()}
			{/if}

			{#if type === 'track' || type === 'album'}
				<div class="relative">
					<button
						onmouseenter={handlePlaylistHover}
						onmouseleave={handlePlaylistLeave}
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
							onmouseenter={handlePlaylistHover}
							onmouseleave={handlePlaylistLeave}
							class="bg-surface-container border-outline absolute top-0 left-full z-50 ml-1 min-w-40 rounded-xl border py-2 shadow-lg"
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
						<path fill="currentColor" d="M2 21q-.425 0-.712-.288T1 20t.288-.712T2 19h20q.425 0 .713.288T23 20t-.288.713T22 21zm2-3q-.825 0-1.412-.587T2 16V5q0-.825.588-1.412T4 3h16q.825 0 1.413.588T22 5v11q0 .825-.587 1.413T20 18zm0-2h16V5H4zm0 0V5z" />
					</svg>
					<span class="text-sm font-medium">Send to Device</span>
				</button>
				{@render deleteItem()}
			{/if}
			{#if type === 'track'}
				<button
					onclick={handleSendTrackToDevice}
					class="text-on-surface hover:bg-surface-container-high flex w-full items-center px-4 py-3 text-left transition-colors duration-150"
				>
					<svg class="mr-3 flex-shrink-0" xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24">
						<path fill="currentColor" d="M2 21q-.425 0-.712-.288T1 20t.288-.712T2 19h20q.425 0 .713.288T23 20t-.288.713T22 21zm2-3q-.825 0-1.412-.587T2 16V5q0-.825.588-1.412T4 3h16q.825 0 1.413.588T22 5v11q0 .825-.587 1.413T20 18zm0-2h16V5H4zm0 0V5z" />
					</svg>
					<span class="text-sm font-medium">Send to Device</span>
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

{#snippet cover(src: string)}
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<img
		onclick={handleTrackClick}
		{src}
		class="h-44 w-44 cursor-pointer rounded-lg object-cover transition-all duration-300 ease-in-out select-none hover:scale-102 hover:shadow-lg active:scale-98 md:aspect-square md:h-auto md:w-full md:max-w-60 lg:max-w-64"
		alt="{track?.title || playlist?.name || album?.name || artist?.name} - {track?.artist ||
			'' ||
			album?.artist ||
			''}"
		draggable="false"
	/>
{/snippet}

<div
	bind:this={card}
	class="track-card focus-none mt-4 ml-4 flex w-full min-w-0 flex-col md:mt-5 md:ml-0"
	role="button"
	tabindex="0"
	onkeydown={handleCardKeydown}
	oncontextmenu={rightClickContextMenu}
>
	{#if cachedImageUrl}
		{@render cover(cachedImageUrl)}
	{:else if imagePath}
		{#await OPFS.getImageUrl(imagePath)}
			<Lazy height={200} keep={true}>
				{#if type === 'artist' && USE_ARTIST_SVG}
					<!-- svelte-ignore a11y_no_static_element_interactions -->
					<!-- svelte-ignore a11y_click_events_have_key_events -->
					<svg
						onclick={handleTrackClick}
						xmlns="http://www.w3.org/2000/svg"
						viewBox="0 0 24 24"
						class="text-primary bg-primary-container h-44 w-44 cursor-pointer rounded-lg object-cover transition-all duration-300 ease-in-out select-none hover:scale-102 hover:shadow-lg active:scale-98 md:aspect-square md:h-auto md:w-full md:max-w-60 lg:max-w-64"
						><path
							fill="currentColor"
							d="M17.5 20q-1.05 0-1.775-.725T15 17.5t.725-1.775T17.5 15q.2 0 .45.038t.55.162V11q0-.425.288-.712T19.5 10H21q.425 0 .713.288T22 11t-.288.713T21 12h-1v5.5q0 1.05-.725 1.775T17.5 20M11 12q-1.65 0-2.825-1.175T7 8t1.175-2.825T11 4t2.825 1.175T15 8t-1.175 2.825T11 12m-7 8q-.425 0-.712-.288T3 19v-1.8q0-.875.438-1.575T4.6 14.55q1.55-.775 3.15-1.162T11 13q.7 0 1.388.075t1.387.225q.425.1.537.525t-.237.775q-.525.625-.788 1.363t-.262 1.537q0 .325.038.638t.137.637q.125.45-.112.838t-.663.387z"
						/></svg
					>
					<!-- svelte-ignore a11y_click_events_have_key_events -->
				{:else}
					<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
					<!-- svelte-ignore a11y_click_events_have_key_events -->
					<img
						onclick={handleTrackClick}
						src={DEFAULT_PLACEHOLDER}
						class="h-44 w-44 cursor-pointer rounded-lg object-cover transition-all duration-300 ease-in-out select-none hover:scale-102 hover:shadow-lg active:scale-98 md:aspect-square md:h-auto md:w-full md:max-w-60 lg:max-w-64"
						alt="{track?.title || playlist?.name || album?.name || artist?.name} - {track?.artist ||
							'' ||
							album?.artist ||
							''}"
						draggable="false"
					/>
				{/if}
			</Lazy>
		{:then imageUrl}
			<Lazy height={200} keep={true}>
				{@render cover(imageUrl)}
			</Lazy>
		{:catch}
			<Lazy height={200} keep={true}>
				{#if type === 'artist' && USE_ARTIST_SVG}
					<!-- svelte-ignore a11y_no_static_element_interactions -->
					<!-- svelte-ignore a11y_click_events_have_key_events -->
					<svg
						onclick={handleTrackClick}
						xmlns="http://www.w3.org/2000/svg"
						viewBox="0 0 24 24"
						class="text-primary bg-primary-container h-44 w-44 cursor-pointer rounded-lg object-cover transition-all duration-300 ease-in-out select-none hover:scale-102 hover:shadow-lg active:scale-98 md:aspect-square md:h-auto md:w-full md:max-w-60 lg:max-w-64"
						><path
							fill="currentColor"
							d="M17.5 20q-1.05 0-1.775-.725T15 17.5t.725-1.775T17.5 15q.2 0 .45.038t.55.162V11q0-.425.288-.712T19.5 10H21q.425 0 .713.288T22 11t-.288.713T21 12h-1v5.5q0 1.05-.725 1.775T17.5 20M11 12q-1.65 0-2.825-1.175T7 8t1.175-2.825T11 4t2.825 1.175T15 8t-1.175 2.825T11 12m-7 8q-.425 0-.712-.288T3 19v-1.8q0-.875.438-1.575T4.6 14.55q1.55-.775 3.15-1.162T11 13q.7 0 1.388.075t1.387.225q.425.1.537.525t-.237.775q-.525.625-.788 1.363t-.262 1.537q0 .325.038.638t.137.637q.125.45-.112.838t-.663.387z"
						/></svg
					>
				{:else}
					<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
					<!-- svelte-ignore a11y_click_events_have_key_events -->
					<img
						onclick={handleTrackClick}
						src={DEFAULT_PLACEHOLDER}
						class="h-44 w-44 cursor-pointer rounded-lg object-cover transition-all duration-300 ease-in-out select-none hover:scale-102 hover:shadow-lg active:scale-98 md:aspect-square md:h-auto md:w-full md:max-w-60 lg:max-w-64"
						alt="{track?.title || playlist?.name || album?.name || artist?.name} - {track?.artist ||
							'' ||
							album?.artist ||
							''}"
						draggable="false"
					/>
				{/if}
			</Lazy>
		{/await}
	{:else if type === 'artist' && USE_ARTIST_SVG}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<!-- svelte-ignore a11y_click_events_have_key_events -->
		<svg
			onclick={handleTrackClick}
			xmlns="http://www.w3.org/2000/svg"
			viewBox="0 0 24 24"
			class="text-primary bg-primary-container h-44 w-44 cursor-pointer rounded-lg object-cover transition-all duration-300 ease-in-out select-none hover:scale-102 hover:shadow-lg active:scale-98 md:aspect-square md:h-auto md:w-full md:max-w-60 lg:max-w-64"
			><path
				fill="currentColor"
				d="M17.5 20q-1.05 0-1.775-.725T15 17.5t.725-1.775T17.5 15q.2 0 .45.038t.55.162V11q0-.425.288-.712T19.5 10H21q.425 0 .713.288T22 11t-.288.713T21 12h-1v5.5q0 1.05-.725 1.775T17.5 20M11 12q-1.65 0-2.825-1.175T7 8t1.175-2.825T11 4t2.825 1.175T15 8t-1.175 2.825T11 12m-7 8q-.425 0-.712-.288T3 19v-1.8q0-.875.438-1.575T4.6 14.55q1.55-.775 3.15-1.162T11 13q.7 0 1.388.075t1.387.225q.425.1.537.525t-.237.775q-.525.625-.788 1.363t-.262 1.537q0 .325.038.638t.137.637q.125.45-.112.838t-.663.387z"
			/></svg
		>
	{:else}
		<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
		<!-- svelte-ignore a11y_click_events_have_key_events -->
		<img
			onclick={handleTrackClick}
			src={DEFAULT_PLACEHOLDER}
			class="h-44 w-44 cursor-pointer rounded-lg object-cover transition-all duration-300 ease-in-out select-none hover:scale-102 hover:shadow-lg active:scale-98 md:aspect-square md:h-auto md:w-full md:max-w-60 lg:max-w-64"
			alt="{track?.title || playlist?.name || album?.name || artist?.name} - {track?.artist ||
				'' ||
				album?.artist ||
				''}"
			draggable="false"
		/>
	{/if}
	<div class="flex w-44 flex-col select-none md:w-full md:max-w-60 lg:max-w-64">
		<p
			class="song-titles mt-2"
			title={track?.title || playlist?.name || album?.name || artist?.name || ''}
		>
			{track?.title || playlist?.name || album?.name || artist?.name}
		</p>
		<p class="song-artists" title={track?.artist || '' || album?.artist || ''}>
			{track?.artist || '' || album?.artist || ''}
		</p>
	</div>
</div>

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

	.track-card:focus-visible :is(img, svg) {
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
