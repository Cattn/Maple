<script lang="ts">
	import { hasLyrics } from '$lib/lyrics';
	import LyricsIcon from './LyricsIcon.svelte';
	import {
		activeSong,
		audioPlayer,
		curTime,
		currentDuration,
		loopEnabled,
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

	let { lyricsOpen = $bindable(), queueOpen = $bindable() }:
		{ lyricsOpen: boolean; queueOpen: boolean } = $props();

	const WAVE_HEIGHT = 20;
	const STROKE = 4;
	const GAP = 6;
	const AMPLITUDE = 3;
	const WAVELENGTH = 36;

	const ICONS = {
		shuffle:
			'M14 20v-2h2.6l-3.175-3.175L14.85 13.4L18 16.55V14h2v6zm-8.6 0L4 18.6L16.6 6H14V4h6v6h-2V7.4zm3.775-9.425L4 5.4L5.4 4l5.175 5.175z',
		previous: 'M6 18V6h2v12zm3.5-6L18 6v12z',
		next: 'M16 18V6h2v12zM6 18V6l8.5 6z',
		play: 'M8 19V5l11 7z',
		pause: 'M14 19V5h4v14zm-8 0V5h4v14z',
		repeat: 'M7 22l-4-4l4-4l1.4 1.45L6.85 17H17v-4h2v6H6.85l1.55 1.55zM5 11V5h12.15L15.6 3.45L17 2l4 4l-4 4l-1.4-1.45L17.15 7H7v4z',
		queue:
			'M16 20q-1.25 0-2.125-.875T13 17t.875-2.125T16 14q.275 0 .525.038T17 14.2V7q0-.425.288-.712T18 6h3q.425 0 .713.288T22 7t-.288.713T21 8h-2v9q0 1.25-.875 2.125T16 20M4 16q-.425 0-.712-.288T3 15t.288-.712T4 14h6q.425 0 .713.288T11 15t-.288.713T10 16zm0-4q-.425 0-.712-.288T3 11t.288-.712T4 10h10q.425 0 .713.288T15 11t-.288.713T14 12zm0-4q-.425 0-.712-.288T3 7t.288-.712T4 6h10q.425 0 .713.288T15 7t-.288.713T14 8z',
		volumeOff:
			'M16.5 12A4.5 4.5 0 0 0 14 7.97v2.21l2.45 2.45c.03-.2.05-.41.05-.63m2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.8 8.8 0 0 0 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71M4.27 3L3 4.27L7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a9 9 0 0 0 3.69-1.81L19.73 21L21 19.73l-9-9zM12 4L9.91 6.09L12 8.18z',
		volumeDown: 'M18.5 12A4.5 4.5 0 0 0 16 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02M5 9v6h4l5 5V4L9 9z',
		volumeUp:
			'M3 9v6h4l5 5V4L7 9zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02M14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77'
	};

	const progress = $derived($curTime ?? 0);
	const duration = $derived($currentDuration ?? 0);
	const paused = $derived(!$audioPlayer.playing);
	const fraction = $derived(
		duration > 0 && Number.isFinite(duration) ? Math.min(1, Math.max(0, progress / duration)) : 0
	);
	const volume = $derived($audioPlayer.volume ?? 100);
	const volumeIcon = $derived(
		volume <= 0 ? ICONS.volumeOff : volume < 50 ? ICONS.volumeDown : ICONS.volumeUp
	);

	let trackWidth = $state(0);
	let amplitude = $state(0);
	let phase = $state(0);
	let lastVolume = 100;

	$effect(() => {
		const target = paused ? 0 : 1;
		let frame = 0;
		let last = performance.now();
		const tick = (now: number) => {
			const dt = Math.min(64, now - last);
			last = now;
			amplitude += (target - amplitude) * Math.min(1, dt / 140);
			if (Math.abs(target - amplitude) < 0.01) amplitude = target;
			if (target > 0) phase = (phase + dt * 0.005) % (Math.PI * 2);
			if (target > 0 || amplitude !== target) frame = requestAnimationFrame(tick);
		};
		frame = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(frame);
	});

	const thumbX = $derived(
		Math.min(Math.max(fraction * trackWidth, STROKE / 2), Math.max(trackWidth - STROKE / 2, STROKE / 2))
	);

	const wavePath = $derived.by(() => {
		const start = STROKE / 2;
		const end = thumbX - GAP;
		if (end <= start) return '';
		const mid = WAVE_HEIGHT / 2;
		const amp = AMPLITUDE * amplitude;
		const k = (Math.PI * 2) / WAVELENGTH;
		let d = '';
		for (let x = start; ; x = Math.min(x + 2, end)) {
			const y = mid + amp * Math.sin(x * k - phase);
			d += `${d ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(2)}`;
			if (x >= end) break;
		}
		return d;
	});

	function formatTime(seconds: number) {
		if (!Number.isFinite(seconds)) return '0:00';
		const mins = Math.floor(seconds / 60);
		const secs = Math.floor(seconds % 60)
			.toString()
			.padStart(2, '0');
		return `${mins}:${secs}`;
	}

	function showFullTextIfTruncated(event: MouseEvent) {
		const el = event.currentTarget as HTMLElement;
		const text = el.textContent?.trim() ?? '';
		if (el.scrollWidth > el.clientWidth) el.title = text;
		else el.removeAttribute('title');
	}

	const MIN_PRESS = 320;

	function press(node: HTMLElement) {
		let downAt = 0;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const down = () => {
			clearTimeout(timer);
			downAt = performance.now();
			node.dataset.pressed = '';
		};
		const up = () => {
			if (!('pressed' in node.dataset)) return;
			clearTimeout(timer);
			timer = setTimeout(
				() => delete node.dataset.pressed,
				Math.max(0, MIN_PRESS - (performance.now() - downAt))
			);
		};
		const click = (event: MouseEvent) => {
			if (event.detail !== 0) return;
			down();
			up();
		};
		node.addEventListener('pointerdown', down);
		node.addEventListener('pointerup', up);
		node.addEventListener('pointerleave', up);
		node.addEventListener('pointercancel', up);
		node.addEventListener('click', click);
		return {
			destroy() {
				clearTimeout(timer);
				node.removeEventListener('pointerdown', down);
				node.removeEventListener('pointerup', up);
				node.removeEventListener('pointerleave', up);
				node.removeEventListener('pointercancel', up);
				node.removeEventListener('click', click);
			}
		};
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
				class={['toggle focus-none', $loopEnabled && 'on']}
				aria-label="Repeat"
				aria-pressed={$loopEnabled}
				title="Repeat"
				onclick={toggleLoop}
			>
				{@render icon(ICONS.repeat)}
			</button>
		</div>

		<div class="seek">
			<span class="time">{formatTime(progress)}</span>
			<div class="seek-track" bind:clientWidth={trackWidth}>
				<input
					type="range"
					class="focus-none"
					aria-label="Seek"
					aria-valuetext={`${formatTime(progress)} of ${formatTime(duration)}`}
					min={0}
					max={duration || 0}
					step={1}
					value={progress}
					disabled={duration <= 0}
					oninput={(e) => seekTo(Number(e.currentTarget.value))}
				/>
				<svg class="wave" width={trackWidth} height={WAVE_HEIGHT} aria-hidden="true">
					{#if wavePath}
						<path d={wavePath} />
					{/if}
				</svg>
				{#if thumbX + GAP < trackWidth - STROKE}
					<span
						class="rest"
						style:left="{fraction > 0 ? thumbX + GAP : 0}px"
						aria-hidden="true"
					></span>
				{/if}
				<span class="stop" aria-hidden="true"></span>
				<span class="thumb" style:left="{thumbX}px" aria-hidden="true"></span>
			</div>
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
	}

	.title {
		color: rgb(var(--m3-scheme-on-surface));
		font-size: 1.125rem;
		line-height: 1.5rem;
		font-weight: 800;
		font-variation-settings:
			'wdth' 118,
			'GRAD' 50,
			'YTLC' 514;
	}

	.artist {
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.875rem;
		line-height: 1.25rem;
		font-weight: 500;
		font-variation-settings: 'wdth' 100;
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
		border-radius: 0.75rem;
		background: rgb(var(--m3-scheme-primary));
		color: rgb(var(--m3-scheme-on-primary));
	}

	.toggle:global([data-pressed]) {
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

	.seek-track,
	.volume-track {
		position: relative;
		height: 1.25rem;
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

	input[type='range']:disabled {
		cursor: default;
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

	.wave {
		position: absolute;
		top: 0;
		left: 0;
		overflow: visible;
		pointer-events: none;
	}

	.wave path {
		fill: none;
		stroke: rgb(var(--m3-scheme-primary));
		stroke-width: 4px;
		stroke-linecap: round;
		stroke-linejoin: round;
	}

	.rest {
		position: absolute;
		top: 50%;
		right: 0;
		height: 4px;
		margin-top: -2px;
		border-radius: 2px;
		background: rgb(var(--m3-scheme-secondary-container));
		pointer-events: none;
	}

	.stop {
		position: absolute;
		top: 50%;
		right: 0;
		width: 4px;
		height: 4px;
		margin-top: -2px;
		border-radius: 2px;
		background: rgb(var(--m3-scheme-primary));
		pointer-events: none;
	}

	.thumb,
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

	.thumb {
		height: 1.25rem;
		margin: -0.625rem 0 0 -2px;
	}

	.seek-track:hover .thumb {
		height: 1.5rem;
		margin-top: -0.75rem;
	}

	.seek-track:active .thumb,
	.volume-track:active .v-thumb {
		width: 2px;
		margin-left: -1px;
	}

	input:focus-visible ~ .thumb,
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
