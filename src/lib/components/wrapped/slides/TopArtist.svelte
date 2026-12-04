<script lang="ts">
	import Art from '../Art.svelte';
	import Shape from '../Shape.svelte';
	import type { SlideProps } from '../types';

	let { data }: SlideProps = $props();

	const artist = $derived(data.topArtists[0]);
	const minutes = $derived(Math.round(artist.seconds / 60));
	const nameSize = $derived(
		artist.name.length > 22
			? 'min(9cqw, 6cqh)'
			: artist.name.length > 12
				? 'min(12cqw, 8cqh)'
				: 'min(16cqw, 10cqh)'
	);
</script>

<div class="w-body top-artist">
	<p class="w-lead w-rise" style="--d: 150ms">Your top artist this year was…</p>

	<div class="stage-art">
		<div class="burst w-spin-in" style="--d: 1100ms">
			<Shape lobes={14} depth={0.06} color="rgb(var(--pop))" class="burst-shape" />
		</div>
		<span class="r1 ring" style="animation-delay: 1900ms"></span>
		<span class="r2 ring" style="animation-delay: 2600ms"></span>
		<div class="portrait w-pop" style="--d: 1300ms; --t: 1100ms">
			<Art path={artist.image} alt={artist.name} kind="artist" class="portrait-art" />
		</div>
	</div>

	<div class="meta">
		<h2 class="name w-display w-stretch" style="--d: 1700ms; font-size: {nameSize}">
			{artist.name}
		</h2>
		<div class="chips w-rise" style="--d: 2300ms">
			{#if minutes > 0}
				<span class="w-chip">{minutes.toLocaleString()} minutes</span>
			{/if}
			<span class="w-chip w-chip-ghost">{artist.plays.toLocaleString()} plays</span>
			{#if artist.share >= 0.01}
				<span class="w-chip w-chip-ghost">{Math.round(artist.share * 100)}% of your year</span>
			{/if}
		</div>
		{#if artist.topSong}
			<p class="w-muted song w-rise" style="--d: 2600ms">
				<b>“{artist.topSong.title}”</b> was the one you kept coming back to.
			</p>
		{/if}
	</div>
</div>

<style>
	.top-artist {
		gap: 1cqh;
	}

	.stage-art {
		position: relative;
		display: grid;
		flex: 1;
		place-items: center;
		min-height: 0;
	}

	.stage-art > * {
		grid-area: 1 / 1;
	}

	.burst {
		width: min(84cqw, 48cqh);
		aspect-ratio: 1;
	}

	.burst :global(.burst-shape) {
		display: block;
		width: 100%;
		height: 100%;
		animation: w-spin 30s linear infinite;
	}

	.ring {
		width: min(60cqw, 34cqh);
		aspect-ratio: 1;
		border-radius: 999px;
		border: 2px solid rgb(var(--accent));
		opacity: 0;
		animation: w-pulse-ring 2.8s cubic-bezier(0.16, 1, 0.3, 1) infinite;
	}

	.portrait {
		width: min(62cqw, 36cqh);
		aspect-ratio: 1;
		border-radius: 999px;
		overflow: hidden;
		box-shadow: 0 1.5rem 3rem -1rem rgb(0 0 0 / 0.5);
	}

	.portrait :global(.portrait-art) {
		width: 100%;
		height: 100%;
	}

	.meta {
		display: flex;
		flex-direction: column;
		gap: 1.6cqh;
	}

	.name {
		color: rgb(var(--accent));
	}

	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 0.45rem;
	}

	.song {
		font-size: max(0.85rem, 3.7cqw);
		line-height: 1.35;
	}
</style>
