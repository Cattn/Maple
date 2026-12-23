<script lang="ts">
	import { formatTime } from '$lib/playerUi';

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

	let trackEl = $state<HTMLDivElement | null>(null);
	let width = $state(0);
	let amplitude = $state(0);
	let phase = $state(0);
	let dragging = $state(false);

	const known = $derived(max > 0 && Number.isFinite(max));
	const seekable = $derived(known && !!onseek);
	const fraction = $derived(known ? Math.min(1, Math.max(0, value / max)) : 0);

	$effect(() => {
		const target = playing && width > 0 ? 1 : 0;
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
		Math.min(Math.max(fraction * width, STROKE / 2), Math.max(width - STROKE / 2, STROKE / 2))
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
	class={['seek', dragging && 'dragging', !seekable && 'disabled']}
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
			{value}
			disabled={!seekable}
			oninput={(e) => onseek?.(Number(e.currentTarget.value))}
		/>
		<svg class="wave" {width} height={WAVE_HEIGHT} aria-hidden="true">
			{#if wavePath}
				<path d={wavePath} />
			{/if}
		</svg>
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
