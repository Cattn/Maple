<script lang="ts">
	import type { SlideProps } from '../types';

	let { data }: SlideProps = $props();

	const top = $derived(data.decades.reduce((a, b) => (b.share > a.share ? b : a)));
	const max = $derived(Math.max(...data.decades.map((d) => d.share), 0.01));
	const label = (decade: number) => `${decade}s`;
	const shortLabel = (decade: number) => `’${String(decade).slice(2)}`;
</script>

<div class="w-body era">
	<p class="w-eyebrow w-rise" style="--d: 100ms">Time travel</p>
	<p class="w-lead w-rise" style="--d: 250ms">Your ears spent the most time in the</p>

	<h2 class="decade w-condensed w-stretch" style="--d: 450ms">{label(top.decade)}</h2>

	<div class="timeline">
		<span class="line w-grow-x" style="--d: 1000ms; --t: 1400ms"></span>
		{#each data.decades as decade, i (decade.decade)}
			{@const isTop = decade.decade === top.decade}
			<div class="stop w-pop" class:top={isTop} style="--d: {1100 + i * 110}ms">
				<span class="slot">
					<span
						class="bubble"
						style="--f: {0.3 + 0.7 * (decade.share / max)}; --cap: {Math.min(
							26,
							80 / data.decades.length
						)}cqw"
					>
						{#if decade.share >= 0.08}
							<b>{Math.round(decade.share * 100)}%</b>
						{/if}
					</span>
				</span>
				<span class="year"
					>{data.decades.length > 6 ? shortLabel(decade.decade) : label(decade.decade)}</span
				>
			</div>
		{/each}
	</div>

	{#if data.averageYear}
		<p class="caption w-rise" style="--d: {1500 + data.decades.length * 110}ms">
			The average song you played was released in <b>{data.averageYear}</b>.
		</p>
	{/if}
</div>

<style>
	.era {
		gap: 1cqh;
	}

	.decade {
		font-size: min(31cqw, 20cqh);
		margin: 1cqh 0 0 -1cqw;
		color: rgb(var(--accent));
	}

	.timeline {
		position: relative;
		display: flex;
		flex: 1;
		align-items: center;
		justify-content: space-between;
		gap: 1cqw;
		min-height: 0;
	}

	.line {
		position: absolute;
		left: 0;
		right: 0;
		top: 50%;
		height: 3px;
		margin-top: calc(-0.8rem - 1.5px);
		border-radius: 999px;
		background: rgb(var(--fg) / 0.25);
	}

	.stop {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.6rem;
		min-width: 0;
	}

	.slot {
		display: grid;
		height: 6rem;
		place-items: center;
	}

	.year {
		line-height: 1rem;
	}

	.bubble {
		display: grid;
		width: calc(min(5.6rem, var(--cap)) * var(--f));
		aspect-ratio: 1;
		place-items: center;
		border-radius: 999px;
		background: rgb(var(--pop-2));
		color: rgb(var(--fg));
		font-size: max(0.65rem, 2.8cqw);
		box-shadow: 0 0.5rem 1rem -0.5rem rgb(0 0 0 / 0.35);
	}

	.top .bubble {
		background: rgb(var(--accent));
		color: rgb(var(--on-accent));
	}

	.year {
		font-size: max(0.7rem, 3cqw);
		font-weight: 800;
		font-variation-settings: 'wdth' 110;
		opacity: 0.75;
	}

	.top .year {
		opacity: 1;
	}

	.caption {
		margin-bottom: 2cqh;
		font-size: max(0.95rem, 4.4cqw);
		font-weight: 600;
		line-height: 1.3;
	}

	.caption b {
		color: rgb(var(--accent));
	}
</style>
