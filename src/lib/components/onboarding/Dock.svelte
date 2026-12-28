<script lang="ts">
	import { cubicOut } from 'svelte/easing';
	import { Tween } from 'svelte/motion';
	import WaveSeek from '#lib/components/WaveSeek.svelte';
	import Shape from '#lib/components/wrapped/Shape.svelte';
	import { PLAYER_ICONS, press } from '#lib/playerUi.ts';
	import { ICONS } from './types';

	let {
		index,
		total,
		title,
		status,
		icon: stepIcon,
		action,
		last,
		onBack,
		onNext,
		onSkip
	}: {
		index: number;
		total: number;
		title: string;
		status: string;
		icon: string;
		action: string;
		last: boolean;
		onBack: () => void;
		onNext: () => void;
		onSkip: () => void;
	} = $props();

	const progress = Tween.of(() => index + 1, {
		duration: 700,
		easing: cubicOut
	});
</script>

{#snippet icon(d: string)}
	<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" {d} /></svg>
{/snippet}

<nav class="dock" aria-label="Setup">
	<div class="meta">
		<div class="art" aria-hidden="true">
			<Shape
				lobes={5 + index}
				depth={0.12}
				color="rgb(var(--m3-scheme-on-primary-container) / 0.16)"
				class="art-shape"
			/>
			{#key stepIcon}
				<span class="pop">{@render icon(stepIcon)}</span>
			{/key}
		</div>
		<div class="text">
			<p class="title">{title}</p>
			<p class="status">{status}</p>
		</div>
	</div>

	<div class="center">
		<div class="group">
			{#if index > 0}
				<button
					type="button"
					use:press
					class="back"
					aria-label="Back"
					title="Back"
					onclick={onBack}
				>
					{@render icon(PLAYER_ICONS.back)}
				</button>
			{/if}
			<button type="button" use:press class={['next', index > 0 && 'joined']} onclick={onNext}>
				{#key action}
					<span class="pop">{action}</span>
				{/key}
				{@render icon(last ? PLAYER_ICONS.play : ICONS.forward)}
			</button>
		</div>
		<div class="seek" aria-hidden="true">
			<span>{index + 1}</span>
			<div inert>
				<WaveSeek value={progress.current} max={total} playing />
			</div>
			<span>{total}</span>
		</div>
	</div>

	<div class="actions">
		{#if !last}
			<button type="button" use:press class="skip" onclick={onSkip}>Skip setup</button>
		{/if}
	</div>
</nav>

<style>
	.dock {
		position: absolute;
		right: 0.5rem;
		bottom: calc(0.5rem + env(safe-area-inset-bottom, 0px));
		left: 0.5rem;
		z-index: 10;
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		gap: 0.25rem 1rem;
		padding: 0.75rem;
		border-radius: 1.75rem;
		background: rgb(var(--m3-scheme-surface-container));
		color: rgb(var(--m3-scheme-on-surface));
	}

	.meta {
		display: flex;
		min-width: 0;
		align-items: center;
		gap: 1rem;
		padding-left: 0.375rem;
	}

	.art {
		display: none;
		flex: none;
		width: 4.5rem;
		height: 4.5rem;
		place-items: center;
		overflow: hidden;
		border-radius: 1rem;
		background: rgb(var(--m3-scheme-primary-container));
		color: rgb(var(--m3-scheme-on-primary-container));
	}

	.art > :global(*) {
		grid-area: 1 / 1;
	}

	.art > :global(.art-shape) {
		width: 88%;
		height: 88%;
		animation: w-spin 30s linear infinite;
	}

	.art svg {
		width: 2rem;
		height: 2rem;
	}

	.text {
		min-width: 0;
	}

	.title,
	.status {
		overflow: hidden;
		margin: 0;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.title {
		color: rgb(var(--m3-scheme-primary));
		font-size: 1rem;
		line-height: 1.25rem;
		font-weight: 1000;
		font-variation-settings:
			'wdth' 140,
			'GRAD' 82,
			'YTLC' 514;
	}

	.status {
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.9375rem;
		line-height: 1.25rem;
		font-weight: 650;
		font-variation-settings:
			'slnt' -7,
			'wdth' 60,
			'GRAD' 100;
	}

	.center {
		display: flex;
		min-width: 0;
		grid-column: 1 / -1;
		grid-row: 2;
		flex-direction: column;
		gap: 0.375rem;
	}

	.group {
		display: flex;
		align-items: center;
		gap: 0.25rem;
	}

	button {
		position: relative;
		display: flex;
		min-width: 0;
		align-items: center;
		justify-content: center;
		gap: 0.625rem;
		border: none;
		background: none;
		color: inherit;
		font: inherit;
		font-weight: 750;
		white-space: nowrap;
		cursor: pointer;
		isolation: isolate;
		outline: none;
		-webkit-tap-highlight-color: transparent;
		transition:
			flex-grow var(--m3-util-easing-fast-spatial),
			border-radius var(--m3-util-easing-spatial);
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

		.back:hover {
			border-radius: 1.75rem;
		}
	}

	button:global([data-pressed])::before {
		opacity: 0.12;
	}

	button:focus-visible {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: 2px;
	}

	button svg {
		flex: none;
		width: 1.5rem;
		height: 1.5rem;
	}

	.back {
		height: 3.5rem;
		flex: 1 1 0;
		border-radius: 1.75rem 0.625rem 0.625rem 1.75rem;
		background: rgb(var(--m3-scheme-secondary-container));
		color: rgb(var(--m3-scheme-on-secondary-container));
		animation: back-in 420ms cubic-bezier(0.34, 1.56, 0.64, 1);
	}

	.back:global([data-pressed]) {
		flex-grow: 1.45;
		border-radius: 1.75rem;
	}

	.next {
		height: 3.5rem;
		flex: 3.2 1 0;
		border-radius: 1.75rem;
		background: rgb(var(--m3-scheme-primary));
		color: rgb(var(--m3-scheme-on-primary));
		font-size: 1.0625rem;
		font-variation-settings: 'wdth' 118;
	}

	.next.joined {
		border-radius: 0.625rem 1.75rem 1.75rem 0.625rem;
	}

	.next:global([data-pressed]) {
		flex-grow: 4;
		border-radius: 0.875rem;
	}

	.skip {
		height: 2.5rem;
		padding-inline: 1rem;
		border-radius: 1.25rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.875rem;
	}

	.skip:global([data-pressed]) {
		border-radius: 0.5rem;
	}

	.actions {
		display: flex;
		min-height: 2.5rem;
		align-items: center;
		justify-content: flex-end;
	}

	.seek {
		display: grid;
		grid-template-columns: 1rem minmax(0, 1fr) 1rem;
		align-items: center;
		gap: 0.375rem;
		padding-inline: 0.375rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.75rem;
		line-height: 1rem;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		text-align: center;
	}

	.pop {
		display: grid;
		place-items: center;
		animation: pop 420ms cubic-bezier(0.34, 1.56, 0.64, 1);
	}

	@keyframes pop {
		from {
			opacity: 0.4;
			scale: 0.7;
		}
	}

	@keyframes back-in {
		from {
			flex-grow: 0.01;
			opacity: 0;
		}
	}

	@media (min-width: 48rem) {
		.dock {
			grid-template-columns: minmax(0, 1fr) clamp(20rem, 42vw, 32rem) minmax(0, 1fr);
			gap: 1.5rem;
			height: 6rem;
			padding: 0.75rem 1.25rem 0.75rem 0.75rem;
		}

		.meta {
			padding-left: 0;
		}

		.art {
			display: grid;
		}

		.title {
			font-size: 1.25rem;
			line-height: 1.5rem;
		}

		.status {
			font-size: 1rem;
		}

		.center {
			grid-column: auto;
			grid-row: auto;
			gap: 0.25rem;
		}
	}

	@media (min-width: 48rem) and (max-width: 59.99rem) {
		.text {
			display: none;
		}
	}
</style>
