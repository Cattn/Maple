<script lang="ts">
	import Shape from '#lib/components/wrapped/Shape.svelte';
	import LyricsIcon from '#lib/components/LyricsIcon.svelte';
	import { PLAYER_ICONS, press } from '#lib/playerUi.ts';
	import { isLoggedIn } from '#lib/store.ts';
	import { ICONS, type StepProps } from './types';

	let { onAuth }: StepProps = $props();
</script>

<div class="ob-grid welcome">
	<div class="ob-copy intro">
		<h1 class="heading" tabindex="-1">
			<span class="eyebrow w-rise" style="--d: 150ms">Welcome to</span>
			<span class="name w-display w-stretch" style="--d: 250ms">Maple</span>
		</h1>
		{#if !$isLoggedIn}
			<button
				type="button"
				use:press
				class="ob-btn sign-in w-rise"
				style="--d: 700ms"
				onclick={() => onAuth('/login', 'look')}
			>
				I already have an account
			</button>
		{/if}
	</div>

	<div class="cluster" aria-hidden="true">
		<div class="piece main w-spin-in" style="--d: 200ms">
			<Shape lobes={12} depth={0.07} color="rgb(var(--accent))" class="spin" />
		</div>
		<div class="piece logo w-pop" style="--d: 700ms">
			<svg viewBox="0 0 24 24"><path fill="currentColor" d={ICONS.note} /></svg>
		</div>
		<div class="piece p1 w-spin-in" style="--d: 450ms">
			<Shape lobes={6} depth={0.16} color="rgb(var(--pop))" class="spin reverse" />
			<span class="glyph tertiary"><LyricsIcon /></span>
		</div>
		<div class="piece p2 w-spin-in" style="--d: 600ms">
			<Shape lobes={4} depth={0.22} color="rgb(var(--fg))" class="spin" />
			<span class="glyph solid">
				<svg viewBox="0 0 24 24"><path fill="currentColor" d={PLAYER_ICONS.play} /></svg>
			</span>
		</div>
		<div class="piece p3 w-spin-in" style="--d: 750ms">
			<Shape lobes={8} depth={0.12} color="rgb(var(--pop))" class="spin" />
			<span class="glyph tertiary">
				<svg viewBox="0 0 24 24"><path fill="currentColor" d={PLAYER_ICONS.queue} /></svg>
			</span>
		</div>
		<span class="dot d1 w-pop" style="--d: 1000ms"></span>
		<span class="dot d2 w-pop" style="--d: 1100ms"></span>
	</div>
</div>

<style>
	.heading {
		display: flex;
		margin: 0;
		flex-direction: column;
		gap: 0.5rem;
		outline: none;
	}

	.eyebrow {
		font-size: clamp(1.25rem, 2.2vw, 2rem);
		line-height: 1.2;
		font-weight: 750;
		font-variation-settings: 'wdth' 120;
	}

	.name {
		margin-left: -0.04em;
		font-size: clamp(4.25rem, 21vw, 8rem);
		overflow-wrap: normal;
	}

	.sign-in {
		align-self: flex-start;
		margin-top: 1rem;
		background: rgb(var(--fg) / 0.14);
		color: rgb(var(--fg));
	}

	.sign-in:focus-visible {
		outline-color: rgb(var(--fg));
	}

	.cluster {
		position: relative;
		width: min(62vw, 34vh);
		aspect-ratio: 1;
		order: -1;
		justify-self: center;
	}

	.piece {
		position: absolute;
		display: grid;
		place-items: center;
	}

	.piece > :global(*) {
		grid-area: 1 / 1;
	}

	.piece > :global(svg) {
		display: block;
		width: 100%;
		height: 100%;
	}

	.piece > :global(.spin) {
		animation: w-spin 38s linear infinite;
	}

	.piece > :global(.spin.reverse) {
		animation-direction: reverse;
		animation-duration: 26s;
	}

	.main {
		inset: 6%;
	}

	.logo {
		inset: 30%;
		color: rgb(var(--on-accent));
	}

	.p1 {
		top: -4%;
		right: -6%;
		width: 36%;
		height: 36%;
	}

	.p2 {
		bottom: -2%;
		left: -4%;
		width: 34%;
		height: 34%;
	}

	.p3 {
		right: 2%;
		bottom: -6%;
		width: 26%;
		height: 26%;
	}

	.glyph {
		position: relative;
		z-index: 1;
		display: grid;
		width: 44%;
		height: 44%;
	}

	.glyph :global(svg) {
		width: 100%;
		height: 100%;
	}

	.glyph.tertiary {
		color: rgb(var(--m3-scheme-on-tertiary-container));
	}

	.glyph.solid {
		color: rgb(var(--bg));
	}

	.dot {
		position: absolute;
		border-radius: 50%;
		background: rgb(var(--fg));
	}

	.d1 {
		top: 8%;
		left: 6%;
		width: 6%;
		height: 6%;
	}

	.d2 {
		right: -6%;
		bottom: 34%;
		width: 3.5%;
		height: 3.5%;
	}

	@media (min-width: 60rem) {
		.welcome {
			max-width: 100rem;
			grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
		}

		.intro {
			container-type: inline-size;
		}

		.name {
			font-size: min(26cqi, 24vh, 13rem);
		}

		.cluster {
			width: min(100%, 60vh, 36rem);
			order: 0;
		}
	}

	@media (max-width: 59.99rem) and (max-height: 40rem) {
		.cluster {
			display: none;
		}
	}
</style>
