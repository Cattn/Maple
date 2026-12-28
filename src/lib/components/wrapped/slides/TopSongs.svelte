<script lang="ts">
	import Art from '../Art.svelte';
	import { startPlayback } from '#lib/player.ts';
	import { activeSong, audioPlayer } from '#lib/store.ts';
	import type { SlideProps } from '../types';

	let { data }: SlideProps = $props();

	function play(id: string) {
		void startPlayback(
			data.topSongs.map((s) => s.song),
			id,
			{ type: 'custom', label: 'Maple Wrapped' }
		);
	}
</script>

<div class="w-body top-songs">
	<p class="w-eyebrow w-rise" style="--d: 100ms">Your soundtrack</p>
	<h2 class="heading w-display w-stretch" style="--d: 250ms">Your top songs</h2>

	<ol class="list">
		{#each data.topSongs as song, i (song.id)}
			{@const playing = $activeSong?.id === song.id && $audioPlayer.playing}
			<li
				class="row w-from-left"
				class:first={i === 0}
				class:playing
				style="--d: {600 + i * 160}ms"
			>
				<span class="rank w-condensed">{i + 1}</span>
				<button
					type="button"
					class="cover"
					onclick={() => play(song.id)}
					aria-label={`Play ${song.title} by ${song.artist}`}
					title="Play"
				>
					<Art
						path={song.image}
						alt=""
						label={song.album || song.title}
						kind="album"
						class="cover-art"
					/>
					<span class="hover-play" aria-hidden="true">
						{#if playing}
							<span class="eq"><i></i><i></i><i></i></span>
						{:else}
							<svg viewBox="0 0 24 24" width="20" height="20">
								<path
									fill="currentColor"
									d="M8 17.175V6.825q0-.425.3-.713t.7-.287q.125 0 .263.037t.262.113l8.15 5.175q.225.15.338.375t.112.475t-.112.475t-.338.375l-8.15 5.175q-.125.075-.262.113T9 18.175q-.4 0-.7-.288t-.3-.712"
								/>
							</svg>
						{/if}
					</span>
				</button>
				<span class="info">
					<span class="title w-truncate">{song.title}</span>
					<span class="artist w-truncate">{song.artist}</span>
				</span>
				<span class="plays"
					>{song.plays.toLocaleString()}<small>{song.plays === 1 ? 'play' : 'plays'}</small></span
				>
			</li>
		{/each}
	</ol>

	<p class="footer w-muted w-rise" style="--d: {800 + data.topSongs.length * 160}ms">
		Tap a cover to play it. You heard {data.uniqueSongs.toLocaleString()} different
		{data.uniqueSongs === 1 ? 'song' : 'songs'} this year.
	</p>
</div>

<style>
	.top-songs {
		gap: 1.2cqh;
	}

	.heading {
		font-size: min(13cqw, 8cqh);
		margin-bottom: 1.5cqh;
	}

	.list {
		display: flex;
		flex: 1;
		flex-direction: column;
		justify-content: center;
		gap: 0.8cqh;
		margin: 0 -2.5cqw;
		padding: 0;
		list-style: none;
		min-height: 0;
	}

	.row {
		display: grid;
		width: 100%;
		grid-template-columns: 1.6em auto 1fr auto;
		align-items: center;
		gap: 3cqw;
		border-radius: 1.1rem;
		padding: 1cqh 2.5cqw;
		font-size: max(0.9rem, 4.1cqw);
		transition: background-color 200ms ease;
	}

	.row.first,
	.row.playing {
		background: rgb(var(--fg) / 0.12);
	}

	.rank {
		font-size: 1.9em;
		text-align: center;
		color: rgb(var(--fg) / 0.55);
	}

	.first .rank {
		color: rgb(var(--accent));
	}

	.cover {
		position: relative;
		width: min(14cqw, 8.5cqh);
		aspect-ratio: 1;
		border: none;
		border-radius: 0.6rem;
		padding: 0;
		overflow: hidden;
		background: none;
		color: inherit;
		cursor: pointer;
		box-shadow: 0 0.5rem 1rem -0.5rem rgb(0 0 0 / 0.4);
		transition:
			transform 250ms cubic-bezier(0.34, 1.56, 0.64, 1),
			border-radius 300ms ease;
	}

	.cover:hover {
		transform: scale(1.06);
		border-radius: 50%;
	}

	.cover:active {
		transform: scale(0.94);
	}

	.cover:focus-visible {
		outline: 3px solid rgb(var(--fg));
		outline-offset: 2px;
	}

	.cover :global(.cover-art) {
		width: 100%;
		height: 100%;
	}

	.hover-play {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		background: rgb(0 0 0 / 0.45);
		color: white;
		opacity: 0;
		transition: opacity 200ms ease;
	}

	.cover:hover .hover-play,
	.cover:focus-visible .hover-play,
	.playing .hover-play {
		opacity: 1;
	}

	@media (hover: none) {
		.hover-play {
			opacity: 0.85;
			background: rgb(0 0 0 / 0.3);
		}
	}

	.eq {
		display: inline-flex;
		align-items: flex-end;
		gap: 2px;
		height: 0.9rem;
	}

	.eq i {
		width: 3px;
		height: 100%;
		border-radius: 999px;
		background: currentColor;
		transform-origin: bottom;
		animation: eq 0.9s ease-in-out infinite;
	}

	.eq i:nth-child(2) {
		animation-delay: 0.2s;
	}

	.eq i:nth-child(3) {
		animation-delay: 0.4s;
	}

	@keyframes eq {
		0%,
		100% {
			transform: scaleY(0.35);
		}
		50% {
			transform: scaleY(1);
		}
	}

	.info {
		display: flex;
		min-width: 0;
		flex-direction: column;
	}

	.title {
		font-weight: 800;
		font-variation-settings: 'wdth' 112;
	}

	.artist {
		font-size: 0.8em;
		opacity: 0.75;
	}

	.plays {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		font-weight: 800;
		font-size: 0.9em;
	}

	.plays small {
		font-size: 0.7em;
		font-weight: 600;
		opacity: 0.7;
	}

	.footer {
		font-size: max(0.8rem, 3.5cqw);
		font-weight: 600;
		line-height: 1.35;
	}
</style>
