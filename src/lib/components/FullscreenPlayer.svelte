<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { fade } from 'svelte/transition';
	import { argbFromHex } from '@ktibow/material-color-utilities-nightly';
	import {
		activeSong,
		audioPlayer,
		curTime,
		currentDuration,
		loopMode,
		queueState,
		shuffleEnabled
	} from '#lib/store.ts';
	import { artistText } from '#lib/artists.ts';
	import { next, previous, togglePlay, seekTo, toggleShuffle, toggleLoop } from '#lib/player.ts';
	import { PLAYER_ICONS as ICONS, describeQueueSource, formatTime, press } from '#lib/playerUi.ts';
	import { activeLineIndex, displayLyrics, hasLyrics, isSynced } from '#lib/lyrics.ts';
	import {
		artworkSourceColor,
		artworkVersion,
		cachedFirstArtwork,
		isGeneratedArtwork,
		resolveFirstArtwork
	} from '#lib/artwork.ts';
	import { schemeColors, themeSettings } from '#lib/theme/theme.ts';
	import Artwork from './Artwork.svelte';
	import WaveSeek from './WaveSeek.svelte';
	import VolumeControl from './VolumeControl.svelte';
	import LyricsIcon from './LyricsIcon.svelte';
	import QueuePanel from './QueuePanel.svelte';
	import { page } from '$app/state';

	let { onClose }: { onClose: () => void } = $props();

	const IDLE_DELAY = 3000;
	const NOTE =
		'M12 5v8.55c-.94-.54-2.1-.75-3.33-.32c-1.34.48-2.37 1.67-2.61 3.07a4.007 4.007 0 0 0 4.59 4.65c1.96-.31 3.35-2.11 3.35-4.1V7h2c1.1 0 2-.9 2-2s-.9-2-2-2h-2c-1.1 0-2 .9-2 2';
	const FOLLOW =
		'M11 22.95v-2q-3.125-.35-5.363-2.587T3.05 13h-2v-2h2q.35-3.125 2.588-5.363T11 3.05v-2h2v2q3.125.35 5.363 2.588T20.95 11h2v2h-2q-.35 3.125-2.587 5.363T13 20.95v2zM12 19q2.9 0 4.95-2.05T19 12t-2.05-4.95T12 5T7.05 7.05T5 12t2.05 4.95T12 19m0-3q-1.65 0-2.825-1.175T8 12t1.175-2.825T12 8t2.825 1.175T16 12t-1.175 2.825T12 16';

	let root = $state<HTMLDivElement>();
	let scroller = $state<HTMLDivElement>();
	let panel = $state<'lyrics' | 'queue' | null>('lyrics');
	let nowHeight = $state(0);
	let nowEl = $state<HTMLElement>();

	async function setPanel(next: 'lyrics' | 'queue' | null) {
		const before = nowEl?.getBoundingClientRect();
		panel = next;
		await tick();
		if (!before || !nowEl) return;
		const after = nowEl.getBoundingClientRect();
		const dx = before.left - after.left;
		const dy = before.top - after.top;
		if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
		nowEl.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], {
			duration: 550,
			easing: 'cubic-bezier(0.2, 0, 0, 1)'
		});
	}
	let following = $state(true);
	let idle = $state(false);
	let artUrl = $state<string | null>(null);
	let seedColor = $state<number | null>(null);
	let enteredNative = false;
	let nativeSince = 0;
	let idleTimer: ReturnType<typeof setTimeout> | undefined;

	const song = $derived($activeSong);
	const hasSong = $derived(Boolean(song?.id));
	const progress = $derived($curTime ?? 0);
	const duration = $derived($currentDuration || song?.duration || 0);
	const knownDuration = $derived(Number.isFinite(duration) && duration > 0);
	const paused = $derived(!$audioPlayer.playing);
	const playingFrom = $derived(describeQueueSource($queueState.source, song));

	const title = $derived(
		song?.title?.trim() || song?.fileName?.replace(/\.[^./\\]+$/, '').trim() || 'Unknown track'
	);
	const artist = $derived((song && artistText(song)) || 'Unknown artist');
	const details = $derived(
		[song?.album?.trim(), song?.year && song.year > 0 ? String(song.year) : '']
			.filter(Boolean)
			.join(' · ')
	);

	const lyricsAvailable = $derived(hasSong && hasLyrics(song));
	const showLyrics = $derived(lyricsAvailable && panel === 'lyrics');
	const showQueue = $derived(hasSong && panel === 'queue');
	const showPanel = $derived(showLyrics || showQueue);
	const lines = $derived(displayLyrics(song?.lyrics ?? [], song?.duration));
	const synced = $derived(isSynced(lines));
	const active = $derived(synced ? activeLineIndex(lines, progress) : -1);

	const palette = $derived(
		schemeColors(seedColor ?? argbFromHex($themeSettings.sourceColor), true)
	);
	const paletteStyle = $derived(
		Object.entries(palette)
			.map(([name, value]) => `${name}: ${value}`)
			.join('; ')
	);

	$effect(() => {
		const image = song?.image;
		$artworkVersion;
		if (image instanceof Blob) {
			const objectUrl = URL.createObjectURL(image);
			artUrl = objectUrl;
			return () => URL.revokeObjectURL(objectUrl);
		}
		if (!image || isGeneratedArtwork(image)) {
			artUrl = null;
			return;
		}
		const cached = cachedFirstArtwork([image]);
		if (cached !== undefined) {
			artUrl = cached;
			return;
		}
		let cancelled = false;
		resolveFirstArtwork([image]).then((url) => {
			if (!cancelled) artUrl = url;
		});
		return () => {
			cancelled = true;
		};
	});

	$effect(() => {
		const url = artUrl;
		if (!url) {
			seedColor = null;
			return;
		}
		let cancelled = false;
		artworkSourceColor(url).then((color) => {
			if (!cancelled) seedColor = color;
		});
		return () => {
			cancelled = true;
		};
	});

	function scrollToActive(behavior: ScrollBehavior) {
		if (!scroller || active < 0) return;
		const line = scroller.querySelector<HTMLElement>(`[data-line="${active}"]`);
		if (!line) return;
		const top = line.offsetTop - scroller.clientHeight * 0.4 + line.offsetHeight / 2;
		scroller.scrollTo({ top: Math.max(0, top), behavior });
	}

	function stopFollowing() {
		if (synced) following = false;
	}

	function resumeFollowing() {
		following = true;
		scrollToActive('smooth');
	}

	function seekLine(time: number) {
		seekTo(time);
		following = true;
	}

	$effect(() => {
		song?.id;
		following = true;
		scroller?.scrollTo({ top: 0 });
	});

	$effect(() => {
		active;
		scroller;
		if (following) scrollToActive('smooth');
	});

	const APP_HIDDEN_CLASS = 'fullscreen-player-open';

	function hideApp(hidden: boolean) {
		document.documentElement.classList.toggle(APP_HIDDEN_CLASS, hidden);
	}

	$effect(() => {
		const base = palette['--m3-scheme-surface-container-lowest'];
		const html = document.documentElement;
		if (base) html.style.setProperty('--fullscreen-player-base', base);
		return () => html.style.removeProperty('--fullscreen-player-base');
	});

	const INTERACTIVE =
		'button, a, input, select, textarea, label, [role="slider"], [role="button"], .seek, .queue';

	function rest() {
		clearTimeout(idleTimer);
		idle = true;
	}

	function handlePointerDown(event: PointerEvent) {
		const target = event.target as Element | null;
		if (event.button === 0 && !target?.closest(INTERACTIVE)) rest();
		else wake();
	}

	function wake() {
		idle = false;
		clearTimeout(idleTimer);
		idleTimer = setTimeout(() => (idle = true), IDLE_DELAY);
	}

	const openedAt = page.url.pathname;

	$effect(() => {
		if (page.url.pathname !== openedAt) close();
	});

	function close() {
		if (enteredNative && document.fullscreenElement) {
			enteredNative = false;
			document.exitFullscreen().catch(() => {});
		}
		onClose();
	}

	onMount(() => {
		root?.focus({ preventScroll: true });
		wake();

		const onFullscreenChange = () => {
			if (document.fullscreenElement) {
				nativeSince = performance.now();
				return;
			}
			if (!enteredNative) return;
			enteredNative = false;
			if (performance.now() - nativeSince > 500) onClose();
		};
		document.addEventListener('fullscreenchange', onFullscreenChange);

		if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
			document.documentElement
				.requestFullscreen({ navigationUI: 'hide' })
				.then(() => (enteredNative = true))
				.catch(() => {});
		}

		return () => {
			hideApp(false);
			clearTimeout(idleTimer);
			document.removeEventListener('fullscreenchange', onFullscreenChange);
			if (enteredNative && document.fullscreenElement) {
				document.exitFullscreen().catch(() => {});
			}
		};
	});
</script>

<svelte:window
	onkeydowncapture={(event) => {
		if (event.key === 'Escape') {
			event.stopImmediatePropagation();
			close();
		}
	}}
/>

{#snippet icon(d: string)}
	<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" {d} /></svg>
{/snippet}

<div
	bind:this={root}
	class={['fullscreen', idle && 'idle', paused && 'paused']}
	style={paletteStyle}
	role="dialog"
	aria-modal="true"
	aria-label="Full screen player"
	tabindex="-1"
	onpointermove={wake}
	onpointerdown={handlePointerDown}
	onkeydown={wake}
	transition:fade={{ duration: 280 }}
	onintroend={() => hideApp(true)}
	onoutrostart={() => hideApp(false)}
>
	<div class="backdrop" aria-hidden="true">
		<span class="blob b1"></span>
		<span class="blob b2"></span>
		<span class="blob b3"></span>
		{#key artUrl}
			{#if artUrl}
				<div class="art-glow" transition:fade={{ duration: 1200 }}>
					<img src={artUrl} alt="" class="glow g1" draggable="false" />
					<img src={artUrl} alt="" class="glow g2" draggable="false" />
				</div>
			{/if}
		{/key}
		<div class="veil"></div>
		<div class="grain"></div>
	</div>

	<header class="chrome">
		<div class="source">
			<span class="eyebrow">{playingFrom.eyebrow}</span>
			{#if playingFrom.name}
				<span class="source-name">{playingFrom.name}</span>
			{/if}
		</div>
		<div class="chrome-actions">
			<VolumeControl />
			{#if lyricsAvailable}
				<button
					type="button"
					use:press
					class={['icon-btn focus-none', showLyrics && 'on']}
					aria-label={showLyrics ? 'Hide lyrics' : 'Show lyrics'}
					aria-pressed={showLyrics}
					title={showLyrics ? 'Hide lyrics' : 'Show lyrics'}
					onclick={() => setPanel(showLyrics ? null : 'lyrics')}
				>
					<LyricsIcon size={20} />
				</button>
			{/if}
			{#if hasSong}
				<button
					type="button"
					use:press
					class={['icon-btn focus-none', showQueue && 'on']}
					aria-label={showQueue ? 'Hide queue' : 'Show queue'}
					aria-pressed={showQueue}
					title={showQueue ? 'Hide queue' : 'Show queue'}
					onclick={() => setPanel(showQueue ? null : 'queue')}
				>
					{@render icon(ICONS.queue)}
				</button>
			{/if}
			<button
				type="button"
				use:press
				class="icon-btn exit focus-none"
				aria-label="Exit full screen"
				title="Exit full screen (Esc)"
				onclick={close}
			>
				{@render icon(ICONS.fullscreenExit)}
			</button>
		</div>
	</header>

	{#if !hasSong}
		<div class="empty" in:fade={{ duration: 300 }}>
			<span class="empty-icon">{@render icon(NOTE)}</span>
			<p class="empty-title">Nothing playing</p>
			<p class="empty-body">Pick a track from your library and it'll show up here.</p>
			<button type="button" use:press class="tonal focus-none" onclick={close}>
				Back to library
			</button>
		</div>
	{:else}
		<main class={['stage', showPanel ? 'with-panel' : 'solo', showQueue && 'with-queue']}>
			{#if showQueue}
				<section
					class="queue"
					aria-label="Queue"
					style:--now-height={nowHeight ? `${nowHeight}px` : undefined}
					in:fade={{ duration: 400 }}
				>
					<QueuePanel immersive onClose={() => setPanel(null)} />
				</section>
			{:else if showLyrics}
				<section class="lyrics" aria-label="Lyrics" in:fade={{ duration: 400 }}>
					<div
						bind:this={scroller}
						class={['scroll', synced ? 'synced' : 'plain', !following && 'free']}
						role="presentation"
						onwheel={stopFollowing}
						ontouchmove={stopFollowing}
						onkeydown={(e) =>
							['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(e.key) &&
							stopFollowing()}
					>
						{#if synced}
							<ol class="lines">
								{#each lines as line, i (i)}
									{@const distance =
										active < 0 ? Math.min(i, 4) : Math.min(Math.abs(i - active), 4)}
									<li
										data-line={i}
										class={['line', i === active ? 'current' : i < active ? 'past' : 'future']}
										style:--d={distance}
									>
										{#if line.time !== undefined}
											<button
												type="button"
												class="line-btn focus-none"
												aria-current={i === active ? 'true' : undefined}
												onclick={() => seekLine(line.time!)}
											>
												{#if line.text.trim()}
													{line.text}
												{:else}
													<span
														class={['gap', i === active && !paused && 'live']}
														aria-label="Instrumental"
													>
														<span></span><span></span><span></span>
													</span>
												{/if}
											</button>
										{:else}
											<p class="line-text">{line.text || ' '}</p>
										{/if}
									</li>
								{/each}
							</ol>
						{:else}
							<div class="verses">
								{#each lines as line, i (i)}
									{#if line.text.trim()}
										<p>{line.text}</p>
									{:else}
										<span class="break" aria-hidden="true"></span>
									{/if}
								{/each}
							</div>
						{/if}
					</div>
					{#if synced && !following && active >= 0}
						<button type="button" use:press class="follow focus-none" onclick={resumeFollowing}>
							{@render icon(FOLLOW)}
							Back to current line
						</button>
					{/if}
				</section>
			{/if}

			<section class="now" aria-label="Now playing" bind:this={nowEl} bind:offsetHeight={nowHeight}>
				<div class="art-wrap">
					{#key song.id}
						<div class="art-frame" in:fade={{ duration: 450 }}>
							<Artwork
								path={song.image}
								label={song.album || song.title || title}
								alt={song.album ? `${song.album} cover` : `${title} artwork`}
								lazy={false}
								class="art"
							/>
						</div>
					{/key}
				</div>

				<div class="info">
					{#key song.id}
						<div class="info-text" in:fade={{ duration: 450 }}>
							<h2 class="title" {title}>{title}</h2>
							<p class="artist" title={artist}>{artist}</p>
							{#if details}
								<p class="details" title={details}>{details}</p>
							{/if}
						</div>
					{/key}
				</div>

				<div class="seek">
					<WaveSeek
						value={progress}
						max={knownDuration ? duration : 0}
						playing={!paused}
						onseek={seekTo}
					/>
					<div class="times">
						<span>{formatTime(progress)}</span>
						<span>{knownDuration ? formatTime(duration) : '–:––'}</span>
					</div>
				</div>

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
						<button
							type="button"
							use:press
							class="skip next focus-none"
							aria-label="Next"
							title="Next"
							onclick={next}
						>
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
			</section>
		</main>
	{/if}
</div>

<style>
	:global(html.fullscreen-player-open) {
		background: rgb(var(--fullscreen-player-base, 0 0 0));
	}

	:global(html.fullscreen-player-open body) {
		visibility: hidden;
	}

	:global(html.fullscreen-player-open body > .track-menu),
	:global(html.fullscreen-player-open [data-snackbars]) {
		visibility: visible;
	}

	.fullscreen {
		visibility: visible;
		--fade: 900ms cubic-bezier(0.2, 0, 0, 1);
		position: fixed;
		inset: 0;
		z-index: 100;
		display: flex;
		flex-direction: column;
		overflow: hidden;
		isolation: isolate;
		background: rgb(var(--m3-scheme-surface-container-lowest));
		color: rgb(var(--m3-scheme-on-surface));
		color-scheme: dark;
		outline: none;
		transition:
			background-color var(--fade),
			color var(--fade);
	}

	.fullscreen.idle {
		cursor: none;
	}

	.backdrop {
		position: absolute;
		inset: 0;
		z-index: -1;
		overflow: hidden;
		pointer-events: none;
	}

	.blob {
		position: absolute;
		width: 80vmax;
		height: 80vmax;
		border-radius: 50%;
		opacity: 0.55;
		transition: background-color var(--fade);
		animation: drift 26s ease-in-out infinite alternate;
		will-change: transform;
	}

	.b1 {
		top: -35vmax;
		left: -25vmax;
		background: radial-gradient(
			closest-side,
			rgb(var(--m3-scheme-primary) / 0.7),
			rgb(var(--m3-scheme-primary) / 0)
		);
		--tx: 18vmax;
		--ty: 12vmax;
	}

	.b2 {
		right: -30vmax;
		bottom: -40vmax;
		background: radial-gradient(
			closest-side,
			rgb(var(--m3-scheme-tertiary) / 0.6),
			rgb(var(--m3-scheme-tertiary) / 0)
		);
		--tx: -16vmax;
		--ty: -14vmax;
		animation-duration: 32s;
		animation-delay: -9s;
	}

	.b3 {
		top: 10vmax;
		left: 30vmax;
		width: 60vmax;
		height: 60vmax;
		background: radial-gradient(
			closest-side,
			rgb(var(--m3-scheme-secondary-container) / 0.8),
			rgb(var(--m3-scheme-secondary-container) / 0)
		);
		--tx: -20vmax;
		--ty: 10vmax;
		animation-duration: 38s;
		animation-delay: -18s;
	}

	@keyframes drift {
		0% {
			transform: translate3d(0, 0, 0) scale(1);
		}
		50% {
			transform: translate3d(calc(var(--tx) * 0.6), calc(var(--ty) * -0.4), 0) scale(1.15);
		}
		100% {
			transform: translate3d(var(--tx), var(--ty), 0) scale(0.92);
		}
	}

	.art-glow {
		position: absolute;
		inset: 0;
	}

	.glow {
		position: absolute;
		top: 50%;
		left: 50%;
		width: 120vmax;
		height: 120vmax;
		margin: -60vmax 0 0 -60vmax;
		object-fit: cover;
		filter: blur(90px) saturate(1.8);
		opacity: 0.6;
		will-change: transform;
		user-select: none;
	}

	.g1 {
		animation: spin 90s linear infinite;
	}

	.g2 {
		opacity: 0.35;
		mix-blend-mode: screen;
		animation: spin-back 70s linear infinite;
	}

	@keyframes spin {
		from {
			transform: translate3d(-12vmax, -8vmax, 0) rotate(0deg) scale(1.1);
		}
		to {
			transform: translate3d(-12vmax, -8vmax, 0) rotate(360deg) scale(1.1);
		}
	}

	@keyframes spin-back {
		from {
			transform: translate3d(14vmax, 10vmax, 0) rotate(360deg) scale(0.85);
		}
		to {
			transform: translate3d(14vmax, 10vmax, 0) rotate(0deg) scale(0.85);
		}
	}

	.paused .blob,
	.paused .glow {
		animation-play-state: paused;
	}

	.veil {
		position: absolute;
		inset: 0;
		background:
			radial-gradient(
				ellipse at 70% 50%,
				rgb(var(--m3-scheme-surface-container-lowest) / 0) 0%,
				rgb(var(--m3-scheme-surface-container-lowest) / 0.35) 100%
			),
			linear-gradient(
				to bottom,
				rgb(var(--m3-scheme-surface-container-lowest) / 0.45),
				rgb(var(--m3-scheme-surface-container-lowest) / 0.1) 30%,
				rgb(var(--m3-scheme-surface-container-lowest) / 0.25)
			);
		transition: background var(--fade);
	}

	.grain {
		position: absolute;
		inset: 0;
		opacity: 0.1;
		mix-blend-mode: overlay;
		background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0.5 0 0 0 0 0.5 0 0 0 0 0.5 0 0 0 1 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
	}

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

	.idle button {
		cursor: none;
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

	.chrome {
		display: flex;
		flex: none;
		align-items: center;
		justify-content: space-between;
		gap: 1.5rem;
		padding: 1.5rem 1.75rem 0 2.5rem;
		transition:
			opacity 400ms cubic-bezier(0.2, 0, 0, 1),
			translate 400ms cubic-bezier(0.2, 0, 0, 1);
	}

	.idle .chrome:not(:hover):not(:focus-within) {
		opacity: 0;
		translate: 0 -0.5rem;
	}

	.source {
		display: flex;
		min-width: 0;
		flex-direction: column;
	}

	.eyebrow {
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.75rem;
		line-height: 1rem;
		font-weight: 600;
		letter-spacing: 0.06em;
		text-transform: uppercase;
	}

	.source-name {
		overflow: hidden;
		font-size: 1rem;
		line-height: 1.5rem;
		font-weight: 700;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.chrome-actions {
		display: flex;
		flex: none;
		align-items: center;
		gap: 0.5rem;
		padding: 0.25rem 0.25rem 0.25rem 0.5rem;
		border-radius: 1.75rem;
		background: rgb(var(--m3-scheme-surface-container-high) / 0.88);
		box-shadow:
			inset 0 0 0 1px rgb(var(--m3-scheme-outline-variant) / 0.4),
			0 0.5rem 1.5rem -0.5rem rgb(0 0 0 / 0.45);
		backdrop-filter: blur(24px) saturate(1.4);
		transition:
			background-color var(--fade),
			box-shadow var(--fade);
	}

	.icon-btn {
		width: 3rem;
		height: 3rem;
		border-radius: 1.5rem;
		color: rgb(var(--m3-scheme-on-surface));
		transition:
			border-radius var(--m3-util-easing-fast-spatial),
			background-color var(--m3-util-easing),
			color var(--m3-util-easing);
	}

	.icon-btn :global(svg) {
		width: 1.25rem;
		height: 1.25rem;
	}

	.icon-btn.on {
		background: rgb(var(--m3-scheme-primary));
		color: rgb(var(--m3-scheme-on-primary));
	}

	.icon-btn.exit {
		background: rgb(var(--m3-scheme-secondary-container));
		color: rgb(var(--m3-scheme-on-secondary-container));
	}

	.icon-btn:global([data-pressed]) {
		border-radius: 0.625rem;
	}

	.stage {
		--art: min(34vw, 100dvh - 29.5rem, 34rem);
		display: grid;
		min-height: 0;
		flex: 1;
		align-items: center;
		padding: 0 2.5rem 4rem;
	}

	.stage.with-panel {
		grid-template-columns: minmax(0, 1.15fr) minmax(0, 1fr);
		gap: clamp(2rem, 5vw, 6rem);
	}

	.stage.with-queue {
		grid-template-columns: minmax(0, 56rem) auto;
		justify-content: center;
	}

	.stage.solo {
		--art: min(60vw, 100dvh - 29.5rem, 38rem);
		justify-items: center;
	}

	.now {
		display: flex;
		width: var(--art);
		min-width: 18rem;
		flex-direction: column;
		align-items: stretch;
		gap: 1.25rem;
		justify-self: center;
	}

	.art-wrap {
		display: grid;
		aspect-ratio: 1;
		width: 100%;
		transition: scale var(--m3-util-easing-slow-spatial);
	}

	.paused .art-wrap {
		scale: 0.92;
	}

	.art-frame {
		grid-area: 1 / 1;
	}

	.art-frame :global(.art) {
		width: 100%;
		height: 100%;
		overflow: hidden;
		border-radius: 2rem;
		box-shadow:
			0 1.5rem 4rem -1rem rgb(0 0 0 / 0.55),
			0 0 0 1px rgb(var(--m3-scheme-outline-variant) / 0.25);
	}

	.info {
		display: grid;
		min-width: 0;
	}

	.info-text {
		display: flex;
		min-width: 0;
		flex-direction: column;
		gap: 0.125rem;
		grid-area: 1 / 1;
	}

	.title,
	.artist,
	.details {
		overflow: hidden;
		margin: 0;
		padding-inline: 0.15em;
		margin-inline: -0.15em;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.title {
		display: -webkit-box;
		color: rgb(var(--m3-scheme-primary));
		font-size: clamp(1.5rem, 2.4vw, 2.25rem);
		line-height: 1.2;
		white-space: normal;
		overflow-wrap: anywhere;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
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
		transition: color var(--fade);
	}

	.artist {
		color: rgb(var(--m3-scheme-on-surface));
		font-size: clamp(1.05rem, 1.4vw, 1.375rem);
		line-height: 1.35;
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

	.details {
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.875rem;
		line-height: 1.25rem;
		font-weight: 500;
	}

	.seek {
		margin-top: -0.25rem;
	}

	.times {
		display: flex;
		justify-content: space-between;
		margin-top: 0.25rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.75rem;
		line-height: 1rem;
		font-weight: 500;
		font-variant-numeric: tabular-nums;
		letter-spacing: 0.02em;
	}

	.controls {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
	}

	.toggle {
		width: 3rem;
		height: 3rem;
		border-radius: 1.5rem;
		background: rgb(var(--m3-scheme-surface-container-high) / 0.88);
		color: rgb(var(--m3-scheme-on-surface));
		box-shadow:
			inset 0 0 0 1px rgb(var(--m3-scheme-outline-variant) / 0.4),
			0 0.375rem 1rem -0.375rem rgb(0 0 0 / 0.45);
		backdrop-filter: blur(24px) saturate(1.4);
		transition:
			border-radius var(--m3-util-easing-fast-spatial),
			background-color var(--m3-util-easing),
			box-shadow var(--m3-util-easing),
			color var(--m3-util-easing);
	}

	.toggle :global(svg) {
		width: 1.375rem;
		height: 1.375rem;
	}

	.toggle.on {
		border-radius: 0.875rem;
		background: rgb(var(--m3-scheme-primary));
		color: rgb(var(--m3-scheme-on-primary));
		box-shadow: 0 0.375rem 1rem -0.375rem rgb(0 0 0 / 0.45);
	}

	.toggle:global([data-pressed]) {
		border-radius: 0.625rem;
	}

	.group {
		display: flex;
		min-width: 0;
		flex: 1;
		max-width: 17rem;
		align-items: center;
		gap: 0.25rem;
	}

	.skip,
	.play {
		min-width: 0;
		transition:
			flex-grow var(--m3-util-easing-fast-spatial),
			border-radius var(--m3-util-easing-spatial),
			background-color var(--fade),
			color var(--fade);
	}

	.skip {
		flex: 1 1 0;
		height: 3.5rem;
		background: rgb(var(--m3-scheme-secondary-container));
		color: rgb(var(--m3-scheme-on-secondary-container));
		box-shadow:
			inset 0 0 0 1px rgb(var(--m3-scheme-on-secondary-container) / 0.12),
			0 0.375rem 1rem -0.375rem rgb(0 0 0 / 0.5);
	}

	.prev {
		border-radius: 1.75rem 0.625rem 0.625rem 1.75rem;
	}

	.next {
		border-radius: 0.625rem 1.75rem 1.75rem 0.625rem;
	}

	.skip:hover {
		border-radius: 1.75rem;
	}

	.skip:global([data-pressed]) {
		flex-grow: 1.45;
		border-radius: 1.75rem;
	}

	.play {
		flex: 1.6 1 0;
		height: 4.25rem;
		border-radius: 2.125rem;
		background: rgb(var(--m3-scheme-primary));
		color: rgb(var(--m3-scheme-on-primary));
		box-shadow: 0 0.5rem 1.25rem -0.375rem rgb(0 0 0 / 0.5);
	}

	.play.playing {
		border-radius: 1.25rem;
	}

	.play:global([data-pressed]) {
		flex-grow: 2.1;
		border-radius: 0.875rem;
	}

	.play :global(svg) {
		width: 2rem;
		height: 2rem;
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

	.lyrics {
		position: relative;
		height: 100%;
		min-height: 0;
	}

	.queue {
		display: flex;
		height: 100%;
		min-height: 0;
		align-items: center;
	}

	.queue :global(.panel) {
		width: min(100% + 0.25rem, 56rem);
		height: min(100%, var(--now-height, 100%));
		margin-left: -0.25rem;
	}

	.scroll {
		height: 100%;
		overflow-y: auto;
		overscroll-behavior: contain;
		scrollbar-width: none;
		container-type: inline-size;
		mask-image: linear-gradient(to bottom, transparent, black 12%, black 78%, transparent);
	}

	.scroll::-webkit-scrollbar {
		display: none;
	}

	.scroll.synced {
		padding: 14vh 0.5rem 55vh;
	}

	.scroll.plain {
		padding: 4rem 0.5rem 6rem;
	}

	.lines {
		display: flex;
		flex-direction: column;
		gap: 0.375rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.line {
		font-size: clamp(1.75rem, 5.4cqi, 3rem);
		line-height: 1.2;
		font-weight: 800;
		letter-spacing: -0.015em;
		filter: blur(calc(var(--d) * 0.6px));
		transform-origin: left center;
		transition:
			opacity 500ms cubic-bezier(0.2, 0, 0, 1),
			color 500ms cubic-bezier(0.2, 0, 0, 1),
			scale 500ms cubic-bezier(0.2, 0, 0, 1),
			filter 500ms cubic-bezier(0.2, 0, 0, 1);
	}

	.line.past {
		opacity: 0.3;
		scale: 0.96;
	}

	.line.future {
		opacity: 0.45;
		scale: 0.96;
	}

	.line.current {
		color: rgb(var(--m3-scheme-on-surface));
		text-shadow: 0 0 2.5rem rgb(var(--m3-scheme-primary) / 0.45);
	}

	.scroll.free .line,
	.scroll:hover .line {
		filter: none;
	}

	.line-btn,
	.line-text {
		display: block;
		width: calc(100% + 2rem);
		margin: 0 0 0 -1rem;
		padding: 0.5rem 1rem;
		border-radius: 1.25rem;
		text-align: left;
		overflow-wrap: anywhere;
	}

	.line-btn:hover::before {
		opacity: 0.06;
	}

	.line:hover {
		opacity: 0.85;
	}

	.line.current:hover {
		opacity: 1;
	}

	.gap {
		display: inline-flex;
		height: 1.2em;
		align-items: center;
		gap: 0.3em;
	}

	.gap span {
		width: 0.3em;
		height: 0.3em;
		border-radius: 50%;
		background: currentColor;
	}

	.gap.live span {
		animation: breathe 1.4s ease-in-out infinite;
	}

	.gap.live span:nth-child(2) {
		animation-delay: 0.2s;
	}

	.gap.live span:nth-child(3) {
		animation-delay: 0.4s;
	}

	@keyframes breathe {
		0%,
		100% {
			opacity: 0.35;
			scale: 0.75;
		}
		50% {
			opacity: 1;
			scale: 1.1;
		}
	}

	.verses {
		max-width: 46rem;
		font-size: clamp(1.375rem, 4cqi, 2rem);
		line-height: 1.45;
		font-weight: 750;
		letter-spacing: -0.01em;
		user-select: text;
	}

	.verses p {
		margin: 0;
		overflow-wrap: anywhere;
	}

	.break {
		display: block;
		height: 1.1em;
	}

	.follow {
		position: absolute;
		bottom: 1.5rem;
		left: 50%;
		display: flex;
		height: 2.75rem;
		align-items: center;
		gap: 0.5rem;
		padding: 0 1.25rem 0 1rem;
		border-radius: 1.375rem;
		background: rgb(var(--m3-scheme-secondary-container));
		color: rgb(var(--m3-scheme-on-secondary-container));
		font-size: 0.875rem;
		font-weight: 600;
		white-space: nowrap;
		box-shadow: 0 4px 16px rgb(0 0 0 / 0.3);
		translate: -50% 0;
		animation: follow-in 300ms cubic-bezier(0.2, 0, 0, 1);
	}

	.follow :global(svg) {
		width: 1.25rem;
		height: 1.25rem;
	}

	@keyframes follow-in {
		from {
			opacity: 0;
			translate: -50% 0.75rem;
		}
	}

	.empty {
		display: flex;
		flex: 1;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 0.75rem;
		padding: 2rem;
		text-align: center;
	}

	.empty-icon {
		display: grid;
		width: 7rem;
		height: 7rem;
		margin-bottom: 0.75rem;
		place-items: center;
		border-radius: 2.25rem;
		background: rgb(var(--m3-scheme-primary-container));
		color: rgb(var(--m3-scheme-on-primary-container));
	}

	.empty-icon :global(svg) {
		width: 3rem;
		height: 3rem;
	}

	.empty-title {
		margin: 0;
		font-size: 2rem;
		line-height: 2.5rem;
		font-weight: 800;
	}

	.empty-body {
		margin: 0;
		max-width: 24rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 1rem;
		line-height: 1.5rem;
	}

	.tonal {
		height: 3rem;
		margin-top: 0.75rem;
		padding: 0 1.5rem;
		border-radius: 1.5rem;
		background: rgb(var(--m3-scheme-secondary-container));
		color: rgb(var(--m3-scheme-on-secondary-container));
		font-size: 0.875rem;
		font-weight: 600;
		transition: border-radius var(--m3-util-easing-fast-spatial);
	}

	.tonal:global([data-pressed]) {
		border-radius: 0.75rem;
	}

	@media (max-width: 56rem) {
		.stage.with-panel {
			grid-template-columns: minmax(0, 1fr);
		}

		.with-panel .lyrics,
		.with-panel .queue {
			display: none;
		}
	}
</style>
