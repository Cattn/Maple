<script lang="ts">
	import { flip } from 'svelte/animate';
	import { fly, fade } from 'svelte/transition';
	import { easeEmphasizedDecel } from 'm3-svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { toasts } from '#lib/toast.ts';
	import Snackbar from './Snackbar.svelte';

	let { bottom = '1rem', right }: { bottom?: string; right?: string } = $props();

	const desktop = new MediaQuery('min-width: 768px');
	const visible = $derived($toasts.slice(desktop.current ? -3 : -1));
	let height = $state(0);

	$effect(() => {
		const root = document.documentElement;
		root.style.setProperty('--snackbar-stack', visible.length && height ? `${height + 8}px` : '0px');
		return () => root.style.removeProperty('--snackbar-stack');
	});
</script>

<section
	class={['snackbars', right !== undefined && 'aside']}
	aria-label="Notifications"
	data-snackbars
	style:--snackbar-bottom={bottom}
	style:right
	bind:offsetHeight={height}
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
		bottom: var(--snackbar-bottom);
		left: 50%;
		z-index: 4000;
		display: flex;
		width: min(26rem, calc(100vw - 1rem));
		flex-direction: column;
		align-items: stretch;
		gap: 0.5rem;
		pointer-events: none;
		translate: -50% 0;
	}

	.snackbars.aside {
		left: auto;
		translate: none;
	}

	.slot {
		pointer-events: auto;
	}

	@media (max-width: 767px) {
		.snackbars {
			width: calc(100vw - 1rem);
		}

		:global(html.mobile-player-open) .snackbars {
			bottom: calc(1rem + env(safe-area-inset-bottom, 0px));
		}
	}

	:global(.mobile-fab) {
		translate: 0 calc(-1 * var(--snackbar-stack, 0px));
		transition: translate 250ms cubic-bezier(0.2, 0, 0, 1);
	}
</style>
