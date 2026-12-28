<script lang="ts">
	import Artwork from '#lib/components/Artwork.svelte';
	import { resolve } from '$app/paths';
	import { mixSlug, playMix, type Mix } from '#lib/mixes.ts';
	import { isRemote, viewPlaying } from '#lib/nowPlaying.ts';
	import { togglePlay } from '#lib/player.ts';
	import { PLAYER_ICONS as ICONS, press } from '#lib/playerUi.ts';
	import { queueState } from '#lib/store.ts';

	let { mix }: { mix: Mix } = $props();

	const current = $derived(
		!$isRemote && $queueState.source.type === 'custom' && $queueState.source.id === mix.id
	);
	const playing = $derived(current && $viewPlaying);
</script>

<div class={['hm-row mix', current && 'current']}>
	<Artwork path={mix.cover?.image} label={mix.cover?.album || mix.title} class="mix-art" />
	<a
		class="hm-text open focus-none"
		href={resolve('/playlists/mix/[slug]', { slug: mixSlug(mix.id) })}
	>
		<span class="hm-name">{mix.title}</span>
		<span class="hm-sub">{mix.caption}</span>
	</a>
	<button
		type="button"
		use:press
		class={['play focus-none', playing && 'playing']}
		aria-label="{playing ? 'Pause' : 'Play'} {mix.title}"
		title={playing ? 'Pause' : 'Play'}
		onclick={() => (current ? togglePlay() : void playMix(mix))}
	>
		<svg viewBox="0 0 24 24" aria-hidden="true"
			><path fill="currentColor" d={playing ? ICONS.pause : ICONS.play} /></svg
		>
	</button>
</div>

<style>
	.mix {
		grid-template-columns: 4rem minmax(0, 1fr) auto;
		border-radius: 1.25rem;
	}

	.mix.current {
		background: rgb(var(--m3-scheme-secondary-container) / 0.6);
	}

	.current .hm-name {
		color: rgb(var(--m3-scheme-primary));
	}

	.mix :global(.mix-art) {
		width: 4rem;
		height: 4rem;
		border-radius: 0.875rem;
	}

	.open {
		color: inherit;
		text-decoration: none;
		outline: none;
	}

	.open::after {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: 1.25rem;
	}

	.open:focus-visible::after {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: -3px;
	}

	.play {
		position: relative;
		z-index: 1;
		display: grid;
		border: none;
		cursor: pointer;
		outline: none;
		width: 2.5rem;
		height: 2.5rem;
		place-items: center;
		border-radius: 1.25rem;
		background: rgb(var(--m3-scheme-secondary-container));
		color: rgb(var(--m3-scheme-on-secondary-container));
		transition: border-radius var(--m3-util-easing-fast-spatial);
	}

	.play:hover {
		border-radius: 1rem;
	}

	.play:global([data-pressed]) {
		border-radius: 0.75rem;
	}

	.play:focus-visible {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: 2px;
	}

	.play.playing {
		border-radius: 0.75rem;
		background: rgb(var(--m3-scheme-primary));
		color: rgb(var(--m3-scheme-on-primary));
	}

	svg {
		width: 1.25rem;
		height: 1.25rem;
	}

	@media (width < 48rem) {
		.hm-sub {
			white-space: normal;
		}

		.mix {
			grid-template-columns: 3.25rem minmax(0, 1fr);
			gap: 0.625rem;
			padding-right: 0.375rem;
		}

		.mix :global(.mix-art) {
			width: 3.25rem;
			height: 3.25rem;
			border-radius: 0.75rem;
		}

		.play {
			display: none;
		}
	}
</style>
