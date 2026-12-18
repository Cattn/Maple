<script lang="ts">
	import { Card } from 'm3-svelte';
	import Track from '$lib/components/Track.svelte';
	import { onMount } from 'svelte';
	import { title, recentlyPlayed, stats } from '$lib/store';
	import { createLibrary } from '$lib/library';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import Shape from '$lib/components/wrapped/Shape.svelte';
	import { WRAPPED_MIN_MINUTES } from '$lib/wrapped';

	let recent = $derived($recentlyPlayed.filter(Boolean));
	const wrappedYear = new Date().getFullYear();
	const showWrapped = $derived(
		$stats.playCount > 0 && $stats.secondsListened >= WRAPPED_MIN_MINUTES * 60
	);

	onMount(async () => {
		title.set('Home');
	});
</script>

<div class={['mt-5 flex w-full justify-center', showWrapped && 'md:hidden']}>
	<div class="w-11/12 md:w-1/3">
		<Card variant="outlined">
			<div class="flex flex-col">
				<h1 class="text-center text-lg font-bold">Welcome to Maple!</h1>
				<p class="text-on-surface-variant text-center text-sm">
					Maple is a music library and organization tool. It allows you to upload your music library
					and watch it be organized into albums, artists, playlists, and more! Start by uploading
					your music library
					<a href="/" class="text-class text-primary" onclick={() => createLibrary()}>here!</a>
					or from More → Upload music on mobile.
				</p>
			</div>
		</Card>
	</div>
</div>

{#if showWrapped}
	<div class="mt-5 flex w-full justify-center px-4 md:px-10">
		<button type="button" class="wrapped-banner" onclick={() => goto(resolve('/wrapped'))}>
			<span class="banner-shape" aria-hidden="true">
				<Shape lobes={10} depth={0.1} color="rgb(var(--m3-scheme-primary-container))" />
			</span>
			<span class="banner-text">
				<span class="banner-eyebrow">Your year in music</span>
				<span class="banner-title">Maple Wrapped {wrappedYear}</span>
			</span>
			<span class="banner-burst" aria-hidden="true">
				<Shape lobes={7} depth={0.14} color="rgb(var(--m3-scheme-tertiary-container) / 0.55)" />
			</span>
			<span class="banner-cta" aria-hidden="true">
				<svg viewBox="0 0 24 24" width="22" height="22">
					<path fill="currentColor" d="M16.175 13H4v-2h12.175l-5.6-5.6L12 4l8 8l-8 8l-1.425-1.4z" />
				</svg>
			</span>
		</button>
	</div>
{/if}

<div class="mt-5 flex w-full flex-col">
	<h1 class="ml-4 text-2xl font-bold md:ml-10">Recently Played</h1>
	<div
		class="mr-8 ml-2 grid grid-cols-2 gap-x-2 gap-y-2 sm:gap-x-3 md:mx-8 md:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] md:gap-x-4 @4xl:gap-x-6 @4xl:mx-16"
	>
		{#each recent as track}
			<Track {track} queue={recent} queueSource={{ type: 'recent', label: 'Recently Played' }} />
		{/each}
	</div>
</div>

<style>
	.text-class {
		text-decoration: underline !important;
	}

	.wrapped-banner {
		position: relative;
		display: flex;
		width: 100%;
		max-width: 64rem;
		align-items: center;
		gap: 1rem;
		overflow: hidden;
		border: none;
		border-radius: 1.75rem;
		padding: 1.1rem 1.25rem;
		background: rgb(var(--m3-scheme-primary));
		color: rgb(var(--m3-scheme-on-primary));
		text-align: left;
		cursor: pointer;
		isolation: isolate;
		transition:
			border-radius 350ms ease,
			transform 300ms cubic-bezier(0.34, 1.56, 0.64, 1);
	}

	.banner-burst {
		position: absolute;
		right: -2.5rem;
		top: 50%;
		z-index: -1;
		width: 10rem;
		height: 10rem;
		margin-top: -5rem;
		transition: scale 600ms cubic-bezier(0.16, 1, 0.3, 1);
		animation: banner-spin 30s linear infinite reverse;
	}

	.banner-burst :global(svg) {
		width: 100%;
		height: 100%;
	}

	.wrapped-banner:hover {
		border-radius: 1.1rem;
	}

	.wrapped-banner:hover .banner-burst {
		scale: 1.3;
	}

	.wrapped-banner:active {
		transform: scale(0.985);
	}

	.wrapped-banner:focus-visible {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: 3px;
	}

	.banner-shape {
		display: grid;
		flex: none;
		width: 3.25rem;
		height: 3.25rem;
		animation: banner-spin 24s linear infinite;
	}

	.banner-shape :global(svg) {
		width: 100%;
		height: 100%;
	}

	.banner-text {
		display: flex;
		min-width: 0;
		flex: 1;
		flex-direction: column;
	}

	.banner-eyebrow {
		font-size: 0.8rem;
		font-weight: 600;
		opacity: 0.85;
	}

	.banner-title {
		font-size: 1.35rem;
		font-weight: 900;
		font-variation-settings: 'wdth' 140;
		letter-spacing: -0.02em;
		line-height: 1.15;
	}

	.banner-cta {
		display: grid;
		flex: none;
		width: 2.75rem;
		height: 2.75rem;
		place-items: center;
		border-radius: 999px;
		background: rgb(var(--m3-scheme-on-primary));
		color: rgb(var(--m3-scheme-primary));
		transition: transform 300ms cubic-bezier(0.34, 1.56, 0.64, 1);
	}

	.wrapped-banner:hover .banner-cta {
		transform: translateX(0.2rem);
	}

	@keyframes banner-spin {
		to {
			transform: rotate(360deg);
		}
	}
</style>
