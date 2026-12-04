<script lang="ts">
	import type { SlideProps } from '../types';

	let { data }: SlideProps = $props();

	const top = $derived(data.genres[0]);
	const tones = ['tone-a', 'tone-b', 'tone-c', 'tone-d', 'tone-e'];
	const tilts = [-4, 6, -9, 3, -6];
	const pills = $derived(
		data.genres.map((genre, i) => ({
			...genre,
			tone: tones[i % tones.length],
			tilt: tilts[i % tilts.length],
			scale: 1 - i * 0.13,
			delay: 700 + (data.genres.length - 1 - i) * 180
		}))
	);
</script>

<div class="w-body genres">
	<p class="w-eyebrow w-rise" style="--d: 150ms">Your sound</p>
	<h2 class="w-lead w-rise" style="--d: 300ms">You couldn’t stop coming back to</h2>
	<h3 class="top w-display w-stretch" style="--d: 500ms">{top.name}</h3>

	<div class="pile">
		{#each pills as pill, i (pill.name)}
			<div
				class="pill w-drop {pill.tone}"
				style="--d: {pill.delay}ms; --r: {pill.tilt}deg; --r0: {pill.tilt *
					3}deg; font-size: calc(max(1rem, 6.2cqw) * {pill.scale}); z-index: {10 - i}"
			>
				<span class="rank">{i + 1}</span>
				<span class="label w-truncate">{pill.name}</span>
				<span class="pct">{Math.max(1, Math.round(pill.share * 100))}%</span>
			</div>
		{/each}
	</div>
</div>

<style>
	.genres {
		gap: 1.2cqh;
	}

	.top {
		font-size: min(14cqw, 9cqh);
		color: rgb(var(--accent));
		margin-bottom: 1cqh;
	}

	.pile {
		display: flex;
		flex: 1;
		flex-direction: column-reverse;
		align-items: flex-start;
		justify-content: flex-start;
		gap: 1.2cqh;
		min-height: 0;
		padding-bottom: 2cqh;
	}

	.pill {
		display: flex;
		max-width: 100%;
		align-items: center;
		gap: 0.6em;
		border-radius: 999px;
		padding: 0.55em 1em 0.55em 0.55em;
		font-weight: 800;
		font-variation-settings: 'wdth' 125;
		box-shadow: 0 0.6rem 1.4rem -0.8rem rgb(0 0 0 / 0.35);
	}

	.pill:nth-child(even) {
		align-self: flex-end;
	}

	.rank {
		display: grid;
		flex: none;
		width: 1.8em;
		height: 1.8em;
		place-items: center;
		border-radius: 999px;
		background: rgb(var(--bg));
		color: rgb(var(--fg));
		font-size: 0.7em;
	}

	.label {
		min-width: 0;
	}

	.pct {
		flex: none;
		font-size: 0.65em;
		opacity: 0.75;
	}

	.tone-a {
		background: rgb(var(--accent));
		color: rgb(var(--on-accent));
	}

	.tone-b {
		background: rgb(var(--pop));
		color: rgb(var(--bg));
	}

	.tone-c {
		background: rgb(var(--fg));
		color: rgb(var(--bg));
	}

	.tone-d {
		background: rgb(var(--pop-2));
		color: rgb(var(--bg));
	}

	.tone-e {
		background: rgb(var(--m3-scheme-surface-container-lowest));
		color: rgb(var(--m3-scheme-on-surface));
	}
</style>
