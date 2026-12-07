<script lang="ts">
	import { hasLyrics } from '$lib/lyrics';
	import LyricsIcon from './LyricsIcon.svelte';
	import {
		activeSong,
		audioPlayer,
		curTime,
		currentDuration,
		loopMode,
		shuffleEnabled
	} from '$lib/store';
	import {
		next,
		previous,
		togglePlay,
		seekTo,
		setVolumeLevel,
		toggleShuffle,
		toggleLoop
	} from '$lib/player';
	import Artwork from './Artwork.svelte';
	import WaveSeek from './WaveSeek.svelte';
	import { PLAYER_ICONS as ICONS, formatTime, press } from '$lib/playerUi';

	let { lyricsOpen = $bindable(), queueOpen = $bindable() }:
		{ lyricsOpen: boolean; queueOpen: boolean } = $props();

	const progress = $derived($curTime ?? 0);
	const duration = $derived($currentDuration ?? 0);
	const paused = $derived(!$audioPlayer.playing);
	const volume = $derived($audioPlayer.volume ?? 100);
	const volumeIcon = $derived(
		volume <= 0 ? ICONS.volumeOff : volume < 50 ? ICONS.volumeDown : ICONS.volumeUp
	);

	let lastVolume = 100;

	function showFullTextIfTruncated(event: MouseEvent) {
		const el = event.currentTarget as HTMLElement;
		const text = el.textContent?.trim() ?? '';
		if (el.scrollWidth > el.clientWidth) el.title = text;
		else el.removeAttribute('title');
	}

	function toggleMute() {
		if (volume > 0) {
			lastVolume = volume;
			setVolumeLevel(0);
		} else {
			setVolumeLevel(lastVolume > 0 ? lastVolume : 50);
		}
	}
</script>

{#snippet icon(d: string)}
	<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" {d} /></svg>
{/snippet}

<section class="player" aria-label="Now playing">
	<div class="meta">
		<Artwork
			path={$activeSong?.image}
			label={$activeSong?.album || $activeSong?.title || ''}
			alt={$activeSong.title || 'Song Art'}
			lazy={false}
			class="art"
		/>
		<div class="text">
			<p class="title" onmouseenter={showFullTextIfTruncated}>
				{$activeSong.title || 'Song Name'}
			</p>
			<p class="artist" onmouseenter={showFullTextIfTruncated}>
				{$activeSong.artist || 'Artist Name'}
			</p>
		</div>
	</div>

	<div class="center">
		<div class="controls">
			<button
				type="button"
				use:press
				class={['toggle focus-none', $shuffleEnabled && 'on']}
				aria-label="Shuffle"
				aria-pressed={$shuffleEnabled}
				title="Shuffle"
				onclick={toggleShuffle}
			>
				{@render icon(ICONS.shuffle)}
			</button>

			<div class="group">
				<button
					type="button"
					use:press
					class="skip prev focus-none"
					aria-label="Previous"
					title="Previous"
					onclick={previous}
				>
					{@render icon(ICONS.previous)}
				</button>
				<button
					type="button"
					use:press
					class={['play focus-none', !paused && 'playing']}
					aria-label={paused ? 'Play' : 'Pause'}
					title={paused ? 'Play' : 'Pause'}
					onclick={togglePlay}
				>
					{#key paused}
						<span class="play-icon">{@render icon(paused ? ICONS.play : ICONS.pause)}</span>
					{/key}
				</button>
				<button type="button" use:press class="skip next focus-none" aria-label="Next" title="Next" onclick={next}>
					{@render icon(ICONS.next)}
				</button>
			</div>

			<button
				type="button"
				use:press
				class={['toggle focus-none', $loopMode !== 'off' && 'on']}
				aria-label={$loopMode === 'one' ? 'Repeat one' : 'Repeat'}
				aria-pressed={$loopMode !== 'off'}
				title={$loopMode === 'one' ? 'Repeat one' : 'Repeat'}
				onclick={toggleLoop}
			>
				{#key $loopMode === 'one'}
					<span class={$loopMode === 'one' ? 'loop-spin' : 'play-icon'}>
						{@render icon($loopMode === 'one' ? ICONS.repeatOne : ICONS.repeat)}
					</span>
				{/key}
			</button>
		</div>

		<div class="seek">
			<span class="time">{formatTime(progress)}</span>
			<WaveSeek value={progress} max={duration} playing={!paused} onseek={seekTo} />
			<span class="time">{formatTime(duration)}</span>
		</div>
	</div>

	<div class="actions">
		<button
			type="button"
			use:press
			class={['toggle focus-none', queueOpen && 'on']}
			aria-label="Queue"
			aria-pressed={queueOpen}
			title="Queue"
			onclick={() => (queueOpen = !queueOpen)}
		>
			{@render icon(ICONS.queue)}
		</button>
		{#if hasLyrics($activeSong)}
			<button
				type="button"
				use:press
				class={['toggle focus-none', lyricsOpen && 'on']}
				aria-label="Lyrics"
				aria-pressed={lyricsOpen}
				title="Lyrics"
				onclick={() => (lyricsOpen = !lyricsOpen)}
			>
				<LyricsIcon />
			</button>
		{/if}
		<div class="volume">
			<button
				type="button"
				use:press
				class="toggle focus-none"
				aria-label={volume > 0 ? 'Mute' : 'Unmute'}
				title={volume > 0 ? 'Mute' : 'Unmute'}
				onclick={toggleMute}
			>
				{@render icon(volumeIcon)}
			</button>
			<div class="volume-track" style:--p={volume / 100}>
				<input
					type="range"
					class="focus-none"
					aria-label="Volume"
					min={0}
					max={100}
					step={1}
					value={volume}
					oninput={(e) => setVolumeLevel(Number(e.currentTarget.value))}
				/>
				<span class="v-active" aria-hidden="true"></span>
				<span class="v-rest" aria-hidden="true"></span>
				<span class="v-thumb" aria-hidden="true"></span>
			</div>
		</div>
	</div>
</section>

<style>
	.player {
		position: fixed;
		right: 0.5rem;
		bottom: 0.5rem;
		left: 6.25rem;
		z-index: 30;
		display: grid;
		height: 6rem;
		grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
		align-items: center;
		gap: 1.5rem;
		padding: 0.75rem 1.25rem 0.75rem 0.75rem;
		border-radius: 1.75rem;
		background: rgb(var(--m3-scheme-surface-container));
		color: rgb(var(--m3-scheme-on-surface));
	}

	.meta {
		display: flex;
		min-width: 0;
		align-items: center;
		gap: 1rem;
	}

	.meta :global(.art) {
		flex: none;
		width: 4.5rem;
		height: 4.5rem;
		border-radius: 1rem;
		overflow: hidden;
	}

	.text {
		display: none;
		min-width: 0;
		flex-direction: column;
		gap: 0.125rem;
	}

	.title,
	.artist {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		padding-inline: 0.15em;
		margin-inline: -0.15em;
	}

	.title {
		color: rgb(var(--m3-scheme-primary));
		font-size: 1.25rem;
		line-height: 1.5rem;
		font-weight: 1000;
		letter-spacing: 0.005em;
		font-variation-settings:
			'slnt' 0,
			'wdth' 140,
			'GRAD' 82,
			'XOPQ' 100,
			'XTRA' 468,
			'YOPQ' 79,
			'YTAS' 750,
			'YTDE' -203,
			'YTFI' 738,
			'YTLC' 514,
			'YTUC' 712;
	}

	.artist {
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 1rem;
		line-height: 1.25rem;
		font-weight: 650;
		font-variation-settings:
			'slnt' -7,
			'wdth' 60,
			'GRAD' 100,
			'XOPQ' 96,
			'XTRA' 468,
			'YOPQ' 79,
			'YTAS' 750,
			'YTDE' -203,
			'YTFI' 738,
			'YTLC' 514,
			'YTUC' 712;
	}

	.center {
		display: flex;
		width: clamp(20rem, 42vw, 40rem);
		flex-direction: column;
		align-items: stretch;
		gap: 0.25rem;
	}

	.controls {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.75rem;
	}

	button {
		position: relative;
		display: grid;
		place-items: center;
		border: none;
		background: none;
		color: inherit;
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

	button:hover::before {
		opacity: 0.08;
	}

	button:global([data-pressed])::before {
		opacity: 0.12;
	}

	button:focus-visible {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: 2px;
	}

	button :global(svg) {
		width: 1.5rem;
		height: 1.5rem;
	}

	.toggle {
		flex: none;
		width: 2.5rem;
		height: 2.5rem;
		border-radius: 1.25rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
		transition:
			border-radius var(--m3-util-easing-fast-spatial),
			background-color var(--m3-util-easing),
			color var(--m3-util-easing);
	}

	.toggle :global(svg) {
		width: 1.25rem;
		height: 1.25rem;
	}

	.toggle.on {
		background: rgb(var(--m3-scheme-primary));
		color: rgb(var(--m3-scheme-on-primary));
	}

	.actions .toggle.on {
		border-radius: 0.75rem;
	}

	.actions .toggle:global([data-pressed]) {
		border-radius: 0.5rem;
	}

	.group {
		display: flex;
		width: 13.5rem;
		align-items: center;
		gap: 0.25rem;
	}

	.skip,
	.play {
		min-width: 0;
		transition:
			flex-grow var(--m3-util-easing-fast-spatial),
			border-radius var(--m3-util-easing-spatial),
			background-color var(--m3-util-easing);
	}

	.skip {
		flex: 1 1 0;
		height: 3rem;
		background: rgb(var(--m3-scheme-secondary-container));
		color: rgb(var(--m3-scheme-on-secondary-container));
	}

	.prev {
		border-radius: 1.5rem 0.5rem 0.5rem 1.5rem;
	}

	.next {
		border-radius: 0.5rem 1.5rem 1.5rem 0.5rem;
	}

	.skip:hover {
		border-radius: 1.5rem;
	}

	.skip:global([data-pressed]) {
		flex-grow: 1.45;
		border-radius: 1.5rem;
	}

	.play {
		flex: 1.6 1 0;
		height: 3.5rem;
		border-radius: 1.75rem;
		background: rgb(var(--m3-scheme-primary));
		color: rgb(var(--m3-scheme-on-primary));
	}

	.play.playing {
		border-radius: 1rem;
	}

	.play:global([data-pressed]) {
		flex-grow: 2.1;
		border-radius: 0.75rem;
	}

	.play :global(svg) {
		width: 1.75rem;
		height: 1.75rem;
	}

	.play-icon {
		display: grid;
		place-items: center;
		animation: icon-pop 420ms cubic-bezier(0.34, 1.56, 0.64, 1);
	}

	@keyframes icon-pop {
		0% {
			scale: 0.6;
			opacity: 0.4;
		}
		60% {
			scale: 1.12;
			opacity: 1;
		}
		100% {
			scale: 1;
		}
	}

	.loop-spin {
		display: grid;
		place-items: center;
		animation: loop-spin 700ms cubic-bezier(0.2, 0, 0, 1);
	}

	@keyframes loop-spin {
		0% {
			rotate: -360deg;
			scale: 0.7;
		}
		65% {
			rotate: 20deg;
			scale: 1.1;
		}
		100% {
			rotate: 0deg;
			scale: 1;
		}
	}

	.seek {
		display: grid;
		grid-template-columns: 2.75rem minmax(0, 1fr) 2.75rem;
		align-items: center;
		gap: 0.5rem;
	}

	.time {
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.75rem;
		line-height: 1rem;
		font-weight: 500;
		font-variant-numeric: tabular-nums;
		letter-spacing: 0.02em;
	}

	.time:first-child {
		text-align: right;
	}

	.volume-track {
		position: relative;
	}

	input[type='range'] {
		position: absolute;
		inset: 0;
		z-index: 2;
		width: 100%;
		height: 100%;
		margin: 0;
		opacity: 0;
		appearance: none;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	input[type='range']::-webkit-slider-thumb {
		width: 4px;
		height: 1.25rem;
		appearance: none;
	}

	input[type='range']::-moz-range-thumb {
		width: 4px;
		height: 1.25rem;
		border: none;
	}

	.v-thumb {
		position: absolute;
		top: 50%;
		width: 4px;
		border-radius: 2px;
		background: rgb(var(--m3-scheme-primary));
		pointer-events: none;
		transition:
			height var(--m3-util-easing-fast-spatial),
			margin var(--m3-util-easing-fast-spatial),
			width var(--m3-util-easing-fast);
	}

	.volume-track:active .v-thumb {
		width: 2px;
		margin-left: -1px;
	}

	input:focus-visible ~ .v-thumb {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: 3px;
	}

	.actions {
		display: flex;
		min-width: 0;
		align-items: center;
		justify-content: flex-end;
		gap: 0.5rem;
	}

	.volume {
		display: flex;
		align-items: center;
		gap: 0.375rem;
	}

	.volume-track {
		--x: calc(var(--p) * (100% - 4px));
		display: none;
		width: 6.5rem;
		height: 2.5rem;
	}

	.v-active,
	.v-rest {
		position: absolute;
		top: 50%;
		height: 0.75rem;
		margin-top: -0.375rem;
		pointer-events: none;
	}

	.v-active {
		left: 0;
		width: max(0px, calc(var(--x) - 6px));
		border-radius: 0.375rem 2px 2px 0.375rem;
		background: rgb(var(--m3-scheme-primary));
	}

	.v-rest {
		right: 0;
		left: min(100%, calc(var(--x) + 10px));
		border-radius: 2px 0.375rem 0.375rem 2px;
		background: rgb(var(--m3-scheme-secondary-container));
	}

	.v-thumb {
		left: var(--x);
		height: 1.75rem;
		margin-top: -0.875rem;
	}

	.volume-track:hover .v-thumb {
		height: 2rem;
		margin-top: -1rem;
	}

	@media (min-width: 64rem) {
		.text {
			display: flex;
		}

		.volume-track {
			display: block;
		}
	}

	@media (min-width: 80rem) {
		.volume-track {
			width: 8rem;
		}
	}
</style>
