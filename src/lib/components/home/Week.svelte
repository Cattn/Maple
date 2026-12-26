<script lang="ts">
	import type { WeekDay } from '#lib/home.ts';
	import { formatTotal } from '#lib/playerUi.ts';

	let { days }: { days: WeekDay[] } = $props();

	const most = $derived(Math.max(1, ...days.map(({ seconds }) => seconds)));
	const total = $derived(days.reduce((sum, { seconds }) => sum + seconds, 0));
	const long = (seconds: number) => (seconds > 0 ? formatTotal(seconds) : 'nothing');

	function brief(seconds: number) {
		if (seconds <= 0) return '';
		const minutes = Math.max(1, Math.round(seconds / 60));
		if (minutes < 60) return `${minutes}m`;
		return minutes % 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes / 60}h`;
	}
</script>

<section class="hm-panel" aria-labelledby="week-heading">
	<div class="hm-head">
		<h2 class="hm-title" id="week-heading">This week</h2>
		<span class="total">{long(total)}</span>
	</div>
	<ul>
		{#each days as day, i (day.key)}
			<li class={[i === 6 && 'today']} aria-label="{day.name}, {long(day.seconds)}">
				<span class="plot" aria-hidden="true">
					<span class="value">{brief(day.seconds)}</span>
					<span class={['bar', !day.seconds && 'none']} style:height="{(day.seconds / most) * 100}%"
					></span>
				</span>
				<span class="day" aria-hidden="true">{day.short}</span>
			</li>
		{/each}
	</ul>
</section>

<style>
	.total {
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
		font-variant-numeric: tabular-nums;
	}

	ul {
		display: grid;
		min-height: 11rem;
		flex: 1;
		grid-template-columns: repeat(7, minmax(0, 1fr));
		margin: 0;
		padding: 0.5rem 0.75rem 0.75rem;
		list-style: none;
	}

	li {
		display: flex;
		min-width: 0;
		flex-direction: column;
		align-items: center;
		gap: 0.5rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
	}

	.plot {
		display: flex;
		min-height: 0;
		flex: 1;
		flex-direction: column;
		align-items: center;
		justify-content: flex-end;
		padding-top: 1.25rem;
	}

	.value {
		height: 0;
		font-size: 0.75rem;
		line-height: 1.125rem;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
		translate: 0 -1.25rem;
	}

	.bar {
		width: 1.5rem;
		min-height: 0.25rem;
		flex: none;
		border-radius: 0.25rem 0.25rem 0 0;
		background: rgb(var(--m3-scheme-primary));
	}

	.bar.none {
		background: rgb(var(--m3-scheme-outline-variant));
	}

	.day {
		font-size: 0.8125rem;
		line-height: 1.125rem;
	}

	.today :is(.day, .value) {
		color: rgb(var(--m3-scheme-on-surface));
		font-weight: 800;
	}
</style>
