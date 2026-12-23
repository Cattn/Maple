<script lang="ts">
	import { onMount } from 'svelte';
	import { cubicOut } from 'svelte/easing';
	import { resolve } from '$app/paths';
	import type { Playlist } from '$lib/types';
	import Track from '$lib/components/Track.svelte';
	import Artwork from '$lib/components/Artwork.svelte';
	import SearchField from '$lib/components/SearchField.svelte';
	import SortControls from '$lib/components/SortControls.svelte';
	import { playlists, tracks } from '$lib/global.svelte';
	import { queueState, sortCache, title } from '$lib/store';
	import { isRemote, viewPlaying } from '$lib/nowPlaying';
	import { startPlayback, togglePlay } from '$lib/player';
	import { collectionSongs } from '$lib/collections';
	import { visibleFlip } from '$lib/animate';
	import { fillScroller } from '$lib/scroller';
	import { sortItems } from '$lib/sort';
	import { PLAYER_ICONS as ICONS, press } from '$lib/playerUi';

	const SORTS = [
		{ id: 'modifiedAt', name: 'Modified' },
		{ id: 'createdAt', name: 'Created' },
		{ id: 'name', name: 'Name' }
	];
	const SORT_CACHE = 'playlists';

	let query = $state('');
	let sortKey = $state<string>(sortCache[SORT_CACHE]?.sortKey ?? 'modifiedAt');
	let descending = $state(sortCache[SORT_CACHE]?.descending ?? true);
	let searchField = $state<SearchField>();

	const all = $derived(playlists());
	const sorted = $derived(sortItems(all, sortKey as keyof Playlist, descending));
	const needle = $derived(query.trim().toLowerCase());
	const shown = $derived(
		needle
			? sorted.filter((playlist) =>
					[playlist.name, playlist.description].some((text) => text?.toLowerCase().includes(needle))
				)
			: sorted
	);
	const libraryIds = $derived(new Set(tracks().map((track) => track.id)));
	const sourceId = $derived(
		!$isRemote && $queueState.source.type === 'playlist' ? $queueState.source.id : undefined
	);

	$effect(() => {
		sortCache[SORT_CACHE] = { items: all, sortKey, descending, sorted };
	});

	const countTracks = (playlist: Playlist) =>
		(playlist.tracks ?? []).filter((id) => libraryIds.has(id)).length;

	async function play(event: MouseEvent, playlist: Playlist) {
		event.stopPropagation();
		if (sourceId === playlist.id) {
			togglePlay();
			return;
		}
		const songs = await collectionSongs('playlist', playlist.id);
		if (!songs.length) return;
		await startPlayback(songs, songs[0], {
			type: 'playlist',
			id: playlist.id,
			label: playlist.name
		});
	}

	function onWindowKeydown(event: KeyboardEvent) {
		if ((event.metaKey || event.ctrlKey) && event.key === 'k') {
			event.preventDefault();
			searchField?.focus();
		}
	}

	onMount(() => {
		title.set('Playlists');
	});
</script>

<svelte:window onkeydown={onWindowKeydown} />

{#snippet icon(d: string)}
	<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" {d} /></svg>
{/snippet}

<div class="page" use:fillScroller>
	<section class="panel" aria-label="Playlists">
		<header class="head">
			<h1 class="heading">Playlists</h1>
			{#if all.length}
				<div class="filters">
					<SearchField bind:this={searchField} bind:value={query} label="Search playlists" />
					<SortControls options={SORTS} bind:sortKey bind:descending />
				</div>
			{/if}
		</header>

		{#if needle && !shown.length}
			<div class="empty">
				<span class="empty-badge" aria-hidden="true">{@render icon(ICONS.search)}</span>
				<p class="empty-title">No matches</p>
				<p class="empty-body">No playlists match “{query.trim()}”.</p>
			</div>
		{:else}
			<ul class="md:grid-cols-library grid grid-cols-2">
				<li>
					<a class="card create focus-none" href={resolve('/playlists/create')}>
						<span class="create-tile">{@render icon(ICONS.add)}</span>
						<span class="name">Create Playlist</span>
					</a>
				</li>
				{#each shown as playlist (playlist.id)}
					{@const count = countTracks(playlist)}
					{@const current = sourceId === playlist.id}
					{@const playing = current && $viewPlaying}
					<li animate:visibleFlip={{ duration: 300, easing: cubicOut }}>
						<Track {playlist} type="playlist">
							{#snippet card(openMenu)}
								<div class={['card', current && 'current']}>
									<div class="cover">
										<Artwork
											path={playlist.image}
											label={playlist.name}
											alt=""
											kind="playlist"
											class="cover-img"
										/>
										{#if count}
											<button
												type="button"
												use:press
												class={['play focus-none', playing && 'playing']}
												aria-label="{playing ? 'Pause' : 'Play'} {playlist.name}"
												title={playing ? 'Pause' : 'Play'}
												onclick={(e) => play(e, playlist)}
											>
												{@render icon(playing ? ICONS.pause : ICONS.play)}
											</button>
										{/if}
									</div>
									<div class="info">
										<div class="text">
											<p class="name" title={playlist.name}>{playlist.name}</p>
											<p class="meta">
												{count.toLocaleString()}
												{count === 1 ? 'track' : 'tracks'}
											</p>
										</div>
										<button
											type="button"
											use:press
											class="more focus-none"
											aria-label="More options for {playlist.name}"
											title="More options"
											onclick={openMenu}
										>
											{@render icon(ICONS.more)}
										</button>
									</div>
								</div>
							{/snippet}
						</Track>
					</li>
				{/each}
			</ul>
		{/if}
	</section>
</div>

<style>
	.page {
		container: playlists / inline-size;
		height: calc(100dvh - 7rem);
		padding: 0.5rem 0.5rem 0;
		color: rgb(var(--m3-scheme-on-surface));
	}

	:global(.inset-scrollbar) .page {
		padding: 0;
	}

	.panel {
		display: flex;
		height: 100%;
		min-width: 0;
		flex-direction: column;
		overflow: hidden;
		border-radius: 1.75rem;
		background: rgb(var(--m3-scheme-surface-container));
	}

	button {
		position: relative;
		display: grid;
		flex: none;
		place-items: center;
		border: none;
		background: none;
		color: inherit;
		font: inherit;
		cursor: pointer;
		isolation: isolate;
		outline: none;
		-webkit-tap-highlight-color: transparent;
	}

	button::before {
		content: '';
		position: absolute;
		inset: 0;
		z-index: -1;
		border-radius: inherit;
		background: currentColor;
		opacity: 0;
		transition: opacity var(--m3-util-easing);
	}

	button:global([data-pressed])::before {
		opacity: 0.12;
	}

	button:focus-visible {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: 2px;
	}

	svg {
		flex: none;
		width: 1.25rem;
		height: 1.25rem;
	}

	.head {
		display: flex;
		flex: none;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem;
		padding: 0.875rem 1rem 0.625rem 1.25rem;
	}

	.heading {
		flex: 1;
		margin: 0;
		font-size: 1.375rem;
		line-height: 1.75rem;
		font-weight: 700;
	}

	.filters {
		display: flex;
		min-width: 0;
		align-items: center;
		gap: 0.5rem;
	}

	.grid {
		display: grid;
		min-height: 0;
		flex: 1;
		align-content: start;
		gap: 0.25rem;
		margin: 0 0.25rem 0.5rem;
		padding: 0.5rem 0.5rem 1.5rem;
		overflow-y: auto;
		overscroll-behavior: contain;
		list-style: none;
		mask-image: linear-gradient(
			to bottom,
			transparent,
			black 0.5rem,
			black calc(100% - 1.5rem),
			transparent
		);
	}

	li {
		min-width: 0;
	}

	.card {
		display: flex;
		flex-direction: column;
		gap: 0.625rem;
		padding: 0.625rem;
		border-radius: 1.5rem;
		transition: background-color var(--m3-util-easing);
	}

	.card:active {
		background: rgb(var(--m3-scheme-surface-container-high));
	}

	.card.current {
		background: rgb(var(--m3-scheme-secondary-container) / 0.6);
	}

	.cover {
		position: relative;
		aspect-ratio: 1;
	}

	.cover :global(.cover-img) {
		width: 100%;
		height: 100%;
		border-radius: 1rem;
	}

	.play {
		position: absolute;
		right: 0.5rem;
		bottom: 0.5rem;
		width: 3rem;
		height: 3rem;
		border-radius: 1.5rem;
		background: rgb(var(--m3-scheme-primary));
		color: rgb(var(--m3-scheme-on-primary));
		box-shadow: 0 0.375rem 1rem -0.375rem rgb(0 0 0 / 0.5);
		opacity: 0;
		translate: 0 0.375rem;
		transition:
			opacity var(--m3-util-easing),
			translate var(--m3-util-easing-fast-spatial),
			border-radius var(--m3-util-easing-fast-spatial);
	}

	.play svg {
		width: 1.5rem;
		height: 1.5rem;
	}

	.play.playing {
		border-radius: 1rem;
	}

	.play:global([data-pressed]) {
		border-radius: 0.75rem;
	}

	.current .play,
	.play:focus-visible {
		opacity: 1;
		translate: none;
	}

	.create {
		height: 100%;
		color: inherit;
		text-decoration: none;
		outline: none;
	}

	.create:focus-visible {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: -3px;
	}

	.create .name {
		padding-left: 0.25rem;
	}

	.create-tile {
		display: grid;
		aspect-ratio: 1;
		place-items: center;
		border-radius: 1rem;
		background: rgb(var(--m3-scheme-primary-container));
		color: rgb(var(--m3-scheme-primary));
		animation: flash 2.5s ease-in-out infinite;
	}

	.create-tile svg {
		width: 4rem;
		height: 4rem;
	}

	@keyframes flash {
		0%,
		100% {
			opacity: 1;
		}
		50% {
			opacity: 0.55;
		}
	}

	.info {
		display: flex;
		align-items: center;
		gap: 0.25rem;
		padding-left: 0.25rem;
	}

	.text {
		min-width: 0;
		flex: 1;
	}

	.name {
		overflow: hidden;
		color: rgb(var(--m3-scheme-secondary));
		font-size: 1rem;
		line-height: 1.375rem;
		font-weight: 750;
		font-variation-settings: 'wdth' 110;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.current .name {
		color: rgb(var(--m3-scheme-primary));
	}

	.meta {
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
		line-height: 1.125rem;
		font-variant-numeric: tabular-nums;
	}

	.more {
		width: 2.25rem;
		height: 2.25rem;
		border-radius: 1.125rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
	}

	@media (hover: hover) {
		button:hover::before {
			opacity: 0.08;
		}

		.card:hover {
			background: rgb(var(--m3-scheme-surface-container-high));
		}

		.card.current:hover {
			background: rgb(var(--m3-scheme-secondary-container));
		}

		.card:hover .play {
			opacity: 1;
			translate: none;
		}

		.more {
			opacity: 0;
			transition: opacity var(--m3-util-easing);
		}

		.card:hover .more,
		.more:focus-visible {
			opacity: 1;
		}
	}

	@media (hover: none) {
		.card:not(.current) .play {
			display: none;
		}
	}

	.empty {
		display: flex;
		flex: 1;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 0.25rem;
		padding: 3rem 2rem;
		text-align: center;
	}

	.empty-badge {
		display: grid;
		width: 3.5rem;
		height: 3.5rem;
		margin-bottom: 0.75rem;
		place-items: center;
		border-radius: 1.75rem;
		background: rgb(var(--m3-scheme-surface-container-high));
		color: rgb(var(--m3-scheme-on-surface-variant));
	}

	.empty-badge svg {
		width: 1.5rem;
		height: 1.5rem;
	}

	.empty-title {
		font-size: 1rem;
		line-height: 1.5rem;
		font-weight: 600;
	}

	.empty-body {
		max-width: 18rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
		line-height: 1.25rem;
	}

	@container playlists (max-width: 44rem) {
		.filters {
			order: 3;
			flex-basis: 100%;
		}

		.filters :global(.search) {
			width: auto;
			flex: 1;
		}
	}

	@media (width < 48rem) {
		.page {
			height: auto !important;
			padding: 0.5rem 0;
		}

		.panel {
			height: auto;
			overflow: visible;
			border-radius: 0;
			background: none;
		}

		.head {
			position: sticky;
			top: -2.75rem;
			z-index: 4;
			padding-inline: 0.75rem;
			background: rgb(var(--m3-scheme-background));
		}

		.grid {
			margin: 0;
			padding: 0 0.25rem 0.5rem;
			gap: 0;
			overflow: visible;
			mask-image: none;
		}

		.card {
			padding: 0.5rem;
		}

		.name {
			font-size: 0.9375rem;
			line-height: 1.25rem;
		}

		.more {
			margin-right: -0.375rem;
		}
	}
</style>
