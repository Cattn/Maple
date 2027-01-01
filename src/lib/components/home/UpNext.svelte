<script module lang="ts">
	import { artistText } from '#lib/artists.ts';
	import type { Song } from '#lib/types/index.ts';

	export type Upcoming = {
		track: Pick<Song, 'id' | 'title' | 'artist' | 'artists' | 'album' | 'duration'> & { image?: string | Blob };
		deviceId?: string;
		play?: () => void;
	};
</script>

<script lang="ts">
	import Artwork from '#lib/components/Artwork.svelte';
	import RemoteArtwork from '#lib/components/RemoteArtwork.svelte';
	import { formatTime } from '#lib/playerUi.ts';

	let {
		heading,
		items,
		bare = false
	}: { heading: string; items: Upcoming[]; bare?: boolean } = $props();

	const uid = $props.id();
</script>

<section
	class={['next', bare ? 'bare' : 'hm-panel']}
	aria-labelledby="{uid}-heading"
	style:--rows={items.length}
>
	<h2 class="hm-title" id="{uid}-heading">{heading}</h2>
	<ul>
		{#each items as { track, deviceId, play }, i (`${track.id}:${i}`)}
			<li>
				<button
					type="button"
					class="hm-row row focus-none"
					disabled={!play}
					onclick={play}
					aria-label="Play {track.title} by {artistText(track)}"
				>
					{#if deviceId && !track.image}
						<RemoteArtwork
							{deviceId}
							kind="track"
							id={track.id}
							label={track.album || track.title}
							class="next-art"
						/>
					{:else}
						<Artwork
							path={track.image}
							label={track.album || track.title}
							lazy={false}
							class="next-art"
						/>
					{/if}
					<span class="hm-text">
						<span class="hm-name">{track.title}</span>
						<span class="hm-sub">{artistText(track)}</span>
					</span>
					{#if track.duration > 0}
						<span class="time">{formatTime(track.duration)}</span>
					{/if}
				</button>
			</li>
		{/each}
	</ul>
</section>

<style>
	.next {
		flex: var(--rows) 1 auto;
		padding: 1.0625rem 0.75rem 0.5rem;
	}

	.next.bare {
		flex: none;
		padding: 0;
	}

	.bare ul {
		row-gap: var(--row-gap);
	}

	h2 {
		overflow: hidden;
		padding: 0 0.5rem 0.125rem;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	ul {
		display: grid;
		flex: 1;
		grid-template-columns: minmax(0, 1fr);
		align-content: space-evenly;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		min-width: 0;
	}

	.row {
		grid-template-columns: 2.75rem minmax(0, 1fr) auto;
	}

	.row:disabled {
		cursor: default;
	}

	.row:disabled::before {
		opacity: 0;
	}

	.row :global(.next-art) {
		width: 2.75rem;
		height: 2.75rem;
		border-radius: 0.75rem;
	}

	.time {
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
		font-variant-numeric: tabular-nums;
	}
</style>
