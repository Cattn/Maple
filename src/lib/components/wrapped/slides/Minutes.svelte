<script lang="ts">
	import CountUp from '../CountUp.svelte';
	import type { SlideProps } from '../types';

	let { data }: SlideProps = $props();

	const bars = Array.from({ length: 22 }, (_, i) => ({
		height: 22 + Math.round(Math.abs(Math.sin(i * 1.7) * 58) + ((i * 37) % 19)),
		delay: (i * 97) % 900,
		speed: 900 + ((i * 131) % 700)
	}));

	const fact = $derived.by(() => {
		if (data.days >= 1) {
			return {
				big: data.days.toLocaleString(undefined, { maximumFractionDigits: 1 }),
				unit: data.days === 1 ? 'day' : 'days',
				text: 'of nonstop music, if you played it all back to back.'
			};
		}
		if (data.hours >= 1) {
			return {
				big: data.hours.toLocaleString(),
				unit: data.hours === 1 ? 'hour' : 'hours',
				text: `that's about ${data.songsEquivalent.toLocaleString()} songs from start to finish.`
			};
		}
		return {
			big: data.songsEquivalent.toLocaleString(),
			unit: data.songsEquivalent === 1 ? 'song' : 'songs',
			text: 'worth of listening, and every one counted.'
		};
	});

	const size = $derived(data.minutes.toLocaleString().length);
</script>

<div class="eq" aria-hidden="true">
	{#each bars as bar, i (i)}
		<span class="w-grow-y" style="--d: {200 + i * 35}ms; --t: 1200ms; height: {bar.height}%;">
			<i style="animation-delay: {1400 + bar.delay}ms; animation-duration: {bar.speed}ms"></i>
		</span>
	{/each}
</div>

<div class="w-body minutes">
	<p class="w-lead w-rise" style="--d: 200ms">This year, you spent</p>

	<div class="number">
		<div
			class="value w-condensed w-stretch"
			style="--d: 450ms; font-size: {size > 6 ? 'min(30cqw, 22cqh)' : 'min(40cqw, 26cqh)'}"
		>
			<CountUp value={data.minutes} delay={500} duration={2200} />
		</div>
		<p class="unit w-display w-rise" style="--d: 900ms">minutes</p>
		<p class="w-lead w-rise w-muted" style="--d: 1100ms">listening in Maple.</p>
	</div>

	<div class="fact w-rise" style="--d: 2300ms">
		<span class="big w-condensed">{fact.big}</span>
		<span class="text"><b>{fact.unit}</b> {fact.text}</span>
	</div>
</div>

<style>
	.minutes {
		gap: 2cqh;
	}

	.number {
		margin-top: 2cqh;
	}

	.value {
		margin-left: -0.5cqw;
		color: rgb(var(--accent));
	}

	.unit {
		font-size: min(13cqw, 8cqh);
		margin-top: 1cqh;
	}

	.fact {
		display: flex;
		align-items: center;
		gap: 4cqw;
		margin-top: auto;
		margin-bottom: 24cqh;
		border-radius: 1.5rem;
		padding: 4cqw 5cqw;
		background: rgb(var(--fg) / 0.1);
		backdrop-filter: blur(6px);
	}

	.fact .big {
		font-size: min(16cqw, 9cqh);
		color: rgb(var(--accent));
	}

	.fact .text {
		font-size: max(0.85rem, 3.7cqw);
		line-height: 1.3;
		font-weight: 500;
	}

	.eq {
		position: absolute;
		inset: auto 0 0 0;
		display: flex;
		height: 26cqh;
		align-items: flex-end;
		gap: 1.4cqw;
		padding: 0 4cqw;
	}

	.eq span {
		position: relative;
		flex: 1;
		display: flex;
		align-items: flex-end;
	}

	.eq i {
		display: block;
		width: 100%;
		height: 100%;
		border-radius: 999px 999px 0 0;
		background: linear-gradient(to top, rgb(var(--pop)), rgb(var(--accent) / 0.85));
		transform-origin: bottom;
		animation-name: eq;
		animation-iteration-count: infinite;
		animation-direction: alternate;
		animation-timing-function: ease-in-out;
		animation-fill-mode: both;
	}

	@keyframes eq {
		from {
			transform: scaleY(1);
		}
		to {
			transform: scaleY(0.35);
		}
	}
</style>
