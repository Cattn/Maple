<script lang="ts">
	import { flip } from 'svelte/animate';
	import { fly, fade } from 'svelte/transition';
	import { easeEmphasizedDecel } from 'm3-svelte';
	import { toasts } from '$lib/toast';
	import Snackbar from './Snackbar.svelte';

	let { bottom = '1rem', right }: { bottom?: string; right?: string } = $props();

	const MAX_VISIBLE = 3;
	const visible = $derived($toasts.slice(-MAX_VISIBLE));
</script>

<section
	class={['snackbars', right !== undefined && 'aside']}
	aria-label="Notifications"
	data-snackbars
	style:bottom
	style:right
>
	{#each visible as item (item.id)}
		<div
			class="slot"
			animate:flip={{ duration: 250 }}
			in:fly={{ y: 24, duration: 320, easing: easeEmphasizedDecel }}
			out:fade={{ duration: 150 }}
		>
			<Snackbar {item} />
		</div>
	{/each}
</section>

<style>
	.snackbars {
		position: fixed;
		left: 50%;
		z-index: 4000;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.5rem;
		pointer-events: none;
		translate: -50% 0;
	}

	.snackbars.aside {
		left: auto;
		align-items: flex-end;
		translate: none;
	}

	.slot {
		pointer-events: auto;
	}
</style>
