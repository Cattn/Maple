<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { fade, scale } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import { prefersReducedMotion } from 'svelte/motion';
	import { isLoggedIn } from '#lib/store.ts';
	import { createLibrary } from '#lib/library.ts';
	import { NAV_ICONS, NAV_ROUTES, isRouteActive } from '#lib/navigation.ts';

	const tabs = NAV_ROUTES.slice(0, 3);
	const extras = NAV_ROUTES.slice(3);
	const closeIcon =
		'M12 13.4l-4.9 4.9q-.275.275-.7.275t-.7-.275t-.275-.7t.275-.7l4.9-4.9l-4.9-4.9q-.275-.275-.275-.7t.275-.7t.7-.275t.7.275l4.9 4.9l4.9-4.9q.275-.275.7-.275t.7.275t.275.7t-.275.7L13.4 12l4.9 4.9q.275.275.275.7t-.275.7t-.7.275t-.7-.275z';

	let moreOpen = $state(false);

	const pathname = $derived(page.url.pathname);
	const tabIndex = $derived(tabs.findIndex((route) => isRouteActive(pathname, route.path)));
	const extraActive = $derived(extras.some((route) => isRouteActive(pathname, route.path)));
	const indicatorIndex = $derived(moreOpen || (tabIndex < 0 && extraActive) ? 3 : tabIndex);
	const motion = $derived(prefersReducedMotion.current ? 0 : 1);

	$effect(() => {
		void pathname;
		moreOpen = false;
	});

	function upload() {
		moreOpen = false;
		createLibrary();
	}
</script>

<svelte:window
	onkeydown={(e) => {
		if (moreOpen && e.key === 'Escape') moreOpen = false;
	}}
/>

{#if moreOpen}
	<button
		type="button"
		class="dismiss focus-none"
		aria-label="Close menu"
		onclick={() => (moreOpen = false)}
		transition:fade={{ duration: 160 * motion }}
	></button>
	<nav
		id="more-menu"
		class="menu"
		aria-label="More"
		transition:scale={{ start: 0.92, duration: 160 * motion, easing: cubicOut }}
	>
		{#each extras as route (route.path)}
			{@const active = isRouteActive(pathname, route.path)}
			<a
				href={resolve(route.path)}
				class={['row focus-none', active && 'active']}
				aria-current={active ? 'page' : undefined}
				onclick={() => (moreOpen = false)}
			>
				<svg viewBox={route.viewBox} aria-hidden="true">
					<path fill="currentColor" d={route.d} />
				</svg>
				{route.label}
			</a>
		{/each}
		<div class="divider"></div>
		<button type="button" class="row focus-none" onclick={upload}>
			<svg viewBox={NAV_ICONS.upload.viewBox} aria-hidden="true">
				<path fill="currentColor" d={NAV_ICONS.upload.d} />
			</svg>
			Upload music
		</button>
		{#if !$isLoggedIn}
			<a href={resolve('/login')} class="row focus-none" onclick={() => (moreOpen = false)}>
				<svg viewBox={NAV_ICONS.login.viewBox} aria-hidden="true">
					<path fill="currentColor" d={NAV_ICONS.login.d} />
				</svg>
				Sign in
			</a>
		{/if}
	</nav>
{/if}

<nav class="bar" aria-label="Main">
	<div class="tabs" style:--index={Math.max(indicatorIndex, 0)}>
		<span class={['indicator', indicatorIndex < 0 && 'hidden-indicator']} aria-hidden="true"></span>
		{#each tabs as route, i (route.path)}
			<a
				href={resolve(route.path)}
				class={['tab focus-none', indicatorIndex === i && 'active']}
				aria-current={tabIndex === i ? 'page' : undefined}
			>
				<span class="pill">
					<svg viewBox={route.viewBox} aria-hidden="true">
						<path fill="currentColor" d={route.d} />
					</svg>
				</span>
				<span class="label">{route.label}</span>
			</a>
		{/each}
		<button
			type="button"
			class={['tab focus-none', indicatorIndex === 3 && 'active']}
			aria-expanded={moreOpen}
			aria-controls="more-menu"
			onclick={() => (moreOpen = !moreOpen)}
		>
			<span class="pill">
				<span class={['more-icon', moreOpen && 'open']}>
					<svg class="dots" viewBox={NAV_ICONS.more.viewBox} aria-hidden="true">
						<path fill="currentColor" d={NAV_ICONS.more.d} />
					</svg>
					<svg class="close" viewBox="0 0 24 24" aria-hidden="true">
						<path fill="currentColor" d={closeIcon} />
					</svg>
				</span>
			</span>
			<span class="label">More</span>
		</button>
	</div>
</nav>

<style>
	.bar {
		position: fixed;
		inset-inline: 0;
		bottom: 0;
		z-index: 50;
		background: rgb(var(--m3-scheme-surface-container));
		padding-bottom: env(safe-area-inset-bottom, 0px);
	}

	.tabs {
		position: relative;
		display: grid;
		height: 5rem;
		grid-template-columns: repeat(4, minmax(0, 1fr));
	}

	.indicator {
		position: absolute;
		top: 0.75rem;
		left: 0;
		width: 25%;
		height: 2rem;
		transform: translateX(calc(var(--index) * 100%));
		transition:
			transform var(--m3-util-easing-spatial),
			opacity var(--m3-util-easing),
			scale var(--m3-util-easing-fast-spatial);
	}

	.indicator::before {
		content: '';
		position: absolute;
		inset-block: 0;
		left: 50%;
		width: 4rem;
		margin-left: -2rem;
		border-radius: 999px;
		background: rgb(var(--m3-scheme-secondary-container));
	}

	.hidden-indicator {
		opacity: 0;
		scale: 0.4 1;
	}

	.tab {
		position: relative;
		display: flex;
		min-width: 0;
		flex-direction: column;
		align-items: center;
		gap: 0.25rem;
		border: none;
		background: none;
		padding: 0.75rem 0 0;
		color: rgb(var(--m3-scheme-on-surface-variant));
		font: inherit;
		text-decoration: none;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.pill {
		position: relative;
		display: grid;
		width: 4rem;
		height: 2rem;
		place-items: center;
		border-radius: 999px;
		transition: transform var(--m3-util-easing-fast-spatial);
	}

	.pill::before {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: inherit;
		background: currentColor;
		opacity: 0;
		transition: opacity var(--m3-util-easing);
	}

	.pill svg {
		position: relative;
		width: 1.5rem;
		height: 1.5rem;
	}

	.label {
		font-size: 0.75rem;
		line-height: 1rem;
		font-weight: 500;
		letter-spacing: 0.01em;
		white-space: nowrap;
		transition:
			font-weight var(--m3-util-easing-slow),
			color var(--m3-util-easing);
	}

	.tab:active .pill {
		transform: scale(0.9);
	}

	.tab:active .pill::before {
		opacity: 0.12;
	}

	@media (hover: hover) {
		.tab:hover .pill::before {
			opacity: 0.08;
		}
	}

	.tab:focus-visible .pill {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: 2px;
	}

	.tab.active {
		color: rgb(var(--m3-scheme-on-secondary-container));
	}

	.tab.active .label {
		font-weight: 800;
		color: rgb(var(--m3-scheme-on-surface));
	}

	.tab.active .pill > svg {
		animation: icon-pop 450ms cubic-bezier(0.34, 1.56, 0.64, 1);
	}

	.more-icon {
		position: relative;
		display: grid;
		width: 1.5rem;
		height: 1.5rem;
	}

	.more-icon svg {
		grid-area: 1 / 1;
		width: 100%;
		height: 100%;
		transition:
			opacity var(--m3-util-easing),
			rotate var(--m3-util-easing-fast-spatial),
			scale var(--m3-util-easing-fast-spatial);
	}

	.more-icon .close {
		opacity: 0;
		rotate: -90deg;
		scale: 0.6;
	}

	.more-icon.open .dots {
		opacity: 0;
		rotate: 90deg;
		scale: 0.6;
	}

	.more-icon.open .close {
		opacity: 1;
		rotate: 0deg;
		scale: 1;
	}

	@keyframes icon-pop {
		0% {
			scale: 0.7;
		}
		60% {
			scale: 1.15;
		}
		100% {
			scale: 1;
		}
	}

	.dismiss {
		position: fixed;
		inset: 0;
		z-index: 45;
		border: none;
		background: rgb(var(--m3-scheme-scrim) / 0.32);
		cursor: default;
		-webkit-tap-highlight-color: transparent;
	}

	.menu {
		position: fixed;
		right: 0.5rem;
		bottom: calc(5.5rem + env(safe-area-inset-bottom, 0px));
		z-index: 46;
		display: flex;
		min-width: 13rem;
		flex-direction: column;
		border: 1px solid rgb(var(--m3-scheme-outline-variant) / 0.6);
		border-radius: 1rem;
		background: rgb(var(--m3-scheme-surface-container-highest));
		padding: 0.25rem;
		box-shadow:
			0 2px 6px rgb(var(--m3-scheme-shadow) / 0.3),
			0 12px 32px 4px rgb(var(--m3-scheme-shadow) / 0.35);
		transform-origin: bottom right;
	}

	.row {
		position: relative;
		display: flex;
		height: 3rem;
		align-items: center;
		gap: 0.75rem;
		border: none;
		border-radius: 0.75rem;
		background: none;
		padding: 0 0.75rem;
		color: rgb(var(--m3-scheme-on-surface));
		font: inherit;
		font-size: 0.875rem;
		font-weight: 500;
		text-align: left;
		text-decoration: none;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.row::before {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: inherit;
		background: currentColor;
		opacity: 0;
		transition: opacity var(--m3-util-easing);
	}

	.row svg {
		width: 1.25rem;
		height: 1.25rem;
		flex: none;
		color: rgb(var(--m3-scheme-on-surface-variant));
	}

	.row.active {
		background: rgb(var(--m3-scheme-secondary-container));
		color: rgb(var(--m3-scheme-on-secondary-container));
		font-weight: 700;
	}

	.row.active svg {
		color: currentColor;
	}

	.row:active::before {
		opacity: 0.12;
	}

	@media (hover: hover) {
		.row:hover::before {
			opacity: 0.08;
		}
	}

	.row:focus-visible {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: -3px;
	}

	.divider {
		height: 1px;
		margin: 0.25rem 0.75rem;
		background: rgb(var(--m3-scheme-outline-variant));
	}

	@media (prefers-reduced-motion: reduce) {
		.indicator,
		.pill,
		.more-icon svg,
		.row::before {
			transition: none;
		}

		.tab.active .pill > svg {
			animation: none;
		}
	}
</style>
