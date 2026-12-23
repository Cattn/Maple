<script lang="ts">
	import Shape from '$lib/components/wrapped/Shape.svelte';
	import type { StepId } from './types';

	let { step }: { step: StepId } = $props();

	type Layer = { lobes: number; depth: number; size: number; x: number; y: number; time: number };

	const LAYERS: Record<StepId, Layer[]> = {
		welcome: [
			{ lobes: 9, depth: 0.1, size: 95, x: 82, y: 40, time: 90 },
			{ lobes: 6, depth: 0.16, size: 45, x: 4, y: 96, time: 60 }
		],
		look: [
			{ lobes: 4, depth: 0.22, size: 80, x: 88, y: 78, time: 80 },
			{ lobes: 12, depth: 0.07, size: 50, x: 6, y: 4, time: 70 }
		],
		music: [
			{ lobes: 8, depth: 0.12, size: 90, x: 74, y: 24, time: 85 },
			{ lobes: 5, depth: 0.14, size: 42, x: 10, y: 94, time: 60 }
		],
		account: [
			{ lobes: 6, depth: 0.16, size: 85, x: 92, y: 56, time: 80 },
			{ lobes: 9, depth: 0.1, size: 48, x: 20, y: 0, time: 70 }
		],
		ready: [
			{ lobes: 12, depth: 0.07, size: 100, x: 20, y: 46, time: 90 },
			{ lobes: 4, depth: 0.22, size: 46, x: 96, y: 8, time: 60 }
		]
	};
</script>

<div class="backdrop" aria-hidden="true">
	{#each LAYERS[step] as layer, i (i)}
		<div
			class="layer w-spin-in"
			style="--d: {150 +
				i *
					150}ms; --t: 1800ms; --time: {layer.time}s; left: {layer.x}%; top: {layer.y}%; width: {layer.size}vmin; height: {layer.size}vmin; margin: {-layer.size /
				2}vmin"
		>
			<Shape lobes={layer.lobes} depth={layer.depth} color="rgb(var(--fg) / 0.07)" class="turn" />
		</div>
	{/each}
	<div class="grain"></div>
</div>

<style>
	.backdrop,
	.grain {
		position: absolute;
		inset: 0;
		overflow: hidden;
		pointer-events: none;
	}

	.layer {
		position: absolute;
	}

	.layer :global(.turn) {
		display: block;
		width: 100%;
		height: 100%;
		animation: w-spin var(--time) linear infinite;
	}

	.grain {
		opacity: 0.12;
		mix-blend-mode: overlay;
		background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0.5 0 0 0 0 0.5 0 0 0 0 0.5 0 0 0 1 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
	}
</style>
