<script lang="ts">
	import Art from '../Art.svelte';
	import type { SlideProps } from '../types';

	let { data }: SlideProps = $props();

	const album = $derived(data.topAlbums[0]);
	const others = $derived(data.topAlbums.slice(1, 3));
	const minutes = $derived(Math.round(album.seconds / 60));
	const nameSize = $derived(
		album.name.length > 24
			? 'min(8.5cqw, 5.5cqh)'
			: album.name.length > 12
				? 'min(11cqw, 7cqh)'
				: 'min(14cqw, 9cqh)'
	);
</script>

<div class="w-body top-album">
	<p class="w-eyebrow w-rise" style="--d: 150ms">Album of the year</p>
	<p class="w-lead w-rise" style="--d: 300ms">The record you couldn’t put down.</p>

	<div class="fan">
		{#each others as other, i (other.name)}
			<div class="card back b{i}" style="--i: {i}">
				<Art path={other.image} alt={other.name} kind="album" class="card-art" />
			</div>
		{/each}
		<div class="card front w-pop" style="--d: 600ms; --t: 1000ms">
			<Art path={album.image} alt={album.name} kind="album" class="card-art" />
			<span class="shine" aria-hidden="true"></span>
		</div>
	</div>

	<div class="meta">
		<h2 class="name w-display w-stretch" style="--d: 1300ms; font-size: {nameSize}">
			{album.name}
		</h2>
		{#if album.artist}
			<p class="artist w-rise w-truncate" style="--d: 1600ms">{album.artist}</p>
		{/if}
		<div class="chips w-rise" style="--d: 2000ms">
			{#if minutes > 0}
				<span class="w-chip">{minutes.toLocaleString()} minutes</span>
			{/if}
			<span class="w-chip w-chip-ghost">{album.plays.toLocaleString()} plays</span>
			<span class="w-chip w-chip-ghost">{data.uniqueAlbums.toLocaleString()} albums total</span>
		</div>
	</div>
</div>

<style>
	.top-album {
		gap: 1cqh;
	}

	.fan {
		position: relative;
		display: grid;
		flex: 1;
		place-items: center;
		min-height: 0;
	}

	.card {
		grid-area: 1 / 1;
		width: min(62cqw, 36cqh);
		aspect-ratio: 1;
		border-radius: 1rem;
		overflow: hidden;
		box-shadow: 0 1.6rem 3rem -1.2rem rgb(0 0 0 / 0.5);
	}

	.card :global(.card-art) {
		width: 100%;
		height: 100%;
	}

	.front {
		position: relative;
		z-index: 3;
	}

	.back {
		animation: fan-out 1300ms cubic-bezier(0.16, 1, 0.3, 1) both;
		animation-delay: calc(1100ms + var(--i) * 120ms);
		filter: saturate(0.7);
	}

	.b0 {
		--to-x: -22%;
		--to-r: -12deg;
		z-index: 2;
	}

	.b1 {
		--to-x: 22%;
		--to-r: 12deg;
		z-index: 1;
	}

	@keyframes fan-out {
		from {
			opacity: 0;
			transform: none;
		}
		to {
			opacity: 0.9;
			transform: translateX(var(--to-x)) rotate(var(--to-r)) scale(0.86);
		}
	}

	.shine {
		position: absolute;
		inset: 0;
		background: linear-gradient(
			115deg,
			transparent 30%,
			rgb(255 255 255 / 0.35) 45%,
			transparent 60%
		);
		transform: translateX(-120%);
		animation: shine 1600ms cubic-bezier(0.16, 1, 0.3, 1) 1500ms both;
		mix-blend-mode: soft-light;
	}

	@keyframes shine {
		to {
			transform: translateX(120%);
		}
	}

	.meta {
		display: flex;
		flex-direction: column;
		gap: 1cqh;
	}

	.name {
		color: rgb(var(--accent));
	}

	.artist {
		font-size: max(1rem, 4.8cqw);
		font-weight: 700;
		font-variation-settings: 'wdth' 115;
	}

	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 0.45rem;
		margin-top: 1cqh;
	}
</style>
