<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { resolve } from '$app/paths';
	import { artistText } from '#lib/artists.ts';
	import type { Album, Artist, Playlist, Song } from '#lib/types/index.ts';
	import CollectionCard from './CollectionCard.svelte';
	import SearchField from './SearchField.svelte';
	import SortControls from './SortControls.svelte';
	import { albums, artists, playlists, refreshLibrary, tracks } from '#lib/global.svelte.ts';
	import { get } from 'svelte/store';
	import { findMix, savedMixes, type Mix } from '#lib/mixes.ts';
	import { sortCache, stats, statsLoaded, title } from '#lib/store.ts';
	import type { CollectionKind } from '#lib/collections.ts';
	import { fillScroller } from '#lib/scroller.ts';
	import { sortItems } from '#lib/sort.ts';
	import { VirtualList } from '#lib/virtualList.svelte.ts';
	import { PLAYER_ICONS as ICONS } from '#lib/playerUi.ts';

	type Item = Playlist | Album | Artist | Song;

	let { kind }: { kind: CollectionKind | 'track' } = $props();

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
		},
		track: {
			heading: 'Library',
			items: tracks,
			descending: false,
			sorts: [
				{ id: 'title', name: 'Title' },
				{ id: 'artist', name: 'Artist' },
				{ id: 'album', name: 'Album' },
				{ id: 'year', name: 'Year' },
				{ id: 'duration', name: 'Duration' }
			]
		}
	};
	const view = untrack(() => VIEWS[kind]);
	const plural = untrack(() => `${kind}s`);
	const cached = sortCache[plural];

	let loaded = $state(false);
	let query = $state('');
	let sortKey = $state<string>(cached?.sortKey ?? view.sorts[0].id);
	let descending = $state(cached?.descending ?? view.descending);
	let searchField = $state<SearchField>();
	let list = $state<HTMLUListElement>();

	const mixes = $derived.by(() => {
		if (kind !== 'playlist' || !$statsLoaded) return [];
		const songs = tracks();
		return $savedMixes.flatMap(({ id, at }): { mix: Mix; item: Playlist }[] => {
			const mix = untrack(() => findMix(id, songs, get(stats)));
			if (!mix) return [];
			const item = {
				id: `mix:${id}`,
				name: mix.title,
				description: '',
				tracks: mix.songs.map((song) => song.id),
				image: mix.cover?.image,
				createdAt: at,
				modifiedAt: at
			};
			return [{ mix, item }];
		});
	});
	const all = $derived<Item[]>([...view.items(), ...mixes.map(({ item }) => item)]);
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

	$effect(() => {
		sortCache[plural] = { items: all, sortKey, descending, sorted };
	});

	const rendered = new VirtualList<Item>({
		items: () => shown,
		key: (item) => item.id,
		list: () => list,
		estimate: 17,
		lead: untrack(() => (kind === 'playlist' ? 1 : 0))
	});

	const countTracks = (item: Item) =>
		'title' in item ? 1 : (item.tracks ?? []).filter((id) => libraryIds.has(id)).length;

	const searchText = (item: Item) =>
		'title' in item
			? [item.title, artistText(item), item.album, String(item.year || '')]
			: 'artist' in item
				? [item.name, artistText(item), String(item.year || '')]
				: [item.name, 'description' in item ? item.description : ''];

	const caption = (item: Item, count: number) =>
		'artist' in item
			? artistText(item)
			: `${count.toLocaleString()} ${count === 1 ? 'track' : 'tracks'}`;

	function onWindowKeydown(event: KeyboardEvent) {
		if (
			(event.metaKey || event.ctrlKey) &&
			!event.altKey &&
			!event.shiftKey &&
			event.key.toLowerCase() === 'f' &&
			searchField
		) {
			event.preventDefault();
			searchField.focus();
		}
	}

	onMount(async () => {
		title.set(view.heading);
		if (!all.length) await refreshLibrary();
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
				kind === 'track'
					? 'Upload some music and it will show up here.'
					: `Upload some music and its ${plural} will show up here.`
			)}
		{:else}
			<ul
				class="md:grid-cols-library grid grid-cols-2"
				bind:this={list}
				data-total-count={rendered.count}
			>
				{#if rendered.lead}
					<li style:margin={rendered.lead.margin}>
						<a class="card create focus-none" href={resolve('/playlists/create')}>
							<span class="create-tile">{@render icon(ICONS.add)}</span>
							<span class="name">Create Playlist</span>
						</a>
					</li>
				{/if}
				{#each rendered.entries as { item, index, margin } (item.id)}
					{@const count = countTracks(item)}
					{@const mix = mixes.find((entry) => entry.item.id === item.id)?.mix}
					<li
						aria-posinset={index + 1}
						aria-setsize={rendered.count}
						style:margin
					>
						<CollectionCard
							{kind}
							{item}
							playable={count > 0}
							caption={mix ? `Mix · ${caption(item, count)}` : caption(item, count)}
							{mix}
							queue={kind === 'track' ? (shown as Song[]) : undefined}
						/>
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
		contain: content;
	}

	li :global(:is(.name, .meta)) {
		min-height: 1lh;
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

	@media (hover: hover) {
		.card:hover {
			background: rgb(var(--m3-scheme-surface-container-high));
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
	}
</style>
