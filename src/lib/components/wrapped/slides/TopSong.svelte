<script lang="ts">
	import Art from '../Art.svelte';
	import { startPlayback } from '#lib/player.ts';
	import { activeSong, audioPlayer } from '#lib/store.ts';
	import type { SlideProps } from '../types';

	let { data }: SlideProps = $props();

	const song = $derived(data.topSongs[0]);
	const minutes = $derived(Math.round(song.seconds / 60));
	const isPlaying = $derived($activeSong?.id === song.id && $audioPlayer.playing);
	const titleSize = $derived(
		song.title.length > 26
			? 'min(8.5cqw, 5.5cqh)'
			: song.title.length > 14
				? 'min(11cqw, 7cqh)'
				: 'min(14cqw, 9cqh)'
	);

	function play() {
		void startPlayback(
			data.topSongs.map((s) => s.song),
			song.id,
			{ type: 'custom', label: 'Maple Wrapped' }
		);
	}
</script>

<div class="glow" aria-hidden="true"></div>

<div class="w-body top-song">
	<p class="w-eyebrow w-rise" style="--d: 150ms">Your song of the year</p>
	<p class="w-lead w-rise" style="--d: 300ms">One track played louder than the rest.</p>

	<div class="deck">
		<div class="vinyl">
			<div class="grooves"></div>
			<div class="label">
				<Art
					path={song.image}
					alt=""
					label={song.album || song.title}
					kind="album"
					class="label-art"
				/>
			</div>
		</div>
		<div class="sleeve w-pop" style="--d: 650ms; --t: 1100ms">
			<Art
				path={song.image}
				alt={song.title}
				label={song.album || song.title}
				kind="album"
				class="sleeve-art"
			/>
		</div>
	</div>

	<div class="meta">
		<h2 class="title w-display w-stretch" style="--d: 1500ms; font-size: {titleSize}">
			{song.title}
		</h2>
		<p class="artist w-rise w-truncate" style="--d: 1800ms">{song.artist}</p>
		<div class="row w-rise" style="--d: 2200ms">
			<div class="count">
				<span class="n w-condensed">{song.plays.toLocaleString()}</span>
				<span class="l"
					>{song.plays === 1 ? 'play' : 'plays'}{minutes > 0
						? ` · ${minutes.toLocaleString()} min`
						: ''}</span
				>
			</div>
			<button
				type="button"
				class="play"
				data-capture-ignore
				onclick={play}
				aria-label={isPlaying ? 'Playing your top songs' : 'Play your top songs'}
			>
				{#if isPlaying}
					<span class="bars" aria-hidden="true"><i></i><i></i><i></i></span>
				{:else}
					<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
						<path
							fill="currentColor"
							d="M8 17.175V6.825q0-.425.3-.713t.7-.287q.125 0 .263.037t.262.113l8.15 5.175q.225.15.338.375t.112.475t-.112.475t-.338.375l-8.15 5.175q-.125.075-.262.113T9 18.175q-.4 0-.7-.288t-.3-.712"
						/>
					</svg>
				{/if}
			</button>
		</div>
	</div>
</div>

<style>
	.glow {
		position: absolute;
		left: 50%;
		top: 40%;
		width: 140cqw;
		height: 140cqw;
		transform: translate(-50%, -50%);
		background: radial-gradient(circle, rgb(var(--pop) / 0.35), transparent 60%);
		animation: w-breathe 6s ease-in-out infinite;
	}

	.top-song {
		gap: 1cqh;
	}

	.deck {
		position: relative;
		display: grid;
		flex: 1;
		place-items: center;
		min-height: 0;
		margin-right: 14cqw;
	}

	.deck > * {
		grid-area: 1 / 1;
	}

	.sleeve,
	.vinyl {
		width: min(64cqw, 38cqh);
		aspect-ratio: 1;
	}

	.sleeve {
		position: relative;
		z-index: 2;
		border-radius: 0.6rem;
		overflow: hidden;
		box-shadow:
			0 2rem 3rem -1.2rem rgb(0 0 0 / 0.6),
			inset 0 0 0 1px rgb(255 255 255 / 0.08);
	}

	.sleeve :global(.sleeve-art) {
		width: 100%;
		height: 100%;
	}

	.vinyl {
		position: relative;
		z-index: 1;
		display: grid;
		place-items: center;
		border-radius: 999px;
		background:
			radial-gradient(circle, transparent 30%, rgb(255 255 255 / 0.05) 31%, transparent 32%),
			conic-gradient(
				from 30deg,
				#0d0d0d,
				#2a2a2a 10%,
				#0d0d0d 25%,
				#1c1c1c 50%,
				#0d0d0d 60%,
				#2e2e2e 75%,
				#0d0d0d
			);
		box-shadow: 0 1rem 2.5rem -1rem rgb(0 0 0 / 0.7);
		animation:
			w-fade 400ms ease 1000ms both,
			slide-out 1300ms cubic-bezier(0.16, 1, 0.3, 1) 1100ms both,
			w-spin 3.2s linear 1100ms infinite;
	}

	.grooves {
		position: absolute;
		inset: 4%;
		border-radius: 999px;
		background: repeating-radial-gradient(
			circle,
			rgb(255 255 255 / 0.05) 0 1px,
			transparent 1px 4px
		);
	}

	.label {
		position: relative;
		width: 36%;
		aspect-ratio: 1;
		border-radius: 999px;
		overflow: hidden;
		box-shadow: 0 0 0 3px rgb(0 0 0 / 0.4);
	}

	.label::after {
		content: '';
		position: absolute;
		left: 50%;
		top: 50%;
		width: 12%;
		aspect-ratio: 1;
		border-radius: 999px;
		background: rgb(var(--bg));
		transform: translate(-50%, -50%);
	}

	.label :global(.label-art) {
		width: 100%;
		height: 100%;
	}

	@keyframes slide-out {
		from {
			translate: 0 0;
		}
		to {
			translate: 34% 0;
		}
	}

	.meta {
		display: flex;
		flex-direction: column;
		gap: 0.6cqh;
	}

	.title {
		color: rgb(var(--pop));
	}

	.artist {
		font-size: max(1rem, 4.8cqw);
		font-weight: 700;
		font-variation-settings: 'wdth' 115;
	}

	.row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		margin-top: 2cqh;
	}

	.count {
		display: flex;
		align-items: baseline;
		gap: 0.5rem;
	}

	.count .n {
		font-size: min(18cqw, 10cqh);
		color: rgb(var(--pop));
	}

	.count .l {
		font-size: max(0.85rem, 3.8cqw);
		font-weight: 700;
		opacity: 0.85;
	}

	.play {
		display: grid;
		flex: none;
		width: max(3.4rem, 15cqw);
		height: max(3.4rem, 15cqw);
		place-items: center;
		border: none;
		border-radius: 50%;
		background: rgb(var(--pop));
		color: rgb(var(--bg));
		cursor: pointer;
		transition:
			transform 250ms cubic-bezier(0.34, 1.56, 0.64, 1),
			border-radius 300ms ease;
		box-shadow: 0 0.8rem 1.6rem -0.6rem rgb(0 0 0 / 0.5);
	}

	.play:hover {
		transform: scale(1.06);
		border-radius: 1.2rem;
	}

	.play:active {
		transform: scale(0.94);
	}

	.play:focus-visible {
		outline: 3px solid rgb(var(--fg));
		outline-offset: 3px;
	}

	.bars {
		display: inline-flex;
		align-items: flex-end;
		gap: 3px;
		height: 1.2rem;
	}

	.bars i {
		width: 4px;
		height: 100%;
		border-radius: 999px;
		background: currentColor;
		transform-origin: bottom;
		animation: bounce 0.9s ease-in-out infinite;
	}

	.bars i:nth-child(2) {
		animation-delay: 0.2s;
	}

	.bars i:nth-child(3) {
		animation-delay: 0.4s;
	}

	@keyframes bounce {
		0%,
		100% {
			transform: scaleY(0.35);
		}
		50% {
			transform: scaleY(1);
		}
	}
</style>
