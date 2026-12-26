<script lang="ts">
	import { resolve } from '$app/paths';
	import Artwork from '#lib/components/Artwork.svelte';
	import { countSongs } from '#lib/home.ts';
	import { mixSlug, type Decade } from '#lib/mixes.ts';

	let { decades }: { decades: Decade[] } = $props();

	const most = $derived(Math.max(1, ...decades.map(({ count }) => count)));
	const countWidth = $derived(Math.max(0, ...decades.map(({ count }) => countSongs(count).length)));
</script>

<section class="hm-panel decades" aria-labelledby="decades-heading">
	<div class="hm-head">
		<h2 class="hm-title" id="decades-heading">Decades</h2>
	</div>
	<ul style:--count="{countWidth}ch">
		{#each decades as { id, title, count, cover } (id)}
			<li>
				<a
					class="hm-row decade focus-none"
					href={resolve('/playlists/mix/[slug]', { slug: mixSlug(id) })}
					aria-label="{title}, {countSongs(count)}"
				>
					<Artwork path={cover.image} label={cover.album || title} class="decade-art" />
					<span class="info">
						<span class="hm-name">{title}</span>
						<span class="bar" aria-hidden="true" style:width="{(count / most) * 100}%"></span>
					</span>
					<span class="hm-sub count">{countSongs(count)}</span>
					<svg viewBox="0 0 24 24" aria-hidden="true">
						<path fill="currentColor" d="m9.4 18l-1.4-1.4l4.6-4.6L8 7.4L9.4 6l6 6z" />
					</svg>
				</a>
			</li>
		{/each}
	</ul>
</section>

<style>
	.decades {
		container: decades / inline-size;
	}

	ul {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.375rem;
		margin: 0;
		padding: 0.25rem 1rem 1rem;
		list-style: none;
	}

	li {
		min-width: 0;
	}

	.decade {
		grid-template-columns: 3rem minmax(0, 1fr) var(--count) auto;
		padding: 0.375rem 0.625rem 0.375rem 0.375rem;
		background: rgb(var(--m3-scheme-surface-container-highest));
		transition: border-radius var(--m3-util-easing-fast-spatial);
	}

	.decade:active {
		border-radius: 0.625rem;
	}

	.decade :global(.decade-art) {
		width: 3rem;
		height: 3rem;
		border-radius: 0.75rem;
	}

	.info {
		display: grid;
		min-width: 0;
		gap: 0.375rem;
	}

	.count {
		text-align: right;
		font-variant-numeric: tabular-nums;
	}

	.bar {
		min-width: 0.25rem;
		height: 0.375rem;
		border-radius: 0 0.1875rem 0.1875rem 0;
		background: rgb(var(--m3-scheme-primary));
	}

	svg {
		width: 1.5rem;
		height: 1.5rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
	}

	@container decades (width >= 38rem) {
		ul {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}

	@container decades (width >= 60rem) {
		ul {
			grid-template-columns: repeat(4, minmax(0, 1fr));
		}
	}

	@media (width < 48rem) {
		ul {
			padding-inline: 0.75rem;
		}
	}
</style>
