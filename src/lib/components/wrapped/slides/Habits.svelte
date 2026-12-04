<script lang="ts">
	import CountUp from '../CountUp.svelte';
	import type { SlideProps } from '../types';

	let { data }: SlideProps = $props();

	const tones = ['var(--fg)', 'var(--pop)', 'var(--accent)', 'var(--pop-2)', 'var(--on-accent)'];
	const radius = 40;
	const circumference = 2 * Math.PI * radius;
	const gap = 2.2;

	const segments = $derived.by(() => {
		const visible = data.sources.slice(0, 5);
		const total = visible.reduce((sum, s) => sum + s.share, 0) || 1;
		let offset = 0;
		return visible.map((source, i) => {
			const length = (source.share / total) * circumference;
			const segment = {
				...source,
				tone: tones[i % tones.length],
				dash: Math.max(0.01, length - (visible.length > 1 ? gap : 0)),
				offset,
				delay: 900 + i * 180
			};
			offset += length;
			return segment;
		});
	});

	const lead = $derived(segments[0]);
	const tiles = $derived(
		[
			{
				value: data.queueStarts,
				label: data.queueStarts === 1 ? 'queue started' : 'queues started'
			},
			{ value: data.skips, label: data.skips === 1 ? 'skip' : 'skips' },
			{ value: data.pauses, label: data.pauses === 1 ? 'pause' : 'pauses' }
		].filter((tile) => tile.value > 0)
	);
</script>

<div class="w-body habits">
	<p class="w-eyebrow w-rise" style="--d: 100ms">How you listen</p>
	{#if lead}
		<h2 class="w-lead w-rise" style="--d: 250ms">
			Most of your listening came from <span class="hl">{lead.label.toLowerCase()}</span>.
		</h2>
	{/if}

	<div class="donut-row">
		<div class="donut">
			<svg viewBox="0 0 100 100" aria-hidden="true">
				<circle cx="50" cy="50" r={radius} class="track" />
				{#each segments as segment (segment.key)}
					<circle
						cx="50"
						cy="50"
						r={radius}
						class="seg"
						style="stroke: rgb({segment.tone}); --len: {segment.dash}; --rest: {circumference}; stroke-dashoffset: {-segment.offset}; animation-delay: {segment.delay}ms"
					/>
				{/each}
			</svg>
			{#if lead}
				<div class="center w-pop" style="--d: 1500ms">
					<span class="pct w-condensed">{Math.round(lead.share * 100)}%</span>
					<span class="lbl">{lead.label}</span>
				</div>
			{/if}
		</div>

		<ul class="legend">
			{#each segments as segment (segment.key)}
				<li class="w-from-right" style="--d: {segment.delay + 200}ms">
					<span class="swatch" style="background: rgb({segment.tone})"></span>
					<span class="name w-truncate">{segment.label}</span>
					<span class="share">{Math.max(1, Math.round(segment.share * 100))}%</span>
				</li>
			{/each}
		</ul>
	</div>

	{#if tiles.length}
		<div class="tiles" style="grid-template-columns: repeat({tiles.length}, minmax(0, 1fr))">
			{#each tiles as tile, i (tile.label)}
				<div class="tile w-rise" style="--d: {2000 + i * 140}ms">
					<span class="v w-condensed"
						><CountUp value={tile.value} delay={2100 + i * 140} duration={1400} /></span
					>
					<span class="l">{tile.label}</span>
				</div>
			{/each}
		</div>
	{/if}
</div>

<style>
	.habits {
		gap: 1.2cqh;
	}

	.hl {
		color: rgb(var(--pop));
	}

	.donut-row {
		display: flex;
		flex: 1;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 3cqh;
		min-height: 0;
	}

	.donut {
		position: relative;
		width: min(60cqw, 32cqh);
		aspect-ratio: 1;
	}

	.donut svg {
		width: 100%;
		height: 100%;
		transform: rotate(-90deg);
		overflow: visible;
	}

	.track {
		fill: none;
		stroke: rgb(var(--fg) / 0.1);
		stroke-width: 13;
	}

	.seg {
		fill: none;
		stroke-width: 13;
		stroke-dasharray: 0 var(--rest);
		animation: grow 1200ms cubic-bezier(0.16, 1, 0.3, 1) both;
	}

	@keyframes grow {
		to {
			stroke-dasharray: var(--len) var(--rest);
		}
	}

	.center {
		position: absolute;
		inset: 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		text-align: center;
	}

	.pct {
		font-size: min(17cqw, 9cqh);
	}

	.lbl {
		max-width: 70%;
		font-size: max(0.7rem, 3cqw);
		font-weight: 700;
		opacity: 0.8;
	}

	.legend {
		display: grid;
		width: 100%;
		grid-template-columns: 1fr 1fr;
		gap: 0.6rem 1.2rem;
		margin: 0;
		padding: 0;
		list-style: none;
		font-size: max(0.8rem, 3.5cqw);
		font-weight: 700;
	}

	.legend li {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		min-width: 0;
	}

	.swatch {
		flex: none;
		width: 0.8rem;
		height: 0.8rem;
		border-radius: 999px;
		box-shadow: inset 0 0 0 1px rgb(var(--fg) / 0.25);
	}

	.name {
		flex: 1;
		min-width: 0;
	}

	.share {
		opacity: 0.7;
	}

	.tiles {
		display: grid;
		gap: 0.6rem;
	}

	.tile {
		display: flex;
		flex-direction: column;
		gap: 0.2rem;
		border-radius: 1.2rem;
		padding: 3cqw 3.5cqw;
		background: rgb(var(--fg) / 0.1);
	}

	.v {
		font-size: min(11cqw, 6cqh);
	}

	.l {
		font-size: max(0.7rem, 3cqw);
		font-weight: 700;
		opacity: 0.8;
	}
</style>
