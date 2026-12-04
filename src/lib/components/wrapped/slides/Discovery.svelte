<script lang="ts">
	import CountUp from '../CountUp.svelte';
	import type { SlideProps } from '../types';

	let { data }: SlideProps = $props();

	const max = $derived(Math.max(...data.months.map((m) => m.count), 1));
	const peak = $derived(data.peakMonth);
	const peakIndex = $derived(
		data.months.reduce((best, month, i) => (month.count > data.months[best].count ? i : best), 0)
	);
</script>

<div class="w-body discovery">
	<p class="w-eyebrow w-rise" style="--d: 100ms">Fresh finds</p>
	<p class="w-lead w-rise" style="--d: 250ms">Over the last twelve months you discovered</p>

	<div class="hero">
		<span class="n w-condensed w-stretch" style="--d: 450ms">
			<CountUp value={data.discoveries} delay={500} duration={1800} />
		</span>
		<span class="l w-display w-rise" style="--d: 800ms"
			>new {data.discoveries === 1 ? 'song' : 'songs'}</span
		>
	</div>

	<div class="chart" role="img" aria-label={`New songs per month, peaking in ${peak?.label ?? ''}`}>
		{#each data.months as month, i (i)}
			{@const isPeak = peak !== null && i === peakIndex}
			<div class="col" class:peak={isPeak}>
				<div class="bar-wrap">
					<div class="bar-area">
						{#if isPeak}
							<span
								class="tip w-pop"
								style="--d: {1800 + i * 60}ms; bottom: calc({Math.max(
									4,
									(month.count / max) * 100
								)}% + 0.35rem)">{month.count}</span
							>
						{/if}
						<span
							class="bar w-grow-y"
							style="--d: {1100 + i * 60}ms; --t: 1100ms; height: {Math.max(
								4,
								(month.count / max) * 100
							)}%"
						></span>
					</div>
				</div>
				<span class="m">{month.short}</span>
			</div>
		{/each}
	</div>

	{#if peak}
		<p class="caption w-rise" style="--d: 2400ms">
			<b>{peak.label}</b> was your month of discovery.
		</p>
	{/if}
</div>

<style>
	.discovery {
		gap: 1cqh;
	}

	.hero {
		display: flex;
		flex-direction: column;
		margin: 1cqh 0 2cqh;
	}

	.n {
		font-size: min(36cqw, 22cqh);
		color: rgb(var(--accent));
	}

	.l {
		font-size: min(10cqw, 6.5cqh);
	}

	.chart {
		display: grid;
		flex: 1;
		grid-template-columns: repeat(12, 1fr);
		gap: 1.6cqw;
		min-height: 0;
		max-height: 34cqh;
		align-items: stretch;
	}

	.col {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		min-height: 0;
	}

	.bar-wrap {
		display: flex;
		flex: 1;
		flex-direction: column;
		min-height: 0;
	}

	.bar-area {
		position: relative;
		display: flex;
		flex: 1;
		align-items: flex-end;
		min-height: 0;
	}

	.bar {
		display: block;
		width: 100%;
		border-radius: 999px;
		background: rgb(var(--fg) / 0.22);
	}

	.peak .bar {
		background: rgb(var(--accent));
	}

	.tip {
		position: absolute;
		left: 50%;
		translate: -50% 0;
		white-space: nowrap;
		border-radius: 999px;
		padding: 0.15rem 0.45rem;
		background: rgb(var(--accent));
		color: rgb(var(--on-accent));
		font-size: max(0.7rem, 3cqw);
		font-weight: 800;
	}

	.bar-wrap {
		padding-top: 1.8rem;
	}

	.m {
		text-align: center;
		font-size: max(0.7rem, 3cqw);
		font-weight: 700;
		opacity: 0.7;
	}

	.peak .m {
		opacity: 1;
		color: rgb(var(--accent));
	}

	.caption {
		margin-top: 2cqh;
		font-size: max(0.95rem, 4.4cqw);
		font-weight: 600;
	}

	.caption b {
		color: rgb(var(--accent));
	}
</style>
