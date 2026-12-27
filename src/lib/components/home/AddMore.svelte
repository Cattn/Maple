<script lang="ts">
	import Shape from '#lib/components/wrapped/Shape.svelte';
	import { ICONS as GLYPHS } from '#lib/components/onboarding/types.ts';
	import { createLibrary } from '#lib/library.ts';
	import { press } from '#lib/playerUi.ts';
</script>

<section class="more" aria-labelledby="more-heading">
	<div class="copy">
		<h2 class="title" id="more-heading">Add more music</h2>
		<p>Mixes, albums and more show up here as your library grows.</p>
		<button
			type="button"
			use:press
			class="ob-btn hm-btn primary focus-none"
			onclick={() => createLibrary()}
		>
			<svg viewBox="0 0 24 24" aria-hidden="true"
				><path fill="currentColor" d={GLYPHS.upload} /></svg
			>
			Add music
		</button>
	</div>
	<div class="badge" aria-hidden="true">
		<Shape lobes={12} depth={0.07} color="rgb(var(--m3-scheme-primary))" class="badge-shape" />
		<svg viewBox="0 0 24 24"><path fill="currentColor" d={GLYPHS.note} /></svg>
	</div>
</section>

<style>
	.more {
		display: grid;
		min-width: 0;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		gap: 1.5rem;
		padding: 2rem;
		border-radius: 1.75rem;
		background: rgb(var(--m3-scheme-primary-container));
		color: rgb(var(--m3-scheme-on-primary-container));
	}

	.copy {
		display: flex;
		min-width: 0;
		flex-direction: column;
		align-items: flex-start;
	}

	.title {
		margin: 0;
		font-size: 2rem;
		line-height: 1.2;
		font-weight: 850;
		font-variation-settings: 'wdth' 112;
	}

	p {
		margin: 0.25rem 0 1.25rem;
		font-size: 1rem;
		line-height: 1.5rem;
		text-wrap: pretty;
	}

	.badge {
		display: grid;
		width: 9rem;
		margin-right: 1rem;
		aspect-ratio: 1;
		place-items: center;
		color: rgb(var(--m3-scheme-on-primary));
	}

	.badge > :global(*) {
		grid-area: 1 / 1;
	}

	.badge > :global(.badge-shape) {
		width: 100%;
		height: 100%;
	}

	.badge > svg:last-child {
		position: relative;
		width: 3.75rem;
		height: 3.75rem;
	}

	@container home (width < 38rem) {
		.more {
			padding: 1.25rem;
		}

		.title {
			font-size: 1.5rem;
		}

		.badge {
			display: none;
		}
	}
</style>
