<script lang="ts">
	import { resolve } from '$app/paths';
	import Shape from '#lib/components/wrapped/Shape.svelte';
	import { ICONS as GLYPHS } from '#lib/components/onboarding/types.ts';

	let {
		path,
		icon,
		title,
		line,
		accent = false,
		class: className = ''
	}: {
		path: '/login' | '/wrapped';
		icon: string;
		title: string;
		line: string;
		accent?: boolean;
		class?: string;
	} = $props();
</script>

<a href={resolve(path)} class={['banner focus-none', accent && 'accent', className]}>
	<span class="badge" aria-hidden="true">
		<Shape lobes={9} depth={0.1} color="rgb(var(--m3-scheme-primary))" class="badge-shape" />
		<svg viewBox="0 0 24 24"><path fill="currentColor" d={icon} /></svg>
	</span>
	<span class="copy">
		<span class="name">{title}</span>
		<span class="line">{line}</span>
	</span>
	<svg class="go" viewBox="0 0 24 24" aria-hidden="true"
		><path fill="currentColor" d={GLYPHS.forward} /></svg
	>
</a>

<style>
	.banner {
		position: relative;
		display: flex;
		min-width: 0;
		align-items: center;
		gap: 1rem;
		padding: 0.875rem 1.25rem 0.875rem 1rem;
		border-radius: 1.75rem;
		background: rgb(var(--m3-scheme-surface-container));
		color: rgb(var(--m3-scheme-on-surface));
		text-decoration: none;
		isolation: isolate;
		outline: none;
	}

	.banner.accent {
		background: rgb(var(--m3-scheme-primary-container));
		color: rgb(var(--m3-scheme-on-primary-container));
	}

	.banner::before {
		content: '';
		position: absolute;
		inset: 0;
		z-index: -1;
		border-radius: inherit;
		background: currentColor;
		opacity: 0;
		transition: opacity var(--m3-util-easing);
	}

	.banner:hover::before {
		opacity: 0.06;
	}

	.banner:active::before {
		opacity: 0.12;
	}

	.banner:focus-visible {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: 2px;
	}

	.badge {
		display: grid;
		flex: none;
		width: 3.25rem;
		height: 3.25rem;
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
		width: 1.5rem;
		height: 1.5rem;
	}

	.copy {
		display: flex;
		min-width: 0;
		flex: 1;
		flex-direction: column;
	}

	.name {
		font-size: 1.0625rem;
		line-height: 1.5rem;
		font-weight: 700;
	}

	.line {
		font-size: 0.875rem;
		line-height: 1.25rem;
		opacity: 0.82;
		text-wrap: pretty;
	}

	.go {
		flex: none;
		width: 1.5rem;
		height: 1.5rem;
	}
</style>
