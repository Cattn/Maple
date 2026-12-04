<script lang="ts">
	import Shape from '../Shape.svelte';
	import type { SlideProps } from '../types';

	let { data, name }: SlideProps = $props();

	const digits = $derived(String(data.year).split(''));
	const greeting = $derived(
		name ? `${name}, this was your year in music.` : 'This was your year in music.'
	);
</script>

<div class="shapes" aria-hidden="true">
	<div class="orbit o1 w-spin-in" style="--d: 150ms">
		<Shape lobes={12} depth={0.07} color="rgb(var(--pop))" class="spin" />
	</div>
	<div class="orbit o2 w-spin-in" style="--d: 350ms">
		<Shape lobes={6} depth={0.16} color="rgb(var(--accent))" class="spin reverse" />
	</div>
	<div class="orbit o3 w-spin-in" style="--d: 550ms">
		<Shape lobes={4} depth={0.22} color="rgb(var(--pop-2))" class="spin" />
	</div>
	<div class="dot d1 w-pop" style="--d: 900ms"></div>
	<div class="dot d2 w-pop" style="--d: 1050ms"></div>
</div>

<div class="w-body intro">
	<div class="top">
		<span class="w-chip w-chip-ghost w-rise" style="--d: 250ms">
			<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
				<path
					fill="currentColor"
					d="M12 5v8.55c-.94-.54-2.1-.75-3.33-.32c-1.34.48-2.37 1.67-2.61 3.07a4.007 4.007 0 0 0 4.59 4.65c1.96-.31 3.35-2.11 3.35-4.1V7h2c1.1 0 2-.9 2-2s-.9-2-2-2h-2c-1.1 0-2 .9-2 2"
				/>
			</svg>
			Maple Wrapped
		</span>
	</div>

	<div class="center">
		<h1 class="year w-condensed" aria-label={String(data.year)}>
			{#each digits as digit, i (i)}
				<span class="w-line"><span style="--d: {400 + i * 110}ms; --t: 1100ms">{digit}</span></span>
			{/each}
		</h1>
		<p class="w-lead w-rise greeting" style="--d: 1100ms">{greeting}</p>
	</div>

	<div class="bottom w-fade" style="--d: 1800ms">
		<span class="hint">Tap to start</span>
		<span class="arrow" aria-hidden="true">
			<svg viewBox="0 0 24 24" width="18" height="18">
				<path fill="currentColor" d="M16.175 13H4v-2h12.175l-5.6-5.6L12 4l8 8l-8 8l-1.425-1.4z" />
			</svg>
		</span>
	</div>
</div>

<style>
	.shapes {
		position: absolute;
		inset: 0;
		overflow: hidden;
	}

	.orbit {
		position: absolute;
	}

	.orbit :global(svg) {
		width: 100%;
		height: 100%;
		display: block;
	}

	.orbit :global(.spin) {
		animation: w-spin 38s linear infinite;
	}

	.orbit :global(.spin.reverse) {
		animation-direction: reverse;
		animation-duration: 26s;
	}

	.o1 {
		width: 92cqw;
		height: 92cqw;
		right: -42cqw;
		top: -40cqw;
	}

	.o2 {
		width: 66cqw;
		height: 66cqw;
		right: -20cqw;
		bottom: -26cqw;
	}

	.o3 {
		width: 26cqw;
		height: 26cqw;
		left: -9cqw;
		top: 26cqh;
	}

	.dot {
		position: absolute;
		border-radius: 999px;
		background: rgb(var(--fg));
	}

	.d1 {
		width: 3.5cqw;
		height: 3.5cqw;
		right: 22cqw;
		top: 30cqh;
	}

	.d2 {
		width: 2cqw;
		height: 2cqw;
		left: 40cqw;
		bottom: 22cqh;
		opacity: 0.7;
	}

	.intro {
		justify-content: space-between;
	}

	.center {
		display: flex;
		flex-direction: column;
		gap: 4cqh;
	}

	.year {
		display: flex;
		font-size: min(38cqw, 26cqh);
		margin: 0 0 0 -1cqw;
	}

	.greeting {
		max-width: 80%;
	}

	.bottom {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-size: max(0.85rem, 3.6cqw);
		font-weight: 700;
	}

	.arrow {
		display: grid;
		width: 2.2em;
		height: 2.2em;
		place-items: center;
		border-radius: 999px;
		background: rgb(var(--fg));
		color: rgb(var(--bg));
		animation: nudge 1.6s ease-in-out infinite;
		animation-delay: 2.4s;
	}

	@keyframes nudge {
		0%,
		100% {
			transform: translateX(0);
		}
		50% {
			transform: translateX(0.35rem);
		}
	}
</style>
