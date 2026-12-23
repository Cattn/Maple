<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { cubicOut } from 'svelte/easing';
	import { resolve } from '$app/paths';
	import type { Album, Artist, Playlist } from '$lib/types';
	import Track from './Track.svelte';
	import Artwork from './Artwork.svelte';
	import SearchField from './SearchField.svelte';
	import SortControls from './SortControls.svelte';
	import { albums, artists, playlists, refreshLibrary, tracks } from '$lib/global.svelte';
	import { queueState, sortCache, title } from '$lib/store';
	import { isRemote, viewPlaying } from '$lib/nowPlaying';
	import { startPlayback, togglePlay } from '$lib/player';
	import { collectionSongs, type CollectionKind } from '$lib/collections';
	import { visibleFlip } from '$lib/animate';
	import { fillScroller } from '$lib/scroller';
	import { sortItems } from '$lib/sort';
	import { PLAYER_ICONS as ICONS, press } from '$lib/playerUi';

	type Item = Playlist | Album | Artist;

	let { kind }: { kind: CollectionKind } = $props();

	const VIEWS = {
		playlist: {
			heading: 'Playlists',
			items: playlists,
			descending: true,
			sorts: [
				{ id: 'modifiedAt', name: 'Modified' },
				{ id: 'createdAt', name: 'Created' },
				{ id: 'name', name: 'Name' }
			]
		},
		album: {
			heading: 'Albums',
			items: albums,
			descending: false,
			sorts: [
				{ id: 'name', name: 'Name' },
				{ id: 'artist', name: 'Artist' },
				{ id: 'year', name: 'Year' }
			]
		},
		artist: {
			heading: 'Artists',
			items: artists,
			descending: false,
			sorts: [{ id: 'name', name: 'Name' }]
		}
	};
	const view = untrack(() => VIEWS[kind]);
	const plural = view.heading.toLowerCase();
	const cached = sortCache[plural];

	let loaded = $state(false);
	let query = $state('');
	let sortKey = $state<string>(cached?.sortKey ?? view.sorts[0].id);
	let descending = $state(cached?.descending ?? view.descending);
	let searchField = $state<SearchField>();

	const all = $derived<Item[]>(view.items());
	const sorted = $derived(sortItems(all, sortKey as keyof Item, descending));
	const needle = $derived(query.trim().toLowerCase());
	const shown = $derived(
		needle
			? sorted.filter((item) =>
					searchText(item).some((text) => text?.toLowerCase().includes(needle))
				)
			: sorted
	);
	const libraryIds = $derived(new Set(tracks().map((track) => track.id)));
	const sourceId = $derived(
		!$isRemote && $queueState.source.type === kind ? $queueState.source.id : undefined
	);

	$effect(() => {
		sortCache[plural] = { items: all, sortKey, descending, sorted };
	});

	const countTracks = (item: Item) => (item.tracks ?? []).filter((id) => libraryIds.has(id)).length;

	const searchText = (item: Item) =>
		'artist' in item
			? [item.name, item.artist, String(item.year || '')]
			: [item.name, 'description' in item ? item.description : ''];

	const caption = (item: Item, count: number) =>
		'artist' in item
			? item.artist
			: `${count.toLocaleString()} ${count === 1 ? 'track' : 'tracks'}`;

	const cardProps = (item: Item) =>
		kind === 'album'
			? { album: item as Album }
			: kind === 'artist'
				? { artist: item as Artist }
				: { playlist: item as Playlist };

	async function play(event: MouseEvent, item: Item) {
		event.stopPropagation();
		if (sourceId === item.id) {
			togglePlay();
			return;
		}
		const songs = await collectionSongs(kind, item.id);
		if (!songs.length) return;
		await startPlayback(songs, songs[0], {
			type: kind,
			id: item.id,
			label: item.name
		});
	}

	function onWindowKeydown(event: KeyboardEvent) {
		if ((event.metaKey || event.ctrlKey) && event.key === 'k') {
			event.preventDefault();
			searchField?.focus();
		}
	}

	onMount(async () => {
		title.set(view.heading);
		await refreshLibrary();
		loaded = true;
	});
</script>

<svelte:window onkeydown={onWindowKeydown} />

{#snippet icon(d: string)}
	<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" {d} /></svg>
{/snippet}

{#snippet blank(glyph: string, heading: string, body: string)}
	<div class="empty">
		<span class="empty-badge" aria-hidden="true">{@render icon(glyph)}</span>
		<p class="empty-title">{heading}</p>
		<p class="empty-body">{body}</p>
	</div>
{/snippet}

<div class="page" use:fillScroller>
	<section class="panel" aria-label={view.heading}>
		<header class="head">
			<h1 class="heading">{view.heading}</h1>
			{#if all.length}
				<div class="filters">
					<SearchField bind:this={searchField} bind:value={query} label="Search {plural}" />
					<SortControls options={view.sorts} bind:sortKey bind:descending />
				</div>
			{/if}
		</header>

		{#if needle && !shown.length}
			{@render blank(ICONS.search, 'No matches', `No ${plural} match “${query.trim()}”.`)}
		{:else if kind !== 'playlist' && loaded && !all.length}
			{@render blank(
				ICONS.note,
				`No ${plural} yet`,
				`Upload some music and its ${plural} will show up here.`
			)}
		{:else}
			<ul class="md:grid-cols-library grid grid-cols-2">
				{#if kind === 'playlist'}
					<li>
						<a class="card create focus-none" href={resolve('/playlists/create')}>
							<span class="create-tile">{@render icon(ICONS.add)}</span>
							<span class="name">Create Playlist</span>
						</a>
					</li>
				{/if}
				{#each shown as item (item.id)}
					{@const count = countTracks(item)}
					{@const current = sourceId === item.id}
					{@const playing = current && $viewPlaying}
					<li animate:visibleFlip={{ duration: 300, easing: cubicOut }}>
						<Track {...cardProps(item)} type={kind}>
							{#snippet card(openMenu)}
								<div class={['card', current && 'current']}>
									<div class="cover">
										<Artwork path={item.image} label={item.name} alt="" {kind} class="cover-img" />
										{#if count}
											<button
												type="button"
												use:press
												class={['play focus-none', playing && 'playing']}
												aria-label="{playing ? 'Pause' : 'Play'} {item.name}"
												title={playing ? 'Pause' : 'Play'}
												onclick={(e) => play(e, item)}
											>
												{@render icon(playing ? ICONS.pause : ICONS.play)}
											</button>
										{/if}
									</div>
									<div class="info">
										<div class="text">
											<p class="name" title={item.name}>{item.name}</p>
											<p class="meta">
												{caption(item, count)}
											</p>
										</div>
										<button
											type="button"
											use:press
											class="more focus-none"
											aria-label="More options for {item.name}"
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
		container: grid / inline-size;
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
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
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

	@container grid (max-width: 44rem) {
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
