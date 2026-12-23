<script lang="ts">
	import type { HTMLInputAttributes } from 'svelte/elements';
	import { AUTH_ICONS } from './icons';

	let {
		label,
		value = $bindable(''),
		type = 'text',
		error,
		hint,
		describedBy,
		...rest
	}: {
		label: string;
		value?: string;
		type?: 'text' | 'email' | 'password';
		error?: string;
		hint?: string;
		describedBy?: string;
	} & Omit<HTMLInputAttributes, 'value' | 'type'> = $props();

	const id = $props.id();
	let revealed = $state(false);
	let visited = $state(false);

	const problem = $derived(visited ? error : undefined);
	const note = $derived(problem ?? hint);
</script>

<div class="field">
	<div class={['box', problem && 'wrong']}>
		<input
			{...rest}
			{id}
			class="focus-none"
			type={type === 'password' && revealed ? 'text' : type}
			placeholder=" "
			bind:value
			onblur={() => (visited = !!value)}
			aria-invalid={!!problem}
			aria-describedby={[note && `${id}-note`, describedBy].filter(Boolean).join(' ') || undefined}
		/>
		<label for={id}>{label}</label>
		{#if type === 'password'}
			<button
				type="button"
				class="focus-none"
				aria-label={revealed ? 'Hide password' : 'Show password'}
				title={revealed ? 'Hide password' : 'Show password'}
				onclick={() => (revealed = !revealed)}
			>
				<svg viewBox="0 0 24 24" aria-hidden="true">
					<path fill="currentColor" d={revealed ? AUTH_ICONS.hide : AUTH_ICONS.show} />
				</svg>
			</button>
		{/if}
	</div>
	{#if note}
		<p id="{id}-note" class={['note', problem && 'wrong']}>{note}</p>
	{/if}
</div>

<style>
	.field {
		display: flex;
		min-width: 0;
		flex-direction: column;
		gap: 0.375rem;
	}

	.box {
		position: relative;
		display: flex;
		height: 3.75rem;
		align-items: center;
		overflow: hidden;
		border-radius: 1.25rem;
		background: rgb(var(--m3-scheme-surface-container-highest));
		color: rgb(var(--m3-scheme-on-surface-variant));
		transition:
			border-radius var(--m3-util-easing-fast-spatial),
			box-shadow var(--m3-util-easing);
	}

	.box:focus-within {
		border-radius: 0.875rem;
		box-shadow: inset 0 0 0 2px rgb(var(--m3-scheme-primary));
	}

	.box.wrong {
		box-shadow: inset 0 0 0 2px rgb(var(--m3-scheme-error));
	}

	input {
		width: 100%;
		height: 100%;
		min-width: 0;
		flex: 1;
		padding: 1.25rem 1.25rem 0;
		border: none;
		border-radius: inherit;
		outline: none;
		background: none;
		color: rgb(var(--m3-scheme-on-surface));
		font: inherit;
		font-size: 1rem;
		font-weight: 550;
	}

	input:autofill {
		box-shadow:
			inset 0 0 0 2px rgb(var(--m3-scheme-primary) / 0.5),
			inset 0 0 0 100rem rgb(var(--m3-scheme-surface-container-highest));
		caret-color: rgb(var(--m3-scheme-on-surface));
		-webkit-text-fill-color: rgb(var(--m3-scheme-on-surface));
	}

	label {
		position: absolute;
		top: 50%;
		left: 1.25rem;
		font-size: 1rem;
		line-height: 1.25rem;
		font-weight: 550;
		pointer-events: none;
		transform-origin: left top;
		transform: translateY(-50%);
		transition:
			transform var(--m3-util-easing),
			color var(--m3-util-easing);
	}

	input:focus ~ label,
	input:not(:placeholder-shown) ~ label {
		transform: translateY(-1.125rem) scale(0.75);
	}

	input:autofill ~ label {
		transform: translateY(-1.125rem) scale(0.75);
	}

	input:focus ~ label {
		color: rgb(var(--m3-scheme-primary));
	}

	.wrong label,
	.wrong input:focus ~ label,
	.note.wrong {
		color: rgb(var(--m3-scheme-error));
	}

	button {
		display: grid;
		width: 2.75rem;
		height: 2.75rem;
		flex: none;
		place-items: center;
		margin-right: 0.5rem;
		border: none;
		border-radius: 1.375rem;
		background: none;
		color: inherit;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	button:hover {
		background: rgb(var(--m3-scheme-on-surface) / 0.08);
	}

	button:focus-visible {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: -3px;
	}

	svg {
		width: 1.375rem;
		height: 1.375rem;
	}

	.note {
		margin: 0;
		padding-inline: 1.25rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
		line-height: 1.125rem;
	}
</style>
