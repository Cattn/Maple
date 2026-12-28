<script lang="ts">
	import { formatTime } from '#lib/playerUi.ts';

	let {
		value,
		max,
		playing,
		onseek
	}: { value: number; max: number; playing: boolean; onseek?: (time: number) => void } = $props();

	const WAVE_HEIGHT = 20;
	const STROKE = 4;
	const GAP = 6;
	const AMPLITUDE = 3;
	const WAVELENGTH = 36;
	const PERIOD = 400 * Math.PI;
	const START = STROKE / 2;

	let trackEl = $state<HTMLDivElement | null>(null);
	let width = $state(0);
	let dragging = $state(false);

	const known = $derived(max > 0 && Number.isFinite(max));
	const seekable = $derived(known && !!onseek);
	const fraction = $derived(known ? Math.min(1, Math.max(0, value / max)) : 0);

	const thumbX = $derived(
		Math.min(Math.max(fraction * width, STROKE / 2), Math.max(width - STROKE / 2, STROKE / 2))
	);

	const waveEnd = $derived(thumbX - GAP);
	const wavePath = $derived.by(() => {
		if (width <= 0) return '';
		const k = (Math.PI * 2) / WAVELENGTH;
		let d = '';
		for (let x = 0; x <= width + WAVELENGTH; x += 2) {
			d += `${d ? 'L' : 'M'}${x} ${(WAVE_HEIGHT / 2 + AMPLITUDE * Math.sin(x * k)).toFixed(2)}`;
		}
		return d;
	});

	function capDelay(x: number) {
		const turns = 0.25 - x / WAVELENGTH;
		return (Math.floor(turns) - turns) * PERIOD;
	}

	function seekFromPointer(event: PointerEvent) {
		if (!trackEl || !seekable) return;
		const rect = trackEl.getBoundingClientRect();
		const pct = rect.width ? Math.min(Math.max((event.clientX - rect.left) / rect.width, 0), 1) : 0;
		onseek?.(pct * max);
	}

	function handleDown(event: PointerEvent) {
		if (!seekable || event.button !== 0) return;
		event.stopPropagation();
		dragging = true;
		(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
		seekFromPointer(event);
	}

	function handleMove(event: PointerEvent) {
		if (!dragging) return;
		event.stopPropagation();
		seekFromPointer(event);
	}

	function handleUp(event: PointerEvent) {
		if (!dragging) return;
		event.stopPropagation();
		dragging = false;
		try {
			(event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId);
		} catch {}
	}
</script>

<div
	class={['seek', playing && 'playing', dragging && 'dragging', !seekable && 'disabled']}
	role="presentation"
	onpointerdown={handleDown}
	onpointermove={handleMove}
	onpointerup={handleUp}
	onpointercancel={handleUp}
>
	<div class="inner" bind:this={trackEl} bind:clientWidth={width}>
		<input
			type="range"
			class="focus-none"
			aria-label="Seek"
			aria-valuetext={`${formatTime(value)} of ${formatTime(max)}`}
			min={0}
			max={known ? max : 0}
			step={1}
			value={Math.round(value)}
			disabled={!seekable}
			oninput={(e) => onseek?.(Number(e.currentTarget.value))}
		/>
		<div
			class={['wave', waveEnd <= START && 'empty']}
			style:--wave-length="{WAVELENGTH}px"
			style:--wave-height="{AMPLITUDE}px"
			style:--wave-period="{PERIOD}ms"
			aria-hidden="true"
		>
			<div class="played" style:left="{START}px" style:width="{Math.max(0, waveEnd - START)}px">
				<svg
					style:left="{-WAVELENGTH - START}px"
					width={width + WAVELENGTH}
					height={WAVE_HEIGHT}
				>
					<path d={wavePath} />
				</svg>
			</div>
			<span class="cap" style:left="0px" style:animation-delay="{capDelay(START)}ms"></span>
			<span
				class="cap"
				style:left="{Math.max(0, waveEnd - START)}px"
				style:animation-delay="{capDelay(waveEnd)}ms"
			></span>
		</div>
		{#if thumbX + GAP < width - STROKE}
			<span class="rest" style:left="{fraction > 0 ? thumbX + GAP : 0}px" aria-hidden="true"></span>
		{/if}
		<span class="stop" aria-hidden="true"></span>
		<span class="thumb" style:left="{thumbX}px" aria-hidden="true"></span>
	</div>
</div>

<style>
	.seek {
		padding-block: var(--seek-pad, 0px);
		cursor: pointer;
		touch-action: none;
		-webkit-tap-highlight-color: transparent;
	}

	.seek.disabled {
		cursor: default;
	}

	.inner {
		position: relative;
		height: 1.25rem;
		contain: layout size style;
	}

	input {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		margin: 0;
		opacity: 0;
		pointer-events: none;
	}

	@property --wave-amplitude {
		syntax: '<number>';
		inherits: true;
		initial-value: 0.001;
	}

	.wave {
		--wave-amplitude: 0.001;
		position: absolute;
		inset: 0;
		pointer-events: none;
		transition: --wave-amplitude 645ms cubic-bezier(0.2, 0.92, 0.4, 1);
	}

	.playing .wave {
		--wave-amplitude: 1;
	}

	@starting-style {
		.playing .wave {
			--wave-amplitude: 0.001;
		}
	}

	.wave.empty {
		opacity: 0;
	}

	.played {
		position: absolute;
		top: 0;
		height: 20px;
		overflow: hidden;
		contain: strict;
	}

	.played svg {
		position: absolute;
		top: 0;
		max-width: none;
		overflow: visible;
		will-change: transform;
		animation: wave-travel var(--wave-period) linear infinite paused;
	}

	.played path {
		fill: none;
		stroke: rgb(var(--m3-scheme-primary));
		stroke-width: 4px;
		stroke-linecap: round;
		stroke-linejoin: round;
		vector-effect: non-scaling-stroke;
		transform: scaleY(var(--wave-amplitude));
		transform-origin: 0 10px;
	}

	.cap {
		position: absolute;
		top: 8px;
		width: 4px;
		height: 4px;
		border-radius: 50%;
		background: rgb(var(--m3-scheme-primary));
		will-change: transform;
		animation: wave-bob var(--wave-period) cubic-bezier(0.3642, 0, 0.6358, 1) infinite paused;
	}

	.playing .played svg,
	.playing .cap {
		animation-play-state: running;
	}

	@keyframes wave-travel {
		to {
			transform: translate3d(var(--wave-length), 0, 0);
		}
	}

	@keyframes wave-bob {
		from,
		to {
			transform: translate3d(0, calc(var(--wave-height) * var(--wave-amplitude)), 0);
		}

		50% {
			transform: translate3d(0, calc(var(--wave-height) * var(--wave-amplitude) * -1), 0);
		}
	}

	.rest,
	.stop {
		position: absolute;
		top: 50%;
		right: 0;
		height: 4px;
		margin-top: -2px;
		border-radius: 2px;
		pointer-events: none;
	}

	.rest {
		background: rgb(var(--m3-scheme-secondary-container));
	}

	.stop {
		width: 4px;
		background: rgb(var(--m3-scheme-primary));
	}

	.thumb {
		position: absolute;
		top: 50%;
		width: 4px;
		height: 1.25rem;
		margin: -0.625rem 0 0 -2px;
		border-radius: 2px;
		background: rgb(var(--m3-scheme-primary));
		pointer-events: none;
		transition:
			height var(--m3-util-easing-fast-spatial),
			margin var(--m3-util-easing-fast-spatial),
			width var(--m3-util-easing-fast);
	}

	@media (hover: hover) {
		.seek:not(.disabled):hover .thumb {
			height: 1.5rem;
			margin-top: -0.75rem;
		}
	}

	.dragging .thumb {
		width: 2px;
		margin-left: -1px;
	}

	input:focus-visible ~ .thumb {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: 3px;
	}
</style>
