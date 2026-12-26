<script lang="ts">
	import { press } from '#lib/playerUi.ts';
	import { actionsOf, pauseToast, resumeToast, toast, type ToastAction, type ToastItem } from '#lib/toast.ts';

	let { item }: { item: ToastItem } = $props();

	const actions = $derived(actionsOf(item));
	const closable = $derived(item.dismissable !== false);
	const extra = $derived(item.componentProps ?? {});

	function run(action: ToastAction, event: MouseEvent) {
		action.onClick(event);
		if (!event.defaultPrevented) toast.dismiss(item.id);
	}
</script>

{#snippet closeButton()}
	<button type="button" use:press class="close focus-none" aria-label="Dismiss" onclick={() => toast.dismiss(item.id)}>
		<svg viewBox="0 0 24 24" aria-hidden="true"
			><path
				fill="currentColor"
				d="M6.4 19L5 17.6l5.6-5.6L5 6.4L6.4 5l5.6 5.6L17.6 5L19 6.4L13.4 12l5.6 5.6l-1.4 1.4l-5.6-5.6z"
			/></svg
		>
	</button>
{/snippet}

<div
	class={['snackbar', item.kind === 'error' && 'error', !actions.length && 'compact']}
	role={item.kind === 'error' ? 'alert' : 'status'}
	onmouseenter={() => pauseToast(item.id)}
	onmouseleave={() => resumeToast(item.id)}
	onfocusin={() => pauseToast(item.id)}
	onfocusout={() => resumeToast(item.id)}
>
	<div class="row">
		<div class="text">
			<div class="title">
				{#if typeof item.title === 'string'}{item.title}{:else}<item.title {...extra} />{/if}
			</div>
			{#if item.description}
				<div class="description">
					{#if typeof item.description === 'string'}{item.description}{:else}<item.description {...extra} />{/if}
				</div>
			{/if}
		</div>
		{#if !actions.length && closable}
			{@render closeButton()}
		{/if}
	</div>
	{#if actions.length}
		<div class="actions">
			{#each actions as action (action.label)}
				<button
					type="button"
					use:press
					class={['action focus-none', action.quiet && 'quiet']}
					onclick={(event) => run(action, event)}
				>
					{action.label}
				</button>
			{/each}
			{#if closable}
				{@render closeButton()}
			{/if}
		</div>
	{/if}
</div>

<style>
	.snackbar {
		display: flex;
		width: 100%;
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

	.snackbar.compact {
		padding-bottom: 0.875rem;
	}

	.snackbar.compact .row {
		margin-block: -0.375rem;
	}

	.snackbar.error {
		background: rgb(var(--m3-scheme-error-container));
		color: rgb(var(--m3-scheme-on-error-container));
	}

	.snackbar.error .action:not(.quiet) {
		color: inherit;
		text-decoration: underline;
		text-underline-offset: 0.2em;
	}

	.row {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.text {
		display: flex;
		min-width: 0;
		flex: 1;
		flex-direction: column;
		gap: 0.125rem;
		padding: 0.375rem 0.5rem 0.375rem 0;
		overflow-wrap: anywhere;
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

	@media (max-width: 767px) {
		.snackbar {
			padding: 0.625rem 0.375rem 0.375rem 1rem;
			border-radius: 0.875rem;
		}

		.snackbar.compact {
			padding-block: 0.625rem;
		}
	}
</style>
