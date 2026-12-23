<script lang="ts">
	import '$lib/components/wrapped/wrapped.css';
	import '$lib/components/onboarding/onboarding.css';
	import type { Snippet } from 'svelte';
	import { fly } from 'svelte/transition';
	import { easeEmphasizedDecel } from 'm3-svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Shape from '$lib/components/wrapped/Shape.svelte';

	let {
		title,
		lead,
		icon,
		theme = 'primary',
		tabs = false,
		children
	}: {
		title: string;
		lead: string;
		icon: string;
		theme?: 'primary' | 'tertiary-container';
		tabs?: boolean;
		children: Snippet;
	} = $props();

	const TABS = [
		{ path: '/login', label: 'Sign in' },
		{ path: '/register', label: 'Create account' }
	] as const;
</script>

<div class="page">
	<section class="panel">
		<header class="hero wt-{theme}">
			<div class="art" aria-hidden="true">
				<div class="shape s1 w-spin-in" style="--d: 100ms">
					<Shape lobes={12} depth={0.07} color="rgb(var(--accent))" class="turn" />
					{#key icon}
						<svg class="glyph w-pop" style="--d: 350ms" viewBox="0 0 24 24">
							<path fill="currentColor" d={icon} />
						</svg>
					{/key}
				</div>
				<div class="shape s2 w-spin-in" style="--d: 250ms">
					<Shape lobes={6} depth={0.16} color="rgb(var(--pop))" class="turn reverse" />
				</div>
				<div class="shape s3 w-spin-in" style="--d: 400ms">
					<Shape lobes={4} depth={0.22} color="rgb(var(--fg))" class="turn" />
				</div>
			</div>
			{#key title}
				<div class="intro">
					<h1 class="w-display w-rise">{title}</h1>
					<p class="w-rise" style="--d: 90ms">{lead}</p>
				</div>
			{/key}
		</header>

		<div class="side">
			<div class="content">
				{#if tabs}
					<nav class="tabs" aria-label="Account">
						{#each TABS as tab (tab.path)}
							{@const current = page.url.pathname === resolve(tab.path)}
							<a
								href={resolve(...([tab.path + page.url.search] as Parameters<typeof resolve>))}
								class={['focus-none', current && 'on']}
								aria-current={current ? 'page' : undefined}>{tab.label}</a
							>
						{/each}
					</nav>
				{/if}
				{#key title}
					<div class="body" in:fly={{ y: 16, duration: 350, easing: easeEmphasizedDecel }}>
						{@render children()}
					</div>
				{/key}
			</div>
		</div>
	</section>
</div>

<style>
	.page {
		container: auth / inline-size;
		min-height: calc(100dvh - 10rem - env(safe-area-inset-bottom, 0px));
		padding: 0.5rem;
		color: rgb(var(--m3-scheme-on-surface));
	}

	:global(.inset-scrollbar) .page {
		padding: 0;
	}

	.panel {
		display: flex;
		flex-direction: column;
		overflow: hidden;
		border-radius: 1.75rem;
		background: rgb(var(--m3-scheme-surface-container));
	}

	.hero {
		position: relative;
		display: flex;
		min-width: 0;
		min-height: 11rem;
		flex-direction: column;
		justify-content: flex-end;
		overflow: hidden;
		margin: 0.5rem 0.5rem 0;
		padding: 1.25rem;
		border-radius: 1.375rem;
		background: rgb(var(--bg));
		color: rgb(var(--fg));
		container-type: inline-size;
		isolation: isolate;
		transition: background-color var(--m3-util-easing-slow);
	}

	.intro {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	h1,
	.intro p {
		margin: 0;
	}

	h1 {
		max-width: 80%;
		font-size: clamp(2rem, 10cqi, 3rem);
		line-height: 1;
	}

	.intro p {
		max-width: 28rem;
		color: rgb(var(--fg) / 0.86);
		font-size: 1rem;
		line-height: 1.35;
		font-weight: 550;
		text-wrap: pretty;
	}

	.art {
		position: absolute;
		inset: 0;
		z-index: -1;
	}

	.shape {
		position: absolute;
		display: grid;
		aspect-ratio: 1;
		place-items: center;
	}

	.shape > :global(*) {
		grid-area: 1 / 1;
	}

	.shape > :global(.turn) {
		display: block;
		width: 100%;
		height: 100%;
		animation: w-spin 38s linear infinite;
	}

	.shape > :global(.turn.reverse) {
		animation-direction: reverse;
		animation-duration: 26s;
	}

	.glyph {
		position: relative;
		z-index: 1;
		width: 42%;
		height: 42%;
		color: rgb(var(--on-accent));
	}

	.s1 {
		top: -1.25rem;
		right: -1rem;
		width: 6.75rem;
	}

	.s2 {
		display: none;
	}

	.s3 {
		top: 0.625rem;
		right: 6.25rem;
		width: 1.75rem;
	}

	.side {
		display: grid;
		min-width: 0;
		flex: 1;
		justify-items: center;
		padding: 1rem;
	}

	.content,
	.body {
		display: flex;
		width: 100%;
		min-width: 0;
		flex-direction: column;
		gap: 1.25rem;
	}

	.content {
		max-width: 26rem;
	}

	.tabs {
		display: flex;
		gap: 0.25rem;
	}

	.tabs a {
		display: grid;
		height: 3rem;
		min-width: 0;
		flex: 1 1 0;
		place-items: center;
		background: rgb(var(--m3-scheme-surface-container-highest));
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.9375rem;
		font-weight: 700;
		text-decoration: none;
		white-space: nowrap;
		transition:
			border-radius var(--m3-util-easing-spatial),
			background-color var(--m3-util-easing),
			color var(--m3-util-easing);
		-webkit-tap-highlight-color: transparent;
	}

	.tabs a:first-child {
		border-radius: 1.5rem 0.625rem 0.625rem 1.5rem;
	}

	.tabs a:last-child {
		border-radius: 0.625rem 1.5rem 1.5rem 0.625rem;
	}

	.tabs a:hover {
		color: rgb(var(--m3-scheme-on-surface));
	}

	.tabs a.on {
		border-radius: 1.5rem;
		background: rgb(var(--m3-scheme-secondary-container));
		color: rgb(var(--m3-scheme-on-secondary-container));
	}

	.tabs a:focus-visible {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: 2px;
	}

	.body :global(form) {
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}

	.body :global(.auth-actions) {
		display: flex;
		gap: 0.25rem;
		margin-top: 0.25rem;
	}

	.body :global(.auth-actions .ob-btn) {
		flex: 1 1 0;
		padding-inline: 1rem;
	}

	.body :global(.auth-actions .ob-btn.primary) {
		flex-grow: 1.8;
	}

	.body :global(.auth-actions .ob-btn:not(:only-child):first-child) {
		border-radius: 1.75rem 0.625rem 0.625rem 1.75rem;
	}

	.body :global(.auth-actions .ob-btn:not(:only-child):last-child) {
		border-radius: 0.625rem 1.75rem 1.75rem 0.625rem;
	}

	.body :global(.auth-actions .ob-btn[data-pressed]) {
		flex-grow: 2.2;
		border-radius: 1.75rem;
	}

	.body :global(.auth-link) {
		align-self: center;
		padding: 0.5rem 0.875rem;
		border: none;
		border-radius: 1.125rem;
		background: none;
		color: rgb(var(--m3-scheme-primary));
		font: inherit;
		font-size: 0.875rem;
		line-height: 1.25rem;
		font-weight: 650;
		text-decoration: none;
		cursor: pointer;
	}

	.body :global(.auth-link:hover) {
		background: rgb(var(--m3-scheme-primary) / 0.08);
	}

	.body :global(.auth-link:focus-visible) {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: 0;
	}

	.body :global(.auth-problem),
	.body :global(.auth-status) {
		margin: 0;
		padding: 0.75rem 1.25rem;
		border-radius: 1.25rem;
		font-size: 0.875rem;
		line-height: 1.25rem;
		font-weight: 550;
	}

	.body :global(.auth-problem) {
		background: rgb(var(--m3-scheme-error-container));
		color: rgb(var(--m3-scheme-on-error-container));
	}

	.body :global(.auth-status) {
		background: rgb(var(--m3-scheme-surface-container-highest));
		color: rgb(var(--m3-scheme-on-surface));
	}

	@media (min-width: 48rem) {
		.page {
			min-height: calc(100dvh - 7rem);
			padding-bottom: 0;
		}
	}

	@container auth (min-width: 48rem) {
		.panel {
			min-height: calc(100dvh - 7.5rem);
			flex-direction: row;
		}

		.hero {
			flex: 1.15 1 0;
			justify-content: flex-start;
			margin: 0.5rem 0 0.5rem 0.5rem;
			padding: clamp(1.75rem, 4cqi, 3.5rem);
		}

		.intro {
			gap: 1rem;
		}

		h1 {
			max-width: none;
			font-size: clamp(2.5rem, min(12.5cqi, 14vh), 6.5rem);
		}

		.intro p {
			font-size: clamp(1.0625rem, 2.6cqi, 1.375rem);
		}

		.s1 {
			--size: min(64cqi, 52vh);
			top: auto;
			right: calc(var(--size) * -0.12);
			bottom: calc(var(--size) * -0.16);
			width: var(--size);
		}

		.s2 {
			--size: min(24cqi, 20vh);
			display: grid;
			top: auto;
			right: min(46cqi, 38vh);
			bottom: 5%;
			width: var(--size);
		}

		.s3 {
			top: auto;
			right: 5%;
			bottom: min(52cqi, 43vh);
			width: min(13cqi, 11vh);
		}

		.side {
			flex: 1 1 0;
			align-items: center;
			padding: 2rem;
		}
	}
</style>
