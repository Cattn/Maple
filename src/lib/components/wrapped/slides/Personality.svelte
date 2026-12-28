<script lang="ts">
	import Shape from '../Shape.svelte';
	import type { PersonalityKey } from '#lib/wrapped.ts';
	import type { SlideProps } from '../types';

	let { data }: SlideProps = $props();

	const personality = $derived(data.personality);

	const icons: Record<PersonalityKey, string> = {
		loyalist:
			'M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5C2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3C19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54z',
		explorer:
			'M12 10.9c-.61 0-1.1.49-1.1 1.1s.49 1.1 1.1 1.1s1.1-.49 1.1-1.1s-.49-1.1-1.1-1.1M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10s10-4.48 10-10S17.52 2 12 2m2.19 12.19L6 18l3.81-8.19L18 6z',
		curator:
			'M14 6H4c-.55 0-1 .45-1 1s.45 1 1 1h10c.55 0 1-.45 1-1s-.45-1-1-1m0 4H4c-.55 0-1 .45-1 1s.45 1 1 1h10c.55 0 1-.45 1-1s-.45-1-1-1M4 16h6c.55 0 1-.45 1-1s-.45-1-1-1H4c-.55 0-1 .45-1 1s.45 1 1 1M19 6c-1.1 0-2 .9-2 2v6.18c-.31-.11-.65-.18-1-.18c-1.84 0-3.28 1.64-2.95 3.54c.21 1.21 1.2 2.2 2.41 2.41c1.9.33 3.54-1.11 3.54-2.95V8h2c.55 0 1-.45 1-1s-.45-1-1-1z',
		purist:
			'M12 16.5q1.875 0 3.188-1.312T16.5 12t-1.312-3.187T12 7.5T8.813 8.813T7.5 12t1.313 3.188T12 16.5m0-3.5q-.425 0-.712-.288T11 12t.288-.712T12 11t.713.288T13 12t-.288.713T12 13m0 9q-2.075 0-3.9-.788t-3.175-2.137T2.788 15.9T2 12t.788-3.9t2.137-3.175T8.1 2.788T12 2t3.9.788t3.175 2.137T21.213 8.1T22 12t-.788 3.9t-2.137 3.175t-3.175 2.138T12 22',
		shuffler:
			'M10.59 9.17L5.41 4L4 5.41l5.17 5.17zM14.5 4l2.04 2.04L4 18.59L5.41 20L17.96 7.46L20 9.5V4zm.33 9.41l-1.41 1.41l3.13 3.13L14.5 20H20v-5.5l-2.04 2.04z',
		nightOwl:
			'M12 21q-3.75 0-6.375-2.625T3 12t2.625-6.375T12 3q.35 0 .688.025t.662.075q-1.025.725-1.638 1.888T11.1 7.5q0 2.25 1.575 3.825T16.5 12.9q1.375 0 2.525-.613T20.9 10.65q.05.325.075.662T21 12q0 3.75-2.625 6.375T12 21',
		restless: 'M16 18h2V6h-2zM6 18l8.5-6L6 6z',
		devotee:
			'M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2L9.19 8.63L2 9.24l5.46 4.73L5.82 21z'
	};

	const lobes: Record<PersonalityKey, number> = {
		loyalist: 8,
		explorer: 12,
		curator: 6,
		purist: 16,
		shuffler: 5,
		nightOwl: 9,
		restless: 4,
		devotee: 7
	};

	const sparks = Array.from({ length: 10 }, (_, i) => ({
		angle: i * 36 + (i % 2) * 12,
		distance: 40 + (i % 3) * 6,
		size: 0.6 + (i % 3) * 0.35,
		delay: 1400 + i * 70
	}));
</script>

<div class="w-body personality">
	<p class="w-eyebrow w-rise" style="--d: 100ms">Your listening personality</p>

	<div class="emblem">
		<div class="layer halo w-fade" style="--d: 700ms">
			<Shape
				lobes={lobes[personality.key] * 2}
				depth={0.04}
				color="rgb(var(--pop-2) / 0.25)"
				class="spin slow"
			/>
		</div>
		<div class="layer main w-spin-in" style="--d: 500ms">
			<Shape lobes={lobes[personality.key]} depth={0.12} color="rgb(var(--accent))" class="spin" />
		</div>
		<div class="icon w-pop" style="--d: 1200ms">
			<svg viewBox="0 0 24 24" aria-hidden="true"
				><path fill="currentColor" d={icons[personality.key]} /></svg
			>
		</div>
		{#each sparks as spark, i (i)}
			<span
				class="spark w-pop"
				style="--d: {spark.delay}ms; --a: {spark.angle}deg; --dist: {spark.distance}; width: {spark.size}rem; height: {spark.size}rem"
			></span>
		{/each}
	</div>

	<div class="meta">
		<h2 class="title w-display w-stretch" style="--d: 1500ms">{personality.title}</h2>
		<p class="tagline w-rise" style="--d: 1900ms">{personality.tagline}</p>
		<p class="desc w-muted w-rise" style="--d: 2200ms">{personality.description}</p>
		<div class="traits">
			{#each personality.traits as trait, i (trait)}
				<span class="w-chip w-chip-ghost w-pop" style="--d: {2600 + i * 140}ms">{trait}</span>
			{/each}
		</div>
	</div>
</div>

<style>
	.personality {
		gap: 1cqh;
	}

	.emblem {
		position: relative;
		display: grid;
		flex: 1;
		place-items: center;
		min-height: 0;
	}

	.emblem > * {
		grid-area: 1 / 1;
	}

	.layer :global(svg) {
		display: block;
		width: 100%;
		height: 100%;
	}

	.layer :global(.spin) {
		animation: w-spin 24s linear infinite;
	}

	.layer :global(.spin.slow) {
		animation-duration: 60s;
		animation-direction: reverse;
	}

	.halo {
		width: min(92cqw, 48cqh);
		aspect-ratio: 1;
	}

	.main {
		width: min(58cqw, 30cqh);
		aspect-ratio: 1;
	}

	.icon {
		width: min(22cqw, 11cqh);
		aspect-ratio: 1;
		color: rgb(var(--on-accent));
	}

	.icon svg {
		width: 100%;
		height: 100%;
	}

	.spark {
		border-radius: 999px;
		background: rgb(var(--pop-2));
		--radius: min(calc(var(--dist) * 0.92cqw), calc(var(--dist) * 0.5cqh));
		translate: calc(cos(var(--a)) * var(--radius)) calc(sin(var(--a)) * var(--radius));
	}

	.meta {
		display: flex;
		flex-direction: column;
		gap: 1cqh;
	}

	.title {
		font-size: min(12.5cqw, 8cqh);
		color: rgb(var(--accent));
	}

	.tagline {
		font-size: max(1rem, 5cqw);
		font-weight: 800;
		font-variation-settings: 'wdth' 115;
	}

	.desc {
		font-size: max(0.85rem, 3.8cqw);
		line-height: 1.4;
	}

	.traits {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		margin-top: 1cqh;
	}
</style>
