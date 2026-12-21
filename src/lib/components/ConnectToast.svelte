<script lang="ts">
	import { toast } from 'svelte-sonner';
	import { press } from '$lib/playerUi';

	type Action = { label: string; onClick: () => void; quiet?: boolean };

	let {
		id,
		title,
		description,
		actions = []
	}: { id: string; title: string; description?: string; actions?: Action[] } = $props();

	function run(action: Action) {
		action.onClick();
		toast.dismiss(id);
	}
</script>

<div class="snackbar" role="status">
	<div class="text">
		<p class="title">{title}</p>
		{#if description}
			<p class="description">{description}</p>
		{/if}
	</div>
	<div class="actions">
		{#each actions as action (action.label)}
			<button
				type="button"
				use:press
				class={['action focus-none', action.quiet && 'quiet']}
				onclick={() => run(action)}
			>
				{action.label}
			</button>
		{/each}
		<button
			type="button"
			use:press
			class="close focus-none"
			aria-label="Dismiss"
			onclick={() => toast.dismiss(id)}
		>
			<svg viewBox="0 0 24 24" aria-hidden="true"
				><path
					fill="currentColor"
					d="M6.4 19L5 17.6l5.6-5.6L5 6.4L6.4 5l5.6 5.6L17.6 5L19 6.4L13.4 12l5.6 5.6l-1.4 1.4l-5.6-5.6z"
				/></svg
			>
		</button>
	</div>
</div>

<style>
	.snackbar {
		display: flex;
		width: min(26rem, calc(100vw - 2rem));
		flex-direction: column;
		gap: 0.25rem;
		padding: 0.875rem 0.5rem 0.5rem 1rem;
		border-radius: 1rem;
		background: rgb(var(--m3-scheme-inverse-surface));
		color: rgb(var(--m3-scheme-inverse-on-surface));
		box-shadow:
			0 3px 6px rgb(0 0 0 / 0.18),
			0 8px 24px rgb(0 0 0 / 0.22);
		font-family: inherit;
	}

	.text {
		display: flex;
		flex-direction: column;
		gap: 0.125rem;
		padding-right: 0.5rem;
	}

	.title {
		font-size: 0.875rem;
		line-height: 1.25rem;
		font-weight: 500;
	}

	.description {
		font-size: 0.8125rem;
		line-height: 1.125rem;
		opacity: 0.75;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: flex-end;
		gap: 0.125rem;
	}

	button {
		position: relative;
		display: inline-grid;
		place-items: center;
		border: none;
		background: none;
		color: inherit;
		font: inherit;
		cursor: pointer;
		isolation: isolate;
		outline: none;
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

	button:hover::before {
		opacity: 0.08;
	}

	button:global([data-pressed])::before {
		opacity: 0.12;
	}

	button:focus-visible {
		outline: 2px solid rgb(var(--m3-scheme-inverse-primary));
		outline-offset: 2px;
	}

	.action {
		height: 2.25rem;
		padding: 0 0.75rem;
		border-radius: 1.125rem;
		color: rgb(var(--m3-scheme-inverse-primary));
		font-size: 0.875rem;
		font-weight: 600;
		white-space: nowrap;
		transition: border-radius var(--m3-util-easing-fast-spatial);
	}

	.action:global([data-pressed]) {
		border-radius: 0.5rem;
	}

	.action.quiet {
		color: inherit;
		font-weight: 500;
		opacity: 0.8;
	}

	.close {
		width: 2.25rem;
		height: 2.25rem;
		border-radius: 1.125rem;
	}

	.close svg {
		width: 1.125rem;
		height: 1.125rem;
	}
</style>
