<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { createLibrary } from '#lib/library.ts';
	import { SavedUser, isLoggedIn } from '#lib/store.ts';
	import { NAV_ICONS, NAV_ROUTES, isRouteActive } from '#lib/navigation.ts';

	const activeIndex = $derived(NAV_ROUTES.findIndex((route) => isRouteActive(page.url.pathname, route.path)));
</script>

<nav class="rail hidden md:flex" aria-label="Main">
	<div class="panel">
		<button
			type="button"
			class="fab focus-none"
			aria-label="Upload music"
			title="Upload music"
			onclick={() => createLibrary()}
		>
			<svg viewBox={NAV_ICONS.upload.viewBox} aria-hidden="true">
				<path fill="currentColor" d={NAV_ICONS.upload.d} />
			</svg>
		</button>

		<div class="items">
			<div class="list" style:--index={Math.max(activeIndex, 0)}>
				<span class={['indicator', activeIndex < 0 && 'hidden-indicator']} aria-hidden="true"
				></span>
				{#each NAV_ROUTES as route, i (route.path)}
					<a
						href={resolve(route.path)}
						class={['item focus-none', i === activeIndex && 'active']}
						aria-current={i === activeIndex ? 'page' : undefined}
					>
						<span class="pill">
							<svg viewBox={route.viewBox} aria-hidden="true">
								<path fill="currentColor" d={route.d} />
							</svg>
						</span>
						<span class="label">{route.label}</span>
					</a>
				{/each}
			</div>
		</div>

		<a
			href={resolve($isLoggedIn ? '/settings' : '/login')}
			class="profile focus-none"
			aria-label={$isLoggedIn ? 'Account' : 'Sign in'}
			title={$isLoggedIn ? 'Account' : 'Sign in'}
		>
			<span class="badge">
				{#if $SavedUser?.pfp}
					<img src={$SavedUser.pfp} alt="" class="avatar" />
				{:else}
					<svg class="profile-icon" viewBox={NAV_ICONS.person.viewBox} aria-hidden="true">
						<path fill="currentColor" d={NAV_ICONS.person.d} />
					</svg>
				{/if}
			</span>
		</a>
	</div>
</nav>

<style>
	.rail {
		position: fixed;
		inset-block: 0;
		left: 0;
		z-index: 30;
		width: 5.75rem;
		padding: 0.5rem 0 0.5rem 0.5rem;
	}

	.panel {
		display: flex;
		width: 100%;
		height: 100%;
		flex-direction: column;
		align-items: center;
		gap: 1rem;
		border-radius: 1.75rem;
		background: rgb(var(--m3-scheme-surface-container));
		padding-block: 1rem;
	}

	.fab {
		display: grid;
		flex: none;
		width: 3.5rem;
		height: 3.5rem;
		place-items: center;
		border: none;
		border-radius: 1rem;
		background: rgb(var(--m3-scheme-primary-container));
		color: rgb(var(--m3-scheme-on-primary-container));
		cursor: pointer;
		position: relative;
		isolation: isolate;
		transition:
			border-radius var(--m3-util-easing-spatial),
			transform var(--m3-util-easing-fast-spatial);
	}

	.fab::before {
		content: '';
		position: absolute;
		inset: 0;
		z-index: -1;
		border-radius: inherit;
		background: currentColor;
		opacity: 0;
		transition: opacity var(--m3-util-easing);
	}

	.fab svg {
		width: 1.5rem;
		height: 1.5rem;
	}

	.fab:hover {
		border-radius: 1.25rem;
	}

	.fab:hover::before {
		opacity: 0.08;
	}

	.fab:active {
		border-radius: 0.75rem;
		transform: scale(0.92);
	}

	.fab:focus-visible {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: 2px;
	}

	.items {
		display: flex;
		width: 100%;
		min-height: 0;
		flex: 1;
		flex-direction: column;
		align-items: center;
		overflow-y: auto;
		scrollbar-width: none;
	}

	.items::-webkit-scrollbar {
		display: none;
	}

	.list {
		--item-h: 3.5rem;
		--gap: 0.5rem;
		position: relative;
		display: flex;
		flex-direction: column;
		gap: var(--gap);
		margin-block: auto;
	}

	.indicator {
		position: absolute;
		top: 0;
		left: 50%;
		width: 3.5rem;
		height: 2rem;
		margin-left: -1.75rem;
		border-radius: 999px;
		background: rgb(var(--m3-scheme-secondary-container));
		transform: translateY(calc(var(--index) * (var(--item-h) + var(--gap))));
		transition:
			transform var(--m3-util-easing-spatial),
			opacity var(--m3-util-easing),
			scale var(--m3-util-easing-fast-spatial);
	}

	.hidden-indicator {
		opacity: 0;
		scale: 0.4 1;
	}

	.item {
		position: relative;
		display: flex;
		width: 4.5rem;
		height: var(--item-h);
		flex-direction: column;
		align-items: center;
		gap: 0.25rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
		text-decoration: none;
		outline: none;
		-webkit-tap-highlight-color: transparent;
	}

	.pill {
		position: relative;
		display: grid;
		width: 3.5rem;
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

	.item:hover .pill::before {
		opacity: 0.08;
	}

	.item:active .pill {
		transform: scale(0.9);
	}

	.item:active .pill::before {
		opacity: 0.12;
	}

	.item:focus-visible .pill {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: 2px;
	}

	.item.active {
		color: rgb(var(--m3-scheme-on-secondary-container));
	}

	.item.active .label {
		font-weight: 800;
		color: rgb(var(--m3-scheme-on-surface));
	}

	.item.active .pill svg {
		animation: icon-pop 450ms cubic-bezier(0.34, 1.56, 0.64, 1);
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

	.profile {
		position: relative;
		display: grid;
		flex: none;
		width: 3.5rem;
		height: 3.5rem;
		place-items: center;
		color: rgb(var(--m3-scheme-on-secondary-container));
		outline: none;
		-webkit-tap-highlight-color: transparent;
	}

	.badge {
		position: relative;
		display: grid;
		width: 3rem;
		height: 3rem;
		place-items: center;
		overflow: hidden;
		border-radius: 999px;
		background: rgb(var(--m3-scheme-secondary-container));
		transition: scale var(--m3-util-easing-fast-spatial);
	}

	.badge::after {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: inherit;
		background: rgb(var(--m3-scheme-on-secondary-container));
		opacity: 0;
		transition: opacity var(--m3-util-easing);
	}

	.avatar {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.profile-icon {
		width: 1.5rem;
		height: 1.5rem;
	}

	.profile:hover .badge {
		scale: 1.06;
	}

	.profile:hover .badge::after {
		opacity: 0.08;
	}

	.profile:active .badge {
		scale: 0.94;
	}

	.profile:active .badge::after {
		opacity: 0.12;
	}

	.profile:focus-visible .badge {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: 2px;
	}

	@media (max-height: 40rem) {
		.panel {
			gap: 0.5rem;
			padding-block: 0.75rem;
		}

		.list {
			--item-h: 3.25rem;
			--gap: 0.25rem;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.indicator,
		.fab,
		.pill,
		.badge {
			transition: none;
		}

		.item.active .pill svg {
			animation: none;
		}
	}
</style>
