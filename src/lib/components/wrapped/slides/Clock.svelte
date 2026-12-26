<script lang="ts">
	import { formatHour, hourMood } from '#lib/wrapped.ts';
	import type { SlideProps } from '../types';

	let { data }: SlideProps = $props();

	const peak = $derived(data.peakHour ?? 0);
	const max = $derived(Math.max(...data.hours24, 1));
	const spokes = $derived(
		data.hours24.map((count, hour) => {
			const angle = (hour / 24) * Math.PI * 2 - Math.PI / 2;
			const inner = 23;
			const outer = inner + 4 + (count / max) * 21;
			return {
				hour,
				x1: 50 + Math.cos(angle) * inner,
				y1: 50 + Math.sin(angle) * inner,
				x2: 50 + Math.cos(angle) * outer,
				y2: 50 + Math.sin(angle) * outer,
				active: hour === peak
			};
		})
	);
	const mood = $derived(hourMood(peak));
	const moodLine = $derived(
		{
			morning: 'An early riser. Your queue was up before most people’s coffee.',
			afternoon: 'Midday is your prime time. Music kept the afternoon moving.',
			evening: 'Golden-hour listener. Your evenings came with a soundtrack.',
			'late night': 'A true night owl. The best songs come out after dark.'
		}[mood]
	);
	const labels = [
		{ text: '12a', x: 50, y: 2.5 },
		{ text: '6a', x: 97.5, y: 50 },
		{ text: '12p', x: 50, y: 97.5 },
		{ text: '6p', x: 2.5, y: 50 }
	];
</script>

<div class="w-body clock-slide">
	<p class="w-eyebrow w-rise" style="--d: 100ms">Around the clock</p>
	<p class="w-lead w-rise" style="--d: 250ms">You listened the most around</p>
	<h2 class="hour w-condensed w-stretch" style="--d: 450ms">{formatHour(peak)}</h2>

	<div class="dial-wrap">
		<svg
			class="dial w-spin-in"
			style="--d: 700ms"
			viewBox="0 0 100 100"
			role="img"
			aria-label={`Listening by hour, peaking at ${formatHour(peak)}`}
		>
			<circle cx="50" cy="50" r="19" class="face" />
			{#each spokes as spoke (spoke.hour)}
				<line
					x1={spoke.x1}
					y1={spoke.y1}
					x2={spoke.x2}
					y2={spoke.y2}
					class="spoke"
					class:active={spoke.active}
					style="animation-delay: {1100 + spoke.hour * 45}ms"
				/>
			{/each}
			{#each labels as label (label.text)}
				<text x={label.x} y={label.y} class="tick" dominant-baseline="middle" text-anchor="middle"
					>{label.text}</text
				>
			{/each}
			<g class="hand" style="--a: {(peak / 24) * 360}deg">
				<line x1="50" y1="50" x2="50" y2="36" />
				<circle cx="50" cy="50" r="2.4" />
			</g>
		</svg>
	</div>

	<p class="caption w-rise" style="--d: 2600ms">{moodLine}</p>
</div>

<style>
	.clock-slide {
		gap: 1cqh;
	}

	.hour {
		font-size: min(30cqw, 18cqh);
		color: rgb(var(--accent));
		margin-left: -0.5cqw;
	}

	.dial-wrap {
		display: grid;
		flex: 1;
		place-items: center;
		min-height: 0;
	}

	.dial {
		width: min(82cqw, 46cqh);
		height: min(82cqw, 46cqh);
		overflow: visible;
	}

	.face {
		fill: rgb(var(--fg) / 0.08);
	}

	.spoke {
		stroke: rgb(var(--fg) / 0.35);
		stroke-width: 3.2;
		stroke-linecap: round;
		stroke-dasharray: 60;
		stroke-dashoffset: 60;
		animation: draw 900ms cubic-bezier(0.16, 1, 0.3, 1) both;
	}

	.spoke.active {
		stroke: rgb(var(--accent));
		stroke-width: 4.4;
	}

	@keyframes draw {
		to {
			stroke-dashoffset: 0;
		}
	}

	.tick {
		fill: rgb(var(--fg) / 0.6);
		font-size: 3.6px;
		font-weight: 800;
	}

	.hand {
		transform-origin: 50px 50px;
		transform: rotate(var(--a));
		animation: sweep 1600ms cubic-bezier(0.34, 1.3, 0.64, 1) 1500ms both;
	}

	.hand line {
		stroke: rgb(var(--fg));
		stroke-width: 1.6;
		stroke-linecap: round;
	}

	.hand circle {
		fill: rgb(var(--fg));
	}

	@keyframes sweep {
		from {
			opacity: 0;
			transform: rotate(calc(var(--a) - 270deg));
		}
		20% {
			opacity: 1;
		}
	}

	.caption {
		margin-bottom: 1cqh;
		font-size: max(0.95rem, 4.3cqw);
		font-weight: 600;
		line-height: 1.35;
	}
</style>
