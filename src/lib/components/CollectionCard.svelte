<script lang="ts">
	import type { Album, Artist, Playlist } from '$lib/types';
	import { collectionSongs, type CollectionKind } from '$lib/collections';
	import { isRemote, viewPlaying } from '$lib/nowPlaying';
	import { startPlayback, togglePlay } from '$lib/player';
	import { PLAYER_ICONS as ICONS, press } from '$lib/playerUi';
	import { queueState } from '$lib/store';
	import Artwork from './Artwork.svelte';
	import Track from './Track.svelte';

	let {
		kind,
		item,
		caption,
		playable = true
	}: {
		kind: CollectionKind;
		item: Playlist | Album | Artist;
		caption: string;
		playable?: boolean;
	} = $props();

	const current = $derived(
		!$isRemote && $queueState.source.type === kind && $queueState.source.id === item.id
	);
	const playing = $derived(current && $viewPlaying);
	const cardProps = $derived(
		kind === 'album'
			? { album: item as Album }
			: kind === 'artist'
				? { artist: item as Artist }
				: { playlist: item as Playlist }
	);

	async function play(event: MouseEvent) {
		event.stopPropagation();
		if (current) {
			togglePlay();
			return;
		}
		const songs = await collectionSongs(kind, item.id);
		if (!songs.length) return;
		await startPlayback(songs, songs[0], { type: kind, id: item.id, label: item.name });
	}
</script>

{#snippet icon(d: string)}
	<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" {d} /></svg>
{/snippet}

<Track {...cardProps} type={kind}>
	{#snippet card(openMenu)}
		<div class={['card', current && 'current']}>
			<div class="cover">
				<Artwork path={item.image} label={item.name} alt="" {kind} class="cover-img" />
				{#if playable}
					<button
						type="button"
						use:press
						class={['play focus-none', playing && 'playing']}
						aria-label="{playing ? 'Pause' : 'Play'} {item.name}"
						title={playing ? 'Pause' : 'Play'}
						onclick={(e) => play(e)}
					>
						{@render icon(playing ? ICONS.pause : ICONS.play)}
					</button>
				{/if}
			</div>
			<div class="info">
				<div class="text">
					<p class="name" title={item.name}>{item.name}</p>
					<p class="meta">
						{caption}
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

<style>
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

	@media (width < 48rem) {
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
