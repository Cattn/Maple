<script lang="ts">
	import { onMount } from 'svelte';
	import type { HomeCard } from '#lib/home.ts';
	import { NAV_ROUTES } from '#lib/navigation.ts';
	import { press } from '#lib/playerUi.ts';
	import type { Song } from '#lib/types/index.ts';
	import CardRow from './CardRow.svelte';
	import SongRows from './SongRows.svelte';

	let {
		cards,
		songs,
		playedAt,
		now
	}: { cards: HomeCard[]; songs: Song[]; playedAt: Record<string, string>; now: number } = $props();

	const VIEW_KEY = 'maple.home.recent';
	const iconOf = (path: string) => NAV_ROUTES.find((route) => route.path === path)!.d;
	const VIEWS = [
		{ id: 'cards', label: 'Albums and playlists', icon: iconOf('/albums') },
		{ id: 'songs', label: 'Songs', icon: iconOf('/tracks') }
	];

	let wanted = $state('cards');
	const both = $derived(cards.length > 0 && songs.length > 0);
	const view = $derived(both ? wanted : cards.length ? 'cards' : 'songs');

	onMount(() => {
		try {
			wanted = localStorage.getItem(VIEW_KEY) === 'songs' ? 'songs' : 'cards';
		} catch {
			wanted = 'cards';
		}
	});

	function show(id: string) {
		wanted = id;
		try {
			localStorage.setItem(VIEW_KEY, id);
		} catch {
			return;
		}
	}
</script>

{#snippet actions()}
	{#if both}
		<div class="views" role="group" aria-label="Show">
			{#each VIEWS as { id, label, icon } (id)}
				<button
					type="button"
					use:press
					class={['focus-none', view === id && 'on']}
					aria-label={label}
					aria-pressed={view === id}
					title={label}
					onclick={() => show(id)}
				>
					<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d={icon} /></svg>
				</button>
			{/each}
		</div>
	{/if}
{/snippet}

{#if view === 'cards'}
	<CardRow heading="Recently played" {cards} {actions} />
{:else}
	<SongRows
		heading="Recently played"
		{songs}
		source={{ type: 'recent', label: 'Recently Played' }}
		{playedAt}
		{actions}
		{now}
	/>
{/if}

<style>
	.views {
		display: flex;
		flex: none;
		gap: 0.25rem;
	}

	button {
		display: grid;
		width: 3rem;
		height: 2.25rem;
		place-items: center;
		border: none;
		border-radius: 0.5rem;
		background: rgb(var(--m3-scheme-surface-container-highest));
		color: rgb(var(--m3-scheme-on-surface-variant));
		cursor: pointer;
		outline: none;
		transition:
			border-radius var(--m3-util-easing-fast-spatial),
			background-color var(--m3-util-easing);
		-webkit-tap-highlight-color: transparent;
	}

	button:first-child {
		border-radius: 1.125rem 0.5rem 0.5rem 1.125rem;
	}

	button:last-child {
		border-radius: 0.5rem 1.125rem 1.125rem 0.5rem;
	}

	button:hover {
		color: rgb(var(--m3-scheme-on-surface));
	}

	button.on {
		border-radius: 1.125rem;
		background: rgb(var(--m3-scheme-secondary-container));
		color: rgb(var(--m3-scheme-on-secondary-container));
	}

	button:focus-visible {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: 2px;
	}

	svg {
		width: 1.25rem;
		height: 1.25rem;
	}
</style>
