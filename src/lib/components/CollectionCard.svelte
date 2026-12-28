<script lang="ts">
	import type { Album, Artist, Playlist, Song } from '#lib/types/index.ts';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { collectionSongs, type CollectionKind } from '#lib/collections.ts';
	import { mixSlug, playMix, type Mix } from '#lib/mixes.ts';
	import { isRemote, viewPlaying, viewSong } from '#lib/nowPlaying.ts';
	import { startPlayback, togglePlay } from '#lib/player.ts';
	import { PLAYER_ICONS as ICONS, press } from '#lib/playerUi.ts';
	import { queueState } from '#lib/store.ts';
	import Artwork from './Artwork.svelte';
	import Track from './Track.svelte';

	let {
		kind,
		item,
		caption,
		playable = true,
		queue = [],
		mix
	}: {
		kind: CollectionKind | 'track';
		item: Playlist | Album | Artist | Song;
		caption: string;
		playable?: boolean;
		queue?: Song[];
		mix?: Mix;
	} = $props();

	const LIBRARY = { type: 'tracks', label: 'Library' } as const;

	const name = $derived('title' in item ? item.title : item.name);
	const label = $derived('title' in item ? item.album || item.title : item.name);
	const current = $derived(
		kind === 'track'
			? $viewSong.id === item.id
			: !$isRemote &&
					$queueState.source.type === (mix ? 'custom' : kind) &&
					$queueState.source.id === (mix?.id ?? item.id)
	);
	const playing = $derived(current && $viewPlaying);
	const cardProps = $derived(
		kind === 'album'
			? { album: item as Album }
			: kind === 'artist'
				? { artist: item as Artist }
				: kind === 'track'
					? { track: item as Song, queue, queueSource: LIBRARY }
					: { playlist: item as Playlist }
	);

	async function play(event: MouseEvent) {
		event.stopPropagation();
		if (current) {
			togglePlay();
			return;
		}
		if (mix) {
			await playMix(mix);
			return;
		}
		if (kind === 'track') {
			await startPlayback([...queue], item.id, LIBRARY);
			return;
		}
		const songs = await collectionSongs(kind, item.id);
		if (!songs.length) return;
		await startPlayback(songs, songs[0], { type: kind, id: item.id, label: name });
	}

	function openMix() {
		if (mix) void goto(resolve('/playlists/mix/[slug]', { slug: mixSlug(mix.id) }));
	}
</script>

{#snippet icon(d: string)}
	<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" {d} /></svg>
{/snippet}

{#snippet card()}
		<div class={['card', current && 'current']}>
			<div class="cover">
				<Artwork
					path={item.image}
					{label}
					alt=""
					kind={kind === 'track' ? 'song' : kind}
					class="cover-img"
				/>
				{#if playable}
					<button
						type="button"
						use:press
						class={['play focus-none', playing && 'playing']}
						aria-label="{playing ? 'Pause' : 'Play'} {name}"
						title={playing ? 'Pause' : 'Play'}
						onclick={(e) => play(e)}
					>
						{@render icon(playing ? ICONS.pause : ICONS.play)}
					</button>
				{/if}
			</div>
			<div class="info">
				<p class="name" title={name}>{name}</p>
				<p class="meta">
					{caption}
				</p>
			</div>
		</div>
{/snippet}

{#if mix}
	<div
		class="mix-card focus-none"
		role="link"
		tabindex="0"
		aria-label={name}
		onclick={openMix}
		onkeydown={(e) => e.target === e.currentTarget && e.key === 'Enter' && openMix()}
	>
		{@render card()}
	</div>
{:else}
	<Track {...cardProps} type={kind} {card} />
{/if}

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

	.mix-card {
		border-radius: 1.5rem;
		cursor: pointer;
		user-select: none;
	}

	.mix-card:focus-visible {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: -3px;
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
		min-width: 0;
		padding-inline: 0.25rem;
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
	}
</style>
