<script lang="ts">
	import { PLAYER_ICONS } from '#lib/playerUi.ts';

	let {
		value = $bindable(''),
		placeholder = 'Search',
		label = placeholder,
		class: className = ''
	}: {
		value?: string;
		placeholder?: string;
		label?: string;
		class?: string;
	} = $props();

	let input = $state<HTMLInputElement>();

	export function focus() {
		input?.focus();
	}

	function onkeydown(event: KeyboardEvent) {
		if (event.key !== 'Escape' || !value) return;
		event.preventDefault();
		event.stopPropagation();
		value = '';
	}
</script>

<label class={['search', className]}>
	<svg viewBox="0 0 24 24" aria-hidden="true">
		<path fill="currentColor" d={PLAYER_ICONS.search} />
	</svg>
	<input
		class="focus-none"
		bind:this={input}
		bind:value
		type="search"
		{placeholder}
		aria-label={label}
		{onkeydown}
	/>
</label>

<style>
	.search {
		display: flex;
		width: 13rem;
		min-width: 0;
		height: 2.5rem;
		align-items: center;
		gap: 0.5rem;
		padding: 0 0.875rem;
		border-radius: 1.25rem;
		background: rgb(var(--m3-scheme-surface-container-highest));
		color: rgb(var(--m3-scheme-on-surface-variant));
		cursor: text;
	}

	.search:focus-within {
		box-shadow: inset 0 0 0 2px rgb(var(--m3-scheme-primary));
	}

	svg {
		flex: none;
		width: 1.25rem;
		height: 1.25rem;
	}

	input {
		width: 100%;
		min-width: 0;
		border: none;
		outline: none;
		background: none;
		color: rgb(var(--m3-scheme-on-surface));
		font: inherit;
		font-size: 0.875rem;
	}

	input::placeholder {
		color: rgb(var(--m3-scheme-on-surface-variant));
	}

	@media (width < 48rem) {
		input {
			font-size: 1rem;
		}
	}
</style>
