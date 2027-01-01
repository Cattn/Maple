<script lang="ts">
	import LyricsIcon from './LyricsIcon.svelte';
	import QueuePanel from './QueuePanel.svelte';
	import LyricsPanel from './LyricsPanel.svelte';
	import ConnectPanel from './ConnectPanel.svelte';
	import Artwork from './Artwork.svelte';
	import WaveSeek from './WaveSeek.svelte';
	import { artistText } from '#lib/artists.ts';
	import { hasLyrics } from '#lib/lyrics.ts';
	import { queueState } from '#lib/store.ts';
	import {
		canControl,
		isRemote,
		remoteDeviceName,
		viewDuration as currentDuration,
		viewLoop as loopMode,
		viewPlaying,
		viewShuffle as shuffleEnabled,
		viewSong as activeSong,
		viewTime as curTime
	} from '#lib/nowPlaying.ts';
	import { next, previous, togglePlay, seekTo, toggleShuffle, toggleLoop } from '#lib/player.ts';
	import { PLAYER_ICONS as ICONS, describeQueueSource, formatTime, press } from '#lib/playerUi.ts';
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import { fly, fade } from 'svelte/transition';
	import { easeEmphasizedDecel, easeEmphasizedAccel } from 'm3-svelte';

	const SWIPE_THRESHOLD = 50;
	const DISMISS_THRESHOLD = 120;
	const RING_RADIUS = 21;
	const RING_LENGTH = 2 * Math.PI * RING_RADIUS;
	const RING_STEP = 0.1;
	const RING_GLIDE = 1.5;

	let lyricsOpen = $state(false);
	let queueOpen = $state(false);
	let connectOpen = $state(false);
	let expanded = $state(false);

	$effect(() => {
		document.documentElement.classList.toggle('mobile-player-open', expanded || connectOpen);
		return () => document.documentElement.classList.remove('mobile-player-open');
	});
	let canDismiss = $state(false);
	let sheetDragY = $state(0);
	let sheetDragging = $state(false);
	let sheetDragStartY = 0;
	let stackDragY = $state(0);
	let stackDragging = $state(false);
	let stackDragStartY: number | null = null;

	let startX = 0;
	let swiping = $state(false);
	let swipeOffset = $state(0);

	const progress = $derived($curTime ?? 0);
	const duration = $derived($currentDuration || $activeSong?.duration || 0);
	const paused = $derived(!$viewPlaying);
	const fraction = $derived(
		duration > 0 && Number.isFinite(duration) ? Math.min(1, Math.max(0, progress / duration)) : 0
	);
	let ringOffset = $state(RING_LENGTH);
	let ringGlide = $state(false);

	$effect.pre(() => {
		const target = RING_LENGTH * (1 - fraction);
		const distance = Math.abs(target - untrack(() => ringOffset));
		if (distance < RING_STEP && fraction > 0 && fraction < 1) return;
		ringGlide = distance > RING_GLIDE;
		ringOffset = target;
	});

	const showLyricsButton = $derived(!$isRemote && hasLyrics($activeSong));
	const stackOpen = $derived(queueOpen || connectOpen || (lyricsOpen && showLyricsButton));
	const playingFrom = $derived(
		$isRemote
			? { eyebrow: 'Playing on', name: $remoteDeviceName }
			: describeQueueSource($queueState.source, $activeSong)
	);

	let lastPathname = page.url.pathname;

	$effect(() => {
		const path = page.url.pathname;
		if (path === lastPathname) return;
		lastPathname = path;
		queueOpen = false;
		lyricsOpen = false;
		connectOpen = false;
		expanded = false;
		canDismiss = false;
		sheetDragY = 0;
		sheetDragging = false;
	});

	function handlePointerDown(event: PointerEvent) {
		startX = event.clientX;
		swipeOffset = 0;
		swiping = true;
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
	}

	function handlePointerMove(event: PointerEvent) {
		if (!swiping) return;
		swipeOffset = event.clientX - startX;
	}

	function handlePointerUp(event: PointerEvent) {
		if (!swiping) return;
		const delta = swipeOffset;
		if (delta < -SWIPE_THRESHOLD) {
			next();
		} else if (delta > SWIPE_THRESHOLD) {
			previous();
		} else if (event.type === 'pointerup') {
			swallowNextClick();
			expand();
		}
		swiping = false;
		swipeOffset = 0;
		try {
			(event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId);
		} catch {}
	}

	function swallowNextClick() {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const cleanup = () => {
			clearTimeout(timer);
			window.removeEventListener('click', stop, true);
		};
		const stop = (event: Event) => {
			event.stopPropagation();
			event.preventDefault();
			cleanup();
		};
		window.addEventListener('click', stop, true);
		timer = setTimeout(cleanup, 500);
	}

	function expand() {
		queueOpen = false;
		lyricsOpen = false;
		connectOpen = false;
		canDismiss = false;
		expanded = true;
	}

	function toggleLyrics() {
		queueOpen = false;
		connectOpen = false;
		stackDragY = 0;
		stackDragging = false;
		lyricsOpen = !lyricsOpen;
	}

	function toggleQueue() {
		lyricsOpen = false;
		connectOpen = false;
		stackDragY = 0;
		stackDragging = false;
		queueOpen = !queueOpen;
	}

	function toggleConnect() {
		lyricsOpen = false;
		queueOpen = false;
		stackDragY = 0;
		stackDragging = false;
		connectOpen = !connectOpen;
	}

	export function showDevices() {
		lyricsOpen = false;
		queueOpen = false;
		stackDragY = 0;
		stackDragging = false;
		connectOpen = true;
	}

	function closeStack() {
		stackDragStartY = null;
		queueOpen = false;
		lyricsOpen = false;
		connectOpen = false;
	}

	function handleStackDragDown(event: PointerEvent) {
		const target = event.target as HTMLElement;
		if (!target.closest('[data-sheet-drag]') || target.closest('button')) return;
		stackDragStartY = event.clientY;
	}

	function handleStackDragMove(event: PointerEvent) {
		if (stackDragStartY === null) return;
		const delta = event.clientY - stackDragStartY;
		if (!stackDragging) {
			if (delta < 6) return;
			stackDragging = true;
			(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
		}
		stackDragY = Math.max(0, delta);
	}

	function handleStackDragUp(event: PointerEvent) {
		stackDragStartY = null;
		if (!stackDragging) return;
		stackDragging = false;
		try {
			(event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId);
		} catch {}
		if (stackDragY >= DISMISS_THRESHOLD) {
			closeStack();
			return;
		}
		stackDragY = 0;
	}

	function collapse() {
		if (!canDismiss) return;
		sheetDragY = 0;
		sheetDragging = false;
		expanded = false;
	}

	function handleSheetDragDown(event: PointerEvent) {
		if (!canDismiss) return;
		sheetDragging = true;
		sheetDragStartY = event.clientY;
		sheetDragY = 0;
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
	}

	function handleSheetDragMove(event: PointerEvent) {
		if (!sheetDragging) return;
		sheetDragY = Math.max(0, event.clientY - sheetDragStartY);
	}

	function handleSheetDragUp(event: PointerEvent) {
		if (!sheetDragging) return;
		sheetDragging = false;
		try {
			(event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId);
		} catch {}
		if (sheetDragY >= DISMISS_THRESHOLD || sheetDragY < 8) {
			swallowNextClick();
			collapse();
			return;
		}
		sheetDragY = 0;
	}
</script>

<svelte:window
	onkeydown={(e) => {
		if (e.key !== 'Escape' || lyricsOpen) return;
		if (stackOpen) closeStack();
		else if (expanded) collapse();
	}}
/>

{#snippet icon(d: string)}
	<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" {d} /></svg>
{/snippet}

{#if expanded}
	<button
		type="button"
		class="scrim focus-none"
		aria-label="Close player"
		tabindex="-1"
		style:opacity={sheetDragY > 0 ? Math.max(0, 1 - sheetDragY / 300) : undefined}
		transition:fade={{ duration: 300 }}
		onclick={collapse}
	></button>
	<div
		class={['sheet', !canDismiss && 'entering', !sheetDragging && 'settle', stackOpen && 'covered']}
		style:transform={sheetDragY > 0 || sheetDragging ? `translateY(${sheetDragY}px)` : undefined}
		in:fly={{ y: '100%', duration: 450, easing: easeEmphasizedDecel, opacity: 1 }}
		out:fly={{ y: '100%', duration: 250, easing: easeEmphasizedAccel, opacity: 1 }}
		onintroend={() => (canDismiss = true)}
		role="dialog"
		aria-modal="true"
		aria-label="Now playing"
	>
		<div
			class="sheet-head"
			role="presentation"
			onpointerdown={handleSheetDragDown}
			onpointermove={handleSheetDragMove}
			onpointerup={handleSheetDragUp}
			onpointercancel={handleSheetDragUp}
		>
			<span class="handle" aria-hidden="true"></span>
			<div class="head-row">
				<button
					type="button"
					use:press
					class="icon-btn focus-none"
					aria-label="Close player"
					onclick={collapse}
				>
					{@render icon(ICONS.chevronDown)}
				</button>
				<div class="head-text">
					<span class="eyebrow">{playingFrom.eyebrow}</span>
					{#if playingFrom.name}
						<span class="source">{playingFrom.name}</span>
					{/if}
				</div>
				<span class="icon-btn-spacer" aria-hidden="true"></span>
			</div>
		</div>

		<div class="art-area">
			<div class={['big-art', paused && 'paused']}>
				<Artwork
					path={$activeSong?.image}
					label={$activeSong?.album || $activeSong?.title || ''}
					alt={$activeSong.title || 'Song Art'}
					lazy={false}
					class="big-art-img"
				/>
			</div>
		</div>

		<div class="info">
			<p class="big-title">{$activeSong.title || 'Song Name'}</p>
			<p class="big-artist">{artistText($activeSong) || 'Artist Name'}</p>
		</div>

		<div class="sheet-seek">
			<WaveSeek --seek-pad="0.625rem" value={progress} max={duration} playing={!paused} onseek={$canControl('seek') ? seekTo : undefined} />
			<div class="times">
				<span>{formatTime(progress)}</span>
				<span>{formatTime(duration)}</span>
			</div>
		</div>

		<div class="controls">
			{#if $canControl('shuffle')}
				<button
					type="button"
					use:press
					class={['toggle focus-none', $shuffleEnabled && 'on']}
					aria-label="Shuffle"
					aria-pressed={$shuffleEnabled}
					onclick={toggleShuffle}
				>
					{@render icon(ICONS.shuffle)}
				</button>
			{/if}
			<div class="group">
				<button
					type="button"
					use:press
					class="skip prev focus-none"
					aria-label="Previous"
					onclick={previous}
				>
					{@render icon(ICONS.previous)}
				</button>
				<button
					type="button"
					use:press
					class={['play focus-none', !paused && 'playing']}
					aria-label={paused ? 'Play' : 'Pause'}
					onclick={togglePlay}
				>
					{#key paused}
						<span class="play-icon">{@render icon(paused ? ICONS.play : ICONS.pause)}</span>
					{/key}
				</button>
				<button type="button" use:press class="skip next focus-none" aria-label="Next" onclick={next}>
					{@render icon(ICONS.next)}
				</button>
			</div>
			{#if $canControl('loop')}
				<button
					type="button"
					use:press
					class={['toggle focus-none', $loopMode !== 'off' && 'on']}
					aria-label={$loopMode === 'one' ? 'Repeat one' : 'Repeat'}
					aria-pressed={$loopMode !== 'off'}
					onclick={toggleLoop}
				>
					{#key $loopMode === 'one'}
						<span class={$loopMode === 'one' ? 'loop-spin' : 'play-icon'}>
							{@render icon($loopMode === 'one' ? ICONS.repeatOne : ICONS.repeat)}
						</span>
					{/key}
				</button>
			{/if}
		</div>

		<div class="extras">
			<button
				type="button"
				use:press
				class={['chip device-chip focus-none', (connectOpen || $isRemote) && 'on']}
				aria-pressed={connectOpen}
				onclick={toggleConnect}
			>
				<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d={ICONS.devices} /></svg>
				<span class="chip-label">{$isRemote ? $remoteDeviceName : 'Devices'}</span>
			</button>
			<div class="extra-group">
					{#if showLyricsButton}
						<button
							type="button"
							use:press
							class={['chip icon-chip focus-none', lyricsOpen && 'on']}
							aria-label="Lyrics"
							aria-pressed={lyricsOpen}
							onclick={toggleLyrics}
						>
							<LyricsIcon />
						</button>
					{/if}
					<button
						type="button"
						use:press
						class={['chip icon-chip focus-none', queueOpen && 'on']}
						aria-label="Queue"
						aria-pressed={queueOpen}
						onclick={toggleQueue}
					>
						{@render icon(ICONS.queue)}
					</button>
				</div>
		</div>
	</div>
{:else}
	<div
		class={['mini', !swiping && 'settle']}
		role="group"
		aria-label="Now playing"
		style:transform="translateX({swipeOffset * 0.35}px)"
		style:opacity={1 - Math.min(Math.abs(swipeOffset) / 400, 0.4)}
		onpointerdown={handlePointerDown}
		onpointermove={handlePointerMove}
		onpointerup={handlePointerUp}
		onpointercancel={handlePointerUp}
	>
		<button type="button" class="mini-open focus-none" aria-label="Open player" onclick={expand}>
			<Artwork
				path={$activeSong?.image}
				label={$activeSong?.album || $activeSong?.title || ''}
				alt={$activeSong.title || 'Song Art'}
				lazy={false}
				class="mini-art"
			/>
			<span class="mini-text">
				<span class="mini-title">{$activeSong.title || 'Song Name'}</span>
				{#if $isRemote}
					<span class="mini-artist on-device">
						<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d={ICONS.volumeUp} /></svg>
						{$remoteDeviceName}
					</span>
				{:else}
					<span class="mini-artist">{artistText($activeSong) || 'Artist Name'}</span>
				{/if}
			</span>
		</button>
		<div class="mini-actions" role="presentation" onpointerdown={(e) => e.stopPropagation()}>
			<button
				type="button"
				use:press
				class="mini-play focus-none"
				aria-label={paused ? 'Play' : 'Pause'}
				onclick={togglePlay}
			>
				<svg class="progress-ring" viewBox="0 0 48 48" aria-hidden="true">
					<circle class="ring-track" cx="24" cy="24" r={RING_RADIUS} />
					<circle
						class={['ring-fill', ringGlide && 'glide']}
						cx="24"
						cy="24"
						r={RING_RADIUS}
						stroke-dasharray={RING_LENGTH}
						stroke-dashoffset={ringOffset}
					/>
				</svg>
				<span class="mini-play-core">
					{#key paused}
						<span class="play-icon">{@render icon(paused ? ICONS.play : ICONS.pause)}</span>
					{/key}
				</span>
			</button>
			<button type="button" use:press class="mini-next focus-none" aria-label="Next" onclick={next}>
				{@render icon(ICONS.next)}
			</button>
		</div>
	</div>
{/if}

{#if (expanded || connectOpen) && stackOpen}
	<button
		type="button"
		class="scrim stack-scrim focus-none"
		aria-label={queueOpen ? 'Close queue' : connectOpen ? 'Close Connect' : 'Close lyrics'}
		tabindex="-1"
		style:opacity={stackDragY > 0 ? Math.max(0, 1 - stackDragY / 300) : undefined}
		transition:fade={{ duration: 300 }}
		onclick={closeStack}
	></button>
	<div
		class={['stack-sheet', !stackDragging && 'settle']}
		style:transform={stackDragY > 0 ? `translateY(${stackDragY}px)` : undefined}
		in:fly={{ y: '100%', duration: 450, easing: easeEmphasizedDecel, opacity: 1 }}
		out:fly={{ y: '100%', duration: 250, easing: easeEmphasizedAccel, opacity: 1 }}
		role="dialog"
		aria-modal="true"
		aria-label={queueOpen ? 'Queue' : connectOpen ? 'Connect' : 'Lyrics'}
		tabindex="-1"
		onpointerdown={handleStackDragDown}
		onpointermove={handleStackDragMove}
		onpointerup={handleStackDragUp}
		onpointercancel={handleStackDragUp}
	>
		{#if queueOpen}
			<QueuePanel mobile onClose={closeStack} />
		{:else if connectOpen}
			<ConnectPanel mobile onClose={closeStack} />
		{:else}
			<LyricsPanel mobile onClose={closeStack} />
		{/if}
	</div>
{/if}

<style>
	button {
		position: relative;
		display: grid;
		place-items: center;
		border: none;
		background: none;
		padding: 0;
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

	button :global(svg) {
		width: 1.5rem;
		height: 1.5rem;
	}

	.play-icon {
		display: grid;
		place-items: center;
		animation: icon-pop 420ms cubic-bezier(0.34, 1.56, 0.64, 1);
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

	.mini {
		position: fixed;
		right: 0.5rem;
		bottom: calc(5.5rem + env(safe-area-inset-bottom, 0px));
		left: 0.5rem;
		z-index: 44;
		display: flex;
		height: 4rem;
		align-items: center;
		gap: 0.25rem;
		padding: 0.5rem 0.375rem 0.5rem 0.5rem;
		border-radius: 1.25rem;
		background: rgb(var(--m3-scheme-surface-container-highest));
		color: rgb(var(--m3-scheme-on-surface));
		box-shadow:
			0 1px 2px rgb(var(--m3-scheme-shadow) / 0.15),
			0 4px 12px rgb(var(--m3-scheme-shadow) / 0.12);
		touch-action: pan-y;
		user-select: none;
	}

	.settle {
		transition:
			transform var(--m3-util-easing-spatial),
			opacity var(--m3-util-easing);
	}

	.mini-open {
		display: flex;
		min-width: 0;
		height: 100%;
		flex: 1;
		align-items: center;
		gap: 0.75rem;
		border-radius: 0.75rem;
		text-align: left;
	}

	.mini-open::before {
		display: none;
	}

	.mini-open :global(.mini-art) {
		flex: none;
		width: 3rem;
		height: 3rem;
		border-radius: 0.75rem;
		overflow: hidden;
	}

	.mini-text {
		display: flex;
		min-width: 0;
		flex-direction: column;
	}

	.mini-title,
	.mini-artist {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.mini-title {
		font-size: 0.9375rem;
		line-height: 1.25rem;
		font-weight: 750;
		font-variation-settings: 'wdth' 110;
	}

	.mini-artist {
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
		line-height: 1.125rem;
		font-weight: 500;
	}

	.mini-actions {
		display: flex;
		flex: none;
		align-items: center;
		gap: 0.125rem;
	}

	.mini-play {
		width: 3rem;
		height: 3rem;
		border-radius: 50%;
	}

	.mini-play::before {
		display: none;
	}

	.mini-play .progress-ring {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		rotate: -90deg;
	}

	.progress-ring circle {
		fill: none;
		stroke-width: 3;
	}

	.ring-track {
		stroke: rgb(var(--m3-scheme-outline-variant));
	}

	.ring-fill {
		stroke: rgb(var(--m3-scheme-primary));
		stroke-linecap: round;
	}

	.ring-fill.glide {
		transition: stroke-dashoffset 250ms linear;
	}

	.mini-play-core {
		display: grid;
		width: 2rem;
		height: 2rem;
		place-items: center;
		border-radius: 50%;
		background: rgb(var(--m3-scheme-primary));
		color: rgb(var(--m3-scheme-on-primary));
		transition: box-shadow var(--m3-util-easing);
	}

	.mini-play:global([data-pressed]) .mini-play-core {
		box-shadow: inset 0 0 0 1rem rgb(var(--m3-scheme-on-primary) / 0.16);
	}

	.mini-play-core :global(svg) {
		width: 1.125rem;
		height: 1.125rem;
	}

	.mini-next {
		width: 2.75rem;
		height: 2.75rem;
		border-radius: 1.375rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
		transition: border-radius var(--m3-util-easing-fast-spatial);
	}

	.mini-next:global([data-pressed]) {
		border-radius: 0.75rem;
	}

	.scrim {
		position: fixed;
		inset: 0;
		z-index: 60;
		background: rgb(var(--m3-scheme-scrim) / 0.4);
		cursor: default;
	}

	.scrim::before {
		display: none;
	}

	.sheet {
		position: fixed;
		inset-inline: 0;
		top: calc(env(safe-area-inset-top, 0px) + 0.75rem);
		bottom: 0;
		z-index: 60;
		display: flex;
		flex-direction: column;
		gap: 1.25rem;
		padding: 0 1.5rem calc(1.5rem + env(safe-area-inset-bottom, 0px));
		overflow: hidden;
		border-radius: 1.75rem 1.75rem 0 0;
		background:
			linear-gradient(
				to bottom,
				rgb(var(--m3-scheme-primary-container) / 0.7),
				rgb(var(--m3-scheme-surface-container-low) / 0) 55%
			),
			rgb(var(--m3-scheme-surface-container-low));
		color: rgb(var(--m3-scheme-on-surface));
		box-shadow: 0 -4px 24px rgb(var(--m3-scheme-shadow) / 0.2);
		transform-origin: top center;
		user-select: none;
	}

	.sheet.entering {
		pointer-events: none;
	}

	.sheet.settle {
		transition:
			transform var(--m3-util-easing-spatial),
			scale var(--m3-util-easing-spatial);
	}

	.sheet.covered {
		scale: 0.92;
	}

	.stack-scrim {
		z-index: 61;
		background: rgb(var(--m3-scheme-scrim) / 0.32);
	}

	.stack-sheet {
		position: fixed;
		inset-inline: 0;
		top: calc(env(safe-area-inset-top, 0px) + 2.25rem);
		bottom: 0;
		z-index: 62;
		display: flex;
		flex-direction: column;
		border-radius: 1.75rem 1.75rem 0 0;
		box-shadow: 0 -4px 24px rgb(var(--m3-scheme-shadow) / 0.24);
		outline: none;
	}

	.sheet-head {
		display: flex;
		flex: none;
		flex-direction: column;
		align-items: center;
		margin-inline: -0.75rem;
		padding-top: 0.5rem;
		cursor: grab;
		touch-action: none;
	}

	.sheet-head:active {
		cursor: grabbing;
	}

	.handle {
		width: 2rem;
		height: 0.25rem;
		border-radius: 0.125rem;
		background: rgb(var(--m3-scheme-on-surface-variant) / 0.4);
	}

	.head-row {
		display: grid;
		width: 100%;
		grid-template-columns: 3rem minmax(0, 1fr) 3rem;
		align-items: center;
		padding-top: 0.375rem;
	}

	.icon-btn {
		width: 3rem;
		height: 3rem;
		border-radius: 1.5rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
		transition: border-radius var(--m3-util-easing-fast-spatial);
	}

	.icon-btn :global(svg) {
		width: 1.75rem;
		height: 1.75rem;
	}

	.icon-btn:global([data-pressed]) {
		border-radius: 0.875rem;
	}

	.head-text {
		display: flex;
		min-width: 0;
		flex-direction: column;
		align-items: center;
		text-align: center;
	}

	.eyebrow {
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.6875rem;
		line-height: 1rem;
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}

	.source {
		max-width: 100%;
		overflow: hidden;
		font-size: 0.875rem;
		line-height: 1.25rem;
		font-weight: 700;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.art-area {
		display: grid;
		min-height: 0;
		flex: 1;
		place-items: center;
		container-type: size;
	}

	.big-art {
		width: min(100cqw, 100cqh, 26rem);
		height: min(100cqw, 100cqh, 26rem);
		transition: scale var(--m3-util-easing-slow-spatial);
	}

	.big-art.paused {
		scale: 0.88;
	}

	.big-art :global(.big-art-img) {
		width: 100%;
		height: 100%;
		overflow: hidden;
		border-radius: 2rem;
		box-shadow: 0 8px 28px rgb(var(--m3-scheme-shadow) / 0.22);
	}

	.info {
		display: flex;
		min-width: 0;
		flex: none;
		flex-direction: column;
		gap: 0.125rem;
	}

	.big-title,
	.big-artist {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.big-title {
		font-size: 1.625rem;
		line-height: 2rem;
		font-weight: 800;
		font-variation-settings:
			'wdth' 118,
			'GRAD' 50,
			'YTLC' 514;
	}

	.big-artist {
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 1rem;
		line-height: 1.5rem;
		font-weight: 500;
	}

	.sheet-seek {
		flex: none;
		margin-block: -0.625rem -0.25rem;
	}

	.times {
		display: flex;
		justify-content: space-between;
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.75rem;
		line-height: 1rem;
		font-weight: 500;
		font-variant-numeric: tabular-nums;
	}

	.controls {
		display: flex;
		flex: none;
		align-items: center;
		gap: 0.75rem;
	}

	.toggle {
		flex: none;
		width: 3rem;
		height: 3rem;
		border-radius: 1.5rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
		transition:
			border-radius var(--m3-util-easing-fast-spatial),
			background-color var(--m3-util-easing),
			color var(--m3-util-easing);
	}

	.toggle.on {
		background: rgb(var(--m3-scheme-primary));
		color: rgb(var(--m3-scheme-on-primary));
	}

	.group {
		display: flex;
		min-width: 0;
		flex: 1;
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
		height: 3.75rem;
		background: rgb(var(--m3-scheme-secondary-container));
		color: rgb(var(--m3-scheme-on-secondary-container));
	}

	.skip :global(svg) {
		width: 1.75rem;
		height: 1.75rem;
	}

	.prev {
		border-radius: 1.875rem 0.75rem 0.75rem 1.875rem;
	}

	.next {
		border-radius: 0.75rem 1.875rem 1.875rem 0.75rem;
	}

	.skip:global([data-pressed]) {
		flex-grow: 1.45;
		border-radius: 1.875rem;
	}

	.play {
		flex: 1.6 1 0;
		height: 4.5rem;
		border-radius: 2.25rem;
		background: rgb(var(--m3-scheme-primary));
		color: rgb(var(--m3-scheme-on-primary));
	}

	.play.playing {
		border-radius: 1.25rem;
	}

	.play:global([data-pressed]) {
		flex-grow: 2.1;
		border-radius: 0.875rem;
	}

	.play :global(svg) {
		width: 2.25rem;
		height: 2.25rem;
	}

	.extras {
		display: flex;
		flex: none;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
	}

	.extras .device-chip {
		min-width: 0;
		max-width: 14rem;
		flex: 0 1 auto;
		padding: 0 1.125rem 0 0.875rem;
	}

	.extra-group {
		display: flex;
		flex: none;
		gap: 0.25rem;
	}

	.extras .icon-chip {
		width: 3.5rem;
		flex: none;
	}

	.extra-group .icon-chip:first-child:not(:last-child) {
		border-radius: 1.5rem 0.5rem 0.5rem 1.5rem;
	}

	.extra-group .icon-chip:last-child:not(:first-child) {
		border-radius: 0.5rem 1.5rem 1.5rem 0.5rem;
	}

	.extra-group .icon-chip.on {
		border-radius: 0.875rem;
	}

	.chip {
		display: flex;
		height: 3rem;
		max-width: 12rem;
		flex: 1;
		align-items: center;
		justify-content: center;
		gap: 0.5rem;
		border-radius: 1.5rem;
		background: rgb(var(--m3-scheme-secondary-container));
		color: rgb(var(--m3-scheme-on-secondary-container));
		font-size: 0.875rem;
		font-weight: 600;
		transition:
			border-radius var(--m3-util-easing-fast-spatial),
			background-color var(--m3-util-easing),
			color var(--m3-util-easing);
	}

	.chip :global(svg) {
		width: 1.25rem;
		height: 1.25rem;
	}

	.chip-label {
		max-width: 9rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.mini-artist.on-device {
		display: flex;
		align-items: center;
		gap: 0.25rem;
		color: rgb(var(--m3-scheme-primary));
		font-weight: 600;
	}

	.mini-artist.on-device svg {
		width: 0.875rem;
		height: 0.875rem;
		flex: none;
	}

	.chip.on {
		border-radius: 0.875rem;
		background: rgb(var(--m3-scheme-primary));
		color: rgb(var(--m3-scheme-on-primary));
	}

	.chip:global([data-pressed]) {
		border-radius: 0.75rem;
	}

	@media (hover: hover) {
		button:hover::before {
			opacity: 0.08;
		}
	}

	@media (max-height: 40rem) {
		.sheet {
			gap: 0.75rem;
		}

		.play {
			height: 4rem;
		}

		.skip {
			height: 3.25rem;
		}
	}
</style>
