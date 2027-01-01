<script lang="ts">
	import { artistText } from '#lib/artists.ts';
	import Artwork from '#lib/components/Artwork.svelte';
	import Track from '#lib/components/Track.svelte';
	import { shortAgo } from '#lib/home.ts';
	import { isRemote, viewPlaying, viewSong } from '#lib/nowPlaying.ts';
	import { formatTime } from '#lib/playerUi.ts';
	import type { Snippet } from 'svelte';
	import { queueState, type QueueSource } from '#lib/store.ts';
	import type { Song } from '#lib/types/index.ts';

	let {
		heading,
		songs,
		queue = songs,
		source,
		playedAt,
		bars = false,
		albums = false,
		actions,
		now
	}: {
		heading: string;
		songs: Song[];
		queue?: Song[];
		source: { type: QueueSource; id?: string; label: string };
		playedAt?: Record<string, string>;
		bars?: boolean;
		albums?: boolean;
		actions?: Snippet;
		now: number;
	} = $props();

	const uid = $props.id();
	const playingHere = $derived(
		bars ||
			(!$isRemote && $queueState.source.type === source.type && $queueState.source.id === source.id)
	);
</script>

<section class="hm-panel songs" aria-labelledby="{uid}-heading">
	<div class="hm-head">
		<h2 class="hm-title" id="{uid}-heading">{heading}</h2>
		{@render actions?.()}
	</div>
	<ul>
		{#each songs as song (song.id)}
			{@const sub = (albums && song.album) || artistText(song)}
			{@const current = playingHere && $viewSong.id === song.id}
			<li>
				<Track track={song} {queue} queueSource={source}>
					{#snippet card()}
						<div class={['hm-row row', current && 'current']}>
							<Artwork
								path={song.image}
								label={song.album || song.title}
								kind="song"
								class="row-art"
							/>
							<span class="hm-text">
								<span class="line">
									{#if current && bars}
										<span class={['hm-eq', !$viewPlaying && 'paused']} aria-hidden="true">
											<span></span><span></span><span></span>
										</span>
									{/if}
									<span class="hm-name" title={song.title}>{song.title}</span>
								</span>
								<span class="hm-sub" title={sub}>{sub}</span>
							</span>
							<span class="aside">
								{playedAt ? shortAgo(playedAt[song.id], now) : formatTime(song.duration)}
							</span>
						</div>
					{/snippet}
				</Track>
			</li>
		{/each}
	</ul>
</section>

<style>
	.songs {
		container: songs / inline-size;
	}

	ul {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: 0.125rem 0.5rem;
		margin: 0 0.75rem 0.75rem;
		padding: 0;
		list-style: none;
	}

	li {
		min-width: 0;
	}

	.row {
		grid-template-columns: 3.25rem minmax(0, 1fr) auto;
	}

	.line {
		display: flex;
		min-width: 0;
		align-items: center;
		gap: 0.5rem;
	}

	.row.current {
		background: rgb(var(--m3-scheme-secondary-container) / 0.6);
	}

	.current .hm-name {
		color: rgb(var(--m3-scheme-primary));
	}

	.row :global(.row-art) {
		width: 3.25rem;
		height: 3.25rem;
		border-radius: 0.75rem;
	}

	.aside {
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
		font-variant-numeric: tabular-nums;
	}

	@container songs (width >= 38rem) {
		ul {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}
	}

	@container songs (width >= 60rem) {
		ul {
			grid-template-columns: repeat(3, minmax(0, 1fr));
		}
	}

	@media (width < 48rem) {
		ul {
			margin-inline: 0.375rem;
		}
	}
</style>
