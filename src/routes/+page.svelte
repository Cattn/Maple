<script lang="ts">
	import '#lib/components/onboarding/onboarding.css';
	import '#lib/components/home/home.css';
	import { onMount, untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { getSidePanel } from '#lib/sidePanel.ts';
	import { fillScroller, markPosition } from '#lib/scroller.ts';
	import { resolve } from '$app/paths';
	import AddMore from '#lib/components/home/AddMore.svelte';
	import Banner from '#lib/components/home/Banner.svelte';
	import CardRow from '#lib/components/home/CardRow.svelte';
	import Decades from '#lib/components/home/Decades.svelte';
	import Hero from '#lib/components/home/Hero.svelte';
	import MixTile from '#lib/components/home/MixTile.svelte';
	import PeoplePanel from '#lib/components/home/PeoplePanel.svelte';
	import Recent from '#lib/components/home/Recent.svelte';
	import SongRows from '#lib/components/home/SongRows.svelte';
	import Week from '#lib/components/home/Week.svelte';
	import WrappedBanner from '#lib/components/home/WrappedBanner.svelte';
	import SearchField from '#lib/components/SearchField.svelte';
	import { albums, artists, isLibraryLoaded, playlists, tracks } from '#lib/global.svelte.ts';
	import { friendActivity, searchLibrary, shuffleSongs, type Library } from '#lib/home.ts';
	import { buildHome } from '#lib/homeSections.ts';
	import { importProgress } from '#lib/library.ts';
	import { ICONS as GLYPHS } from '#lib/components/onboarding/types.ts';
	import { PLAYER_ICONS as ICONS, press } from '#lib/playerUi.ts';
	import { connectDevices } from '#lib/connect.ts';
	import { refreshFriends, refreshRequests } from '#lib/refreshFriends.ts';
	import {
		friends,
		isLoggedIn,
		pendingRequests,
		sessionReady,
		stats,
		statsLoaded,
		title
	} from '#lib/store.ts';
	import { WRAPPED_MIN_MINUTES } from '#lib/wrapped.ts';

	const PEOPLE_KEY = 'maple.home.people';

	let query = $state('');
	let searchField = $state<SearchField>();
	let now = $state(Date.now());
	let width = $state(0);
	let expected = $state<string | null>(null);
	let peopleSettled = $state(false);
	let mounted = $state(false);
	let main = $state<HTMLElement>();
	let holdPosition: (() => void) | null = null;

	const sidePanel = getSidePanel();
	let devicesOffered = false;
	const roomy = new MediaQuery('min-width: 1160px');

	const library = $derived<Library>({
		tracks: tracks(),
		albums: albums(),
		artists: artists(),
		playlists: playlists()
	});
	const ready = $derived((isLibraryLoaded() || library.tracks.length > 0) && $statsLoaded);
	const hasLibrary = $derived(library.tracks.length > 0);
	const picks = $derived.by(() => {
		if (!ready) return null;
		const current = library;
		return untrack(() => buildHome(current));
	});
	const empty = $derived(!!picks && !hasLibrary && $isLoggedIn);
	const devicesDocked = $derived(empty && sidePanel.docked);
	const column = $derived(mounted && roomy.current && (!picks || hasLibrary));
	const hidden = $derived(sidePanel.open);
	const wide = $derived(column || (width >= 960 && !(empty && hidden)));
	const hasPeople = $derived(
		(!devicesDocked && $connectDevices.length > 0) ||
			friendActivity($friends).length > 0 ||
			$pendingRequests.incoming.length > 0
	);
	const expectPeople = $derived(wide ? expected !== 'false' : expected === 'true');
	const signedOut = $derived($sessionReady && !$isLoggedIn);
	const peopleView = $derived(
		$sessionReady && (signedOut ? wide : hasPeople)
			? 'panel'
			: expectPeople && !($sessionReady && peopleSettled)
				? 'waiting'
				: 'none'
	);
	const listenedEnough = $derived($stats.secondsListened >= WRAPPED_MIN_MINUTES * 60);
	const hasWrapped = $derived(
		listenedEnough && library.tracks.some(({ id }) => $stats.perSongPlayCount[id])
	);
	const searching = $derived(hasLibrary && !!query.trim());
	const results = $derived(searching ? searchLibrary(library, query) : null);

	$effect(() => {
		if (!$isLoggedIn) {
			peopleSettled = false;
			return;
		}
		if (untrack(() => hasPeople)) {
			peopleSettled = true;
			return;
		}
		void Promise.allSettled([refreshFriends(), refreshRequests()]).then(
			() => (peopleSettled = true)
		);
	});

	$effect(() => {
		if (!signedOut && !hasPeople && !($sessionReady && peopleSettled)) return;
		try {
			localStorage.setItem(PEOPLE_KEY, signedOut ? 'out' : String(hasPeople));
		} catch {
			return;
		}
	});

	$effect(() => {
		if (!devicesDocked || devicesOffered || !$connectDevices.length) return;
		devicesOffered = true;
		untrack(sidePanel.offerDevices);
	});

	$effect(() => {
		if (empty) return sidePanel.releaseDevices;
	});

	function rememberPosition() {
		if (!column || !main) return;
		holdPosition = markPosition(main);
		setTimeout(() => (holdPosition = null));
	}

	$effect(() => {
		void hidden;
		holdPosition?.();
	});

	function onWindowKeydown(event: KeyboardEvent) {
		if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || !searchField) return;
		if (event.key.toLowerCase() !== 'f' && event.key.toLowerCase() !== 'k') return;
		event.preventDefault();
		searchField.focus();
	}

	onMount(() => {
		title.set('Home');
		mounted = true;
		try {
			expected = localStorage.getItem(PEOPLE_KEY);
		} catch {
			expected = null;
		}
		const timer = setInterval(() => (now = Date.now()), 60_000);
		return () => clearInterval(timer);
	});
</script>

<svelte:window onkeydown={onWindowKeydown} onclickcapture={rememberPosition} />

{#snippet people()}
	{#if peopleView === 'panel'}
		<PeoplePanel
			{library}
			{now}
			showDevices={!devicesDocked}
			onDevice={empty ? sidePanel.showDevices : undefined}
		/>
	{:else if peopleView === 'waiting'}
		<div class="ghost" aria-hidden="true"></div>
	{/if}
{/snippet}

<div
	class={['home', picks && !hasLibrary && 'bare', column && 'side', column && !hidden && 'columns']}
	bind:clientWidth={width}
>
	<div class={column ? 'main' : 'contents'} bind:this={main}>
		<header class="top">
			<h1 class="hm-title">Home</h1>
			{#if hasLibrary}
				<div class="tools">
					<SearchField
						bind:this={searchField}
						bind:value={query}
						placeholder="Search your library"
						class="home-search"
					/>
					<button
						type="button"
						use:press
						class="shuffle focus-none"
						aria-label="Shuffle your library"
						title="Shuffle your library"
						onclick={() => void shuffleSongs(library.tracks)}
					>
						<svg viewBox="0 0 24 24" aria-hidden="true"
							><path fill="currentColor" d={ICONS.shuffle} /></svg
						>
					</button>
				</div>
			{/if}
		</header>

		{#if !picks}
			{#if !column}
				<div class={['lead', expectPeople && 'split', !mounted && 'early']} aria-hidden="true">
					<div class="ghost tall"></div>
					{#if expectPeople}<div class="ghost tall"></div>{/if}
				</div>
			{/if}
			<div class="ghost" aria-hidden="true"></div>
		{:else if results}
			{#if results.songs.length}
				<SongRows
					heading="Songs"
					songs={results.songs}
					source={{ type: 'custom', label: `“${query.trim()}”` }}
					bars
					{now}
				/>
			{/if}
			{#if results.cards.length}
				<CardRow heading="Albums, artists and playlists" cards={results.cards} wrap />
			{/if}
			{#if !results.songs.length && !results.cards.length}
				<section class="hm-panel nothing">
					<p class="nothing-title">No matches</p>
					<p>Nothing in your library matches “{query.trim()}”.</p>
				</section>
			{/if}
		{:else}
			{#if !column}
				<div class={['lead', wide && peopleView !== 'none' && 'split']}>
					<Hero
						{library}
						queue={width >= 840 && !(wide && peopleView !== 'none')}
						onDevice={empty ? sidePanel.showDevices : undefined}
					/>
					{#if wide}{@render people()}{/if}
				</div>
			{/if}

			{#if picks.sparse && !$importProgress?.running}<AddMore />{/if}

			{#if picks.all.length}
				<SongRows
					heading="Songs"
					songs={picks.all}
					source={{ type: 'tracks', label: 'Library' }}
					{now}
				/>
			{/if}

			{#if picks.mixes.length}
				<section class="hm-panel" aria-labelledby="mixes-heading">
					<div class="hm-head">
						<h2 class="hm-title" id="mixes-heading">Mixes</h2>
					</div>
					<div class="mixes">
						{#each picks.mixes as mix (mix.id)}<MixTile {mix} />{/each}
					</div>
				</section>
			{/if}

			{#if picks.cards.length || picks.songs.length}
				<Recent cards={picks.cards} songs={picks.songs} playedAt={$stats.songLastPlayedAt} {now} />
			{/if}

			{#if !wide}{@render people()}{/if}

			{#if picks.decades.length || picks.week || picks.artist}
				<div class={['pair', picks.decades.length && (picks.week || picks.artist) && 'split']}>
					{#if picks.decades.length}
						<Decades decades={picks.decades} />
					{/if}
					{#if picks.week}
						<Week days={picks.week} />
					{:else if picks.artist}
						{@const { artist, songs } = picks.artist}
						<SongRows
							heading={artist.name}
							songs={songs.slice(0, 6)}
							queue={songs}
							albums
							source={{ type: 'artist', id: artist.id, label: artist.name }}
							{now}
						>
							{#snippet actions()}
								<a
									class="hm-more focus-none"
									href={resolve('/artists/artist/[slug]', { slug: artist.id })}>Open artist</a
								>
							{/snippet}
						</SongRows>
					{/if}
				</div>
			{/if}

			{#if picks.started.length}
				<CardRow heading="Albums you’ve started" cards={picks.started} />
			{/if}

			{#if picks.favourites.length}
				<CardRow heading="Top artists" cards={picks.favourites} />
			{/if}

			{#if picks.albumsLeft.length}
				<CardRow
					heading={picks.returning ? 'New in your library' : 'From your library'}
					cards={picks.albumsLeft}
				/>
			{/if}

			{#if signedOut && !wide}
				<Banner path="/login" icon={GLYPHS.people} title="Sign in" line="Friends and devices" />
			{/if}

			{#if hasWrapped}<WrappedBanner />{/if}
		{/if}
	</div>
	{#if column}
		<aside use:fillScroller aria-label="Playing" {hidden}>
			{#if picks}
				<Hero {library} column />
				{@render people()}
			{:else}
				<div class="ghost fill" aria-hidden="true"></div>
			{/if}
		</aside>
	{/if}
</div>

<style>
	.home {
		container: home / inline-size;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		padding: 0.5rem;
		color: rgb(var(--m3-scheme-on-surface));
	}

	:global(.inset-scrollbar) .home {
		padding: 0 0.25rem 0 0;
	}

	.home.side {
		padding-block: 0;
	}

	:global(.inset-scrollbar) .main {
		padding-top: 0;
	}

	.home.columns {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 26rem;
		align-items: start;
	}

	.main {
		container: home / inline-size;
		display: flex;
		min-width: 0;
		flex-direction: column;
		gap: 0.5rem;
		padding-block: 0.5rem;
	}

	aside {
		position: sticky;
		top: 0;
		display: flex;
		min-width: 0;
		flex-direction: column;
		gap: 0.5rem;
		padding-top: 0.5rem;
		overflow: hidden auto;
		scrollbar-width: none;
	}

	aside[hidden] {
		display: none;
	}

	aside > :global(.hm-panel:not(.queue)),
	aside > :global(.join) {
		flex: none;
	}

	.ghost.fill {
		flex: 1;
	}

	.top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		padding: 0.375rem 0.5rem 0.375rem 1.25rem;
	}

	.tools {
		display: flex;
		min-width: 0;
		align-items: center;
		gap: 0.5rem;
	}

	.tools :global(.home-search) {
		min-width: 0;
		width: 20rem;
	}

	.shuffle {
		position: relative;
		display: grid;
		flex: none;
		width: 2.5rem;
		height: 2.5rem;
		place-items: center;
		border: none;
		border-radius: 1.25rem;
		background: rgb(var(--m3-scheme-secondary-container));
		color: rgb(var(--m3-scheme-on-secondary-container));
		cursor: pointer;
		outline: none;
		transition: border-radius var(--m3-util-easing-fast-spatial);
		-webkit-tap-highlight-color: transparent;
	}

	.shuffle::before {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: inherit;
		background: currentColor;
		opacity: 0;
		transition: opacity var(--m3-util-easing);
	}

	.shuffle:hover::before {
		opacity: 0.08;
	}

	.shuffle:global([data-pressed]) {
		border-radius: 0.75rem;
	}

	.shuffle:focus-visible {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: 2px;
	}

	.shuffle svg {
		width: 1.25rem;
		height: 1.25rem;
	}

	.lead,
	.pair,
	.mixes {
		display: grid;
		min-width: 0;
		gap: 0.5rem;
	}

	.lead,
	.pair {
		grid-template-columns: minmax(0, 1fr);
	}

	@media (min-width: 1160px) {
		.early {
			display: none;
		}
	}

	.bare {
		min-height: calc(100dvh - 7rem);
	}

	:global(.inset-scrollbar) .bare {
		min-height: calc(100dvh - 8rem);
	}

	.lead:has(> :global(.after)) {
		grid-template-columns: minmax(33rem, 37rem) minmax(0, 1fr);
	}

	.bare .lead {
		flex: 1;
	}

	.mixes {
		grid-template-columns: repeat(2, minmax(0, 1fr));
		margin: 0 0.75rem 0.75rem;
	}

	@container home (width >= 60rem) {
		.lead.split {
			grid-template-columns: minmax(0, 1fr) minmax(20rem, 24rem);
		}

		.pair.split {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}

		.mixes {
			grid-template-columns: repeat(4, minmax(0, 1fr));
		}
	}

	.ghost {
		min-height: 9rem;
		border-radius: 1.75rem;
		background: rgb(var(--m3-scheme-surface-container));
		animation: wait 1.4s ease-in-out infinite alternate;
	}

	.ghost.tall {
		min-height: 19rem;
	}

	@keyframes wait {
		to {
			opacity: 0.5;
		}
	}

	.nothing {
		min-height: 18rem;
		align-items: center;
		justify-content: center;
		gap: 0.25rem;
		padding: 2rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
		text-align: center;
	}

	.nothing p {
		margin: 0;
	}

	.nothing-title {
		color: rgb(var(--m3-scheme-on-surface));
		font-size: 1.125rem;
		font-weight: 650;
	}

	@media (width < 48rem) {
		.bare {
			min-height: 0;
		}

		.mixes {
			gap: 0.25rem;
			margin-inline: 0.375rem;
		}

		.top {
			position: sticky;
			top: 0;
			z-index: 4;
			margin: -0.5rem -0.5rem 0;
			padding: 0.5rem;
			background: rgb(var(--m3-scheme-background));
		}

		.top h1 {
			position: absolute;
			width: 1px;
			height: 1px;
			overflow: hidden;
			clip-path: inset(50%);
		}

		.top:not(:has(.tools)) {
			padding: 0;
		}

		.tools,
		.tools :global(.home-search) {
			width: auto;
			flex: 1;
		}

		.tools :global(.home-search),
		.shuffle {
			height: 3rem;
			border-radius: 1.5rem;
		}

		.shuffle {
			width: 3rem;
		}

		.ghost.tall + .ghost.tall {
			display: none;
		}
	}
</style>
