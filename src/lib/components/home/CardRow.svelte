<script lang="ts">
	import CollectionCard from '#lib/components/CollectionCard.svelte';
	import type { Snippet } from 'svelte';
	import type { HomeCard } from '#lib/home.ts';

	let {
		heading,
		cards,
		wrap = false,
		actions
	}: { heading: string; cards: HomeCard[]; wrap?: boolean; actions?: Snippet } = $props();

	const uid = $props.id();
	const MIN_CARD = 176;
	const GAP = 4;

	let width = $state(0);
	const carousel = $derived(width > 0 && width < 640 && !wrap);
	const columns = $derived(Math.max(2, Math.floor((width + GAP) / (MIN_CARD + GAP))));
	const shown = $derived(carousel || wrap ? cards : cards.slice(0, columns));
</script>

<section class="hm-panel" aria-labelledby="{uid}-heading">
	<div class="hm-head">
		<h2 class="hm-title" id="{uid}-heading">{heading}</h2>
		{@render actions?.()}
	</div>
	<ul class={[carousel && 'carousel']} style:--columns={columns} bind:clientWidth={width}>
		{#each width ? shown : [] as card (card.item.id)}
			<li><CollectionCard {...card} /></li>
		{/each}
	</ul>
</section>

<style>
	ul {
		display: grid;
		min-height: 12rem;
		grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
		gap: 0.25rem;
		margin: 0 0.625rem 0.625rem;
		padding: 0;
		list-style: none;
	}

	li {
		min-width: 0;
	}

	.carousel {
		grid-auto-columns: 9.75rem;
		grid-auto-flow: column;
		grid-template-columns: none;
		gap: 0;
		margin: 0;
		padding-inline: 0.25rem;
		overflow-x: auto;
		overscroll-behavior-x: contain;
		scroll-padding-inline: 0.25rem;
		scroll-snap-type: x proximity;
		scrollbar-width: none;
	}

	.carousel::-webkit-scrollbar {
		display: none;
	}

	.carousel li {
		scroll-snap-align: start;
	}
</style>
