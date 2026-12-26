<script lang="ts">
	import { PLAYER_ICONS, press } from '#lib/playerUi.ts';
	import SelectMenu from './SelectMenu.svelte';

	let {
		options,
		sortKey = $bindable(),
		descending = $bindable()
	}: {
		options: { id: string; name: string }[];
		sortKey: string;
		descending: boolean;
	} = $props();
</script>

<div class="sort">
	{#if options.length > 1}
		<SelectMenu {options} bind:value={sortKey} label="Sort by" size="pill" class="shrink-0" />
	{/if}
	<button
		type="button"
		use:press
		class={['focus-none', descending && 'flipped']}
		aria-label={descending ? 'Sorted descending' : 'Sorted ascending'}
		title={descending ? 'Descending' : 'Ascending'}
		onclick={() => (descending = !descending)}
	>
		<svg viewBox="0 0 24 24" aria-hidden="true">
			<path fill="currentColor" d={PLAYER_ICONS.arrowUp} />
		</svg>
	</button>
</div>

<style>
	.sort {
		display: flex;
		flex: none;
		align-items: center;
		gap: 0.5rem;
	}

	button {
		position: relative;
		display: grid;
		flex: none;
		width: 2.5rem;
		height: 2.5rem;
		place-items: center;
		border: none;
		border-radius: 1.25rem;
		outline: none;
		background: rgb(var(--m3-scheme-surface-container-highest));
		color: rgb(var(--m3-scheme-on-surface-variant));
		cursor: pointer;
		isolation: isolate;
		transition: border-radius var(--m3-util-easing-fast-spatial);
		-webkit-tap-highlight-color: transparent;
	}

	button::before {
		content: '';
		position: absolute;
		inset: 0;
		z-index: -1;
		border-radius: inherit;
		background: currentColor;
		opacity: 0;
		transition: opacity var(--m3-util-easing);
	}

	@media (hover: hover) {
		button:hover::before {
			opacity: 0.08;
		}
	}

	button:global([data-pressed]) {
		border-radius: 0.625rem;
	}

	button:global([data-pressed])::before {
		opacity: 0.12;
	}

	button:focus-visible {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: 2px;
	}

	svg {
		width: 1.25rem;
		height: 1.25rem;
		transition: rotate var(--m3-util-easing-fast-spatial);
	}

	.flipped svg {
		rotate: 180deg;
	}
</style>
