<script lang="ts">
	import { artistText } from '#lib/artists.ts';
	import { activeSong, audioPlayer, curTime } from '#lib/store.ts';
	import { seekTo } from '#lib/player.ts';
	import { press } from '#lib/playerUi.ts';
	import { activeLineIndex, displayLyrics, isSynced } from '#lib/lyrics.ts';

	let { onClose, mobile = false }: { onClose: () => void; mobile?: boolean } = $props();

	const ICONS = {
		chevronDown: 'M12 15.4l-6-6L7.4 8l4.6 4.6L16.6 8L18 9.4z',
		close:
			'M6.4 19L5 17.6l5.6-5.6L5 6.4L6.4 5l5.6 5.6L17.6 5L19 6.4L13.4 12l5.6 5.6l-1.4 1.4l-5.6-5.6z',
		follow:
			'M11 22.95v-2q-3.125-.35-5.363-2.587T3.05 13h-2v-2h2q.35-3.125 2.588-5.363T11 3.05v-2h2v2q3.125.35 5.363 2.588T20.95 11h2v2h-2q-.35 3.125-2.587 5.363T13 20.95v2zM12 19q2.9 0 4.95-2.05T19 12t-2.05-4.95T12 5T7.05 7.05T5 12t2.05 4.95T12 19m0-3q-1.65 0-2.825-1.175T8 12t1.175-2.825T12 8t2.825 1.175T16 12t-1.175 2.825T12 16'
	};

	const lines = $derived(displayLyrics($activeSong.lyrics ?? [], $activeSong.duration));
	const synced = $derived(isSynced(lines));
	const active = $derived(synced ? activeLineIndex(lines, $curTime) : -1);
	const paused = $derived(!$audioPlayer.playing);

	let scroller = $state<HTMLDivElement>();
	let following = $state(true);

	function scrollToActive(behavior: ScrollBehavior) {
		if (!scroller || active < 0) return;
		const line = scroller.querySelector<HTMLElement>(`[data-line="${active}"]`);
		if (!line) return;
		const top = line.offsetTop - scroller.clientHeight * 0.35 + line.offsetHeight / 2;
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
		$activeSong.id;
		following = true;
		scroller?.scrollTo({ top: 0 });
	});

	$effect(() => {
		active;
		if (following) scrollToActive('smooth');
	});
</script>

<svelte:window
	onkeydown={(event) => {
		if (event.key === 'Escape') onClose();
	}}
/>

{#snippet icon(d: string)}
	<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" {d} /></svg>
{/snippet}

<section class={['panel', mobile && 'mobile']} aria-label="Lyrics">
	<header class="head" data-sheet-drag={mobile || undefined}>
		{#if mobile}
			<span class="sheet-handle" aria-hidden="true"></span>
		{/if}
		<div class="head-text">
			<h2 class="heading">Lyrics</h2>
			<p class="song">
				<strong>{$activeSong.title || 'Nothing playing'}</strong>
				{#if $activeSong.artist}
					· {artistText($activeSong)}
				{/if}
			</p>
		</div>
		<button
			type="button"
			use:press
			class="close focus-none"
			aria-label="Close lyrics"
			title="Close lyrics"
			onclick={onClose}
		>
			{@render icon(mobile ? ICONS.chevronDown : ICONS.close)}
		</button>
	</header>

	<div
		bind:this={scroller}
		class={['scroll', synced ? 'synced' : 'plain', active < 0 && 'before-start']}
		role="presentation"
		onwheel={stopFollowing}
		ontouchmove={stopFollowing}
		onpointerdown={(e) => e.target === e.currentTarget && stopFollowing()}
		onkeydown={(e) =>
			['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(e.key) &&
			stopFollowing()}
	>
		{#if synced}
			<ol class="lines">
				{#each lines as line, i (i)}
					{@const state = i === active ? 'current' : i < active ? 'past' : 'future'}
					<li data-line={i} class={['line', state]}>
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
							<p class="line-text">{line.text || ' '}</p>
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
			{@render icon(ICONS.follow)}
			Back to current line
		</button>
	{/if}
</section>

<style>
	.panel {
		position: relative;
		display: flex;
		min-width: 0;
		min-height: 0;
		flex-direction: column;
		overflow: hidden;
		border-radius: 1.75rem;
		background: rgb(var(--m3-scheme-surface-container));
		color: rgb(var(--m3-scheme-on-surface));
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

	@media (hover: hover) {
		button:hover::before {
			opacity: 0.08;
		}
	}

	button:global([data-pressed])::before {
		opacity: 0.12;
	}

	button:focus-visible {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: 2px;
	}

	svg {
		width: 1.25rem;
		height: 1.25rem;
	}

	.head {
		display: flex;
		flex: none;
		align-items: center;
		gap: 1rem;
		padding: 1.125rem 0.75rem 0.875rem 1.25rem;
	}

	.head-text {
		display: flex;
		min-width: 0;
		flex: 1;
		flex-direction: column;
	}

	.heading {
		margin: 0;
		font-size: 1.375rem;
		line-height: 1.75rem;
		font-weight: 700;
	}

	.song {
		overflow: hidden;
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
		line-height: 1.125rem;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.song strong {
		color: rgb(var(--m3-scheme-on-surface));
		font-weight: 600;
	}

	.close {
		width: 2.5rem;
		height: 2.5rem;
		border-radius: 1.25rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
	}

	.scroll {
		min-height: 0;
		flex: 1;
		margin: 0 0.25rem 0.5rem;
		overflow-y: auto;
		overscroll-behavior: contain;
		container-type: inline-size;
		mask-image: linear-gradient(
			to bottom,
			transparent,
			black 2rem,
			black calc(100% - 3rem),
			transparent
		);
	}

	.scroll.synced {
		padding: 2rem 1.5rem 45%;
	}

	.scroll.plain {
		padding: 1.25rem 1.5rem 3rem;
	}

	.lines {
		display: flex;
		flex-direction: column;
		gap: 0.25rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.line {
		font-size: clamp(1.5rem, 4.6cqi, 2.25rem);
		line-height: 1.25;
		font-weight: 800;
		letter-spacing: -0.01em;
		transition:
			opacity 450ms cubic-bezier(0.2, 0, 0, 1),
			color 450ms cubic-bezier(0.2, 0, 0, 1),
			scale 450ms cubic-bezier(0.2, 0, 0, 1);
		transform-origin: left center;
	}

	.line.past {
		opacity: 0.32;
		scale: 0.97;
	}

	.line.future {
		opacity: 0.5;
		scale: 0.97;
	}

	.before-start .line.future {
		opacity: 0.7;
	}

	.line.current {
		color: rgb(var(--m3-scheme-primary));
	}

	.line-btn,
	.line-text {
		display: block;
		width: calc(100% + 1.5rem);
		margin-inline: -0.75rem;
		padding: 0.375rem 0.75rem;
		border-radius: 1rem;
		text-align: left;
		overflow-wrap: anywhere;
	}

	.line-btn::before {
		transition: opacity var(--m3-util-easing);
	}

	@media (hover: hover) {
		.line-btn:hover::before {
			opacity: 0.06;
		}

		.line:hover {
			opacity: 0.85;
		}

		.line.current:hover {
			opacity: 1;
		}
	}

	.gap {
		display: inline-flex;
		height: 1.25em;
		align-items: center;
		gap: 0.3em;
	}

	.gap span {
		width: 0.32em;
		height: 0.32em;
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
		max-width: 40rem;
		font-size: clamp(1.125rem, 3cqi, 1.375rem);
		line-height: 1.6;
		font-weight: 600;
		user-select: text;
	}

	.verses p {
		overflow-wrap: anywhere;
	}

	.break {
		display: block;
		height: 1.1em;
	}

	.follow {
		position: absolute;
		bottom: 1.25rem;
		left: 50%;
		display: flex;
		height: 2.5rem;
		align-items: center;
		gap: 0.5rem;
		padding: 0 1.125rem 0 0.875rem;
		border-radius: 1.25rem;
		background: rgb(var(--m3-scheme-secondary-container));
		color: rgb(var(--m3-scheme-on-secondary-container));
		font-size: 0.875rem;
		font-weight: 600;
		white-space: nowrap;
		box-shadow: 0 2px 8px rgb(var(--m3-scheme-shadow) / 0.2);
		translate: -50% 0;
		animation: follow-in 300ms cubic-bezier(0.2, 0, 0, 1);
	}

	@keyframes follow-in {
		from {
			opacity: 0;
			translate: -50% 0.75rem;
		}
	}

	.panel.mobile {
		height: 100%;
		border-radius: 1.75rem 1.75rem 0 0;
	}

	.mobile .head {
		position: relative;
		padding: 1.5rem 0.5rem 0.75rem 1.25rem;
		cursor: grab;
		touch-action: none;
	}

	.sheet-handle {
		position: absolute;
		top: 0.5rem;
		left: 50%;
		width: 2rem;
		height: 0.25rem;
		margin-left: -1rem;
		border-radius: 0.125rem;
		background: rgb(var(--m3-scheme-on-surface-variant) / 0.4);
	}

	.mobile .close {
		width: 3rem;
		height: 3rem;
		border-radius: 1.5rem;
		transition: border-radius var(--m3-util-easing-fast-spatial);
	}

	.mobile .close svg {
		width: 1.75rem;
		height: 1.75rem;
	}

	.mobile .close:global([data-pressed]) {
		border-radius: 0.875rem;
	}

	.mobile .scroll {
		margin-bottom: 0;
	}

	.mobile .scroll.plain {
		padding-bottom: calc(3rem + env(safe-area-inset-bottom, 0px));
	}

	.mobile .line-btn {
		-webkit-tap-highlight-color: transparent;
	}

	.mobile .line-btn:active::before {
		opacity: 0.1;
	}

	.mobile .follow {
		bottom: calc(1.25rem + env(safe-area-inset-bottom, 0px));
	}
</style>
