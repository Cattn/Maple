<script lang="ts">
	import Shape from '#lib/components/wrapped/Shape.svelte';
	import { PLAYER_ICONS, press } from '#lib/playerUi.ts';
	import { isLoggedIn, SavedUser } from '#lib/store.ts';
	import { ICONS, type StepProps } from './types';

	let { onAuth }: StepProps = $props();

	const PERSON =
		'M12 12q-1.65 0-2.825-1.175T8 8t1.175-2.825T12 4t2.825 1.175T16 8t-1.175 2.825T12 12m-8 6v-.8q0-.85.438-1.562T5.6 14.55q1.55-.775 3.15-1.162T12 13t3.25.388t3.15 1.162q.725.375 1.163 1.088T20 17.2v.8q0 .825-.587 1.413T18 20H6q-.825 0-1.412-.587T4 18';

	const name = $derived($SavedUser?.name?.trim() || $SavedUser?.username || '');
</script>

<div class="ob-grid">
	<div class="ob-copy">
		<h1 class="ob-title w-display w-rise" style="--d: 150ms" tabindex="-1">Better together</h1>
		<p class="ob-lead w-rise" style="--d: 260ms">
			{#if $isLoggedIn}
				You’re signed in{name ? ` as ${name}` : ''}, so all of this is ready to use.
			{:else}
				An account is optional, but it connects you with friends and your other devices.
			{/if}
		</p>
	</div>

	<div class="ob-panel w-rise" style="--d: 380ms">
		<ul class="perks">
			<li class="perk friends w-pop" style="--d: 450ms">
				<div class="scene" aria-hidden="true">
					{#each [8, 6, 12] as lobes, i (lobes)}
						<span class="avatar">
							<Shape {lobes} depth={0.1} color="rgb(var(--face-{i}))" class="avatar-shape" />
							<svg viewBox="0 0 24 24"><path fill="currentColor" d={PERSON} /></svg>
						</span>
					{/each}
					<span class="eq"><span></span><span></span><span></span><span></span></span>
				</div>
				<p>See what friends are playing</p>
			</li>
			<li class="perk connect w-pop" style="--d: 540ms">
				<div class="scene" aria-hidden="true">
					<svg class="laptop" viewBox="0 0 24 24">
						<path fill="currentColor" fill-rule="evenodd" d={PLAYER_ICONS.laptop} />
					</svg>
					<span class="link"><span></span><span></span><span></span></span>
					<svg class="phone" viewBox="0 0 24 24">
						<path fill="currentColor" fill-rule="evenodd" d={PLAYER_ICONS.phone} />
					</svg>
				</div>
				<p>Control music on any device</p>
			</li>
			<li class="perk transfer w-pop" style="--d: 630ms">
				<div class="scene" aria-hidden="true">
					<span class="card back"></span>
					<span class="card front">
						<svg viewBox="0 0 24 24"><path fill="currentColor" d={ICONS.note} /></svg>
					</span>
					<svg class="arrow" viewBox="0 0 24 24">
						<path fill="currentColor" d={ICONS.forward} />
					</svg>
				</div>
				<p>Send songs to friends and devices</p>
			</li>
		</ul>
		{#if !$isLoggedIn}
			<div class="actions">
				<button
					type="button"
					use:press
					class="ob-btn primary create"
					onclick={() => onAuth('/register', 'ready')}
				>
					Create account
				</button>
				<button
					type="button"
					use:press
					class="ob-btn sign-in"
					onclick={() => onAuth('/login', 'ready')}
				>
					Sign in
				</button>
			</div>
		{/if}
	</div>
</div>

<style>
	.perks {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 0.375rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.perk {
		display: flex;
		min-width: 0;
		flex-direction: column;
		gap: 0.75rem;
		padding: 1rem 1.125rem;
		border-radius: 0.625rem;
	}

	.perk p {
		margin: 0;
		font-size: 1rem;
		line-height: 1.25rem;
		font-weight: 750;
		font-variation-settings: 'wdth' 108;
	}

	.scene {
		display: flex;
		height: 4.5rem;
		align-items: center;
	}

	.friends {
		--face-0: var(--m3-scheme-primary);
		--face-1: var(--m3-scheme-tertiary);
		--face-2: var(--m3-scheme-secondary);
		grid-column: 1 / -1;
		border-radius: 1.5rem 1.5rem 0.625rem 0.625rem;
		background: rgb(var(--m3-scheme-primary-container));
		color: rgb(var(--m3-scheme-on-primary-container));
	}

	.connect {
		border-bottom-left-radius: 1.5rem;
		background: rgb(var(--m3-scheme-tertiary-container));
		color: rgb(var(--m3-scheme-on-tertiary-container));
	}

	.transfer {
		border-bottom-right-radius: 1.5rem;
		background: rgb(var(--m3-scheme-surface-container-highest));
		color: rgb(var(--m3-scheme-on-surface));
	}

	.avatar {
		position: relative;
		display: grid;
		width: 4.5rem;
		height: 4.5rem;
		flex: none;
		place-items: center;
		color: rgb(var(--m3-scheme-on-primary));
	}

	.avatar + .avatar {
		margin-left: -0.75rem;
	}

	.avatar > :global(*) {
		grid-area: 1 / 1;
	}

	.avatar > :global(.avatar-shape) {
		width: 100%;
		height: 100%;
		animation: w-spin 24s linear infinite;
	}

	.avatar > svg:last-child {
		position: relative;
		z-index: 1;
		width: 2rem;
		height: 2rem;
	}

	.eq {
		display: flex;
		height: 2.25rem;
		align-items: flex-end;
		gap: 0.3125rem;
		margin: 0 0.25rem 0 auto;
	}

	.eq span {
		width: 0.375rem;
		height: 100%;
		border-radius: 999px;
		background: currentColor;
		transform-origin: bottom;
		animation: eq 820ms ease-in-out infinite alternate;
	}

	.eq span:nth-child(2) {
		animation-duration: 640ms;
		animation-delay: -300ms;
	}

	.eq span:nth-child(3) {
		animation-duration: 980ms;
		animation-delay: -520ms;
	}

	.eq span:nth-child(4) {
		animation-duration: 720ms;
		animation-delay: -160ms;
	}

	@keyframes eq {
		from {
			transform: scaleY(0.3);
		}
	}

	.connect .scene {
		justify-content: space-between;
	}

	.laptop {
		width: 3.75rem;
		height: 3.75rem;
		margin-left: -0.25rem;
	}

	.phone {
		width: 2.75rem;
		height: 2.75rem;
		margin-right: -0.375rem;
	}

	.link {
		display: flex;
		gap: 0.25rem;
	}

	.link span {
		width: 0.375rem;
		height: 0.375rem;
		border-radius: 50%;
		background: currentColor;
		animation: link 1.4s ease-in-out infinite;
	}

	.link span:nth-child(2) {
		animation-delay: 0.2s;
	}

	.link span:nth-child(3) {
		animation-delay: 0.4s;
	}

	@keyframes link {
		0%,
		100% {
			opacity: 0.3;
		}
		50% {
			opacity: 1;
		}
	}

	.card {
		display: grid;
		width: 3.5rem;
		height: 3.5rem;
		flex: none;
		place-items: center;
		border-radius: 1rem;
	}

	.card.back {
		background: rgb(var(--m3-scheme-tertiary));
		rotate: -10deg;
	}

	.card.front {
		position: relative;
		margin-left: -2.25rem;
		background: rgb(var(--m3-scheme-primary));
		color: rgb(var(--m3-scheme-on-primary));
		rotate: 6deg;
	}

	.card svg {
		width: 1.75rem;
		height: 1.75rem;
	}

	.arrow {
		width: 2rem;
		height: 2rem;
		margin-left: auto;
		animation: nudge 1.6s ease-in-out infinite;
	}

	@keyframes nudge {
		0%,
		100% {
			transform: translateX(-0.375rem);
		}
		50% {
			transform: translateX(0);
		}
	}

	.actions {
		display: flex;
		gap: 0.25rem;
		margin-top: 0.5rem;
	}

	.create {
		flex: 1.6;
		border-radius: 1.75rem 0.625rem 0.625rem 1.75rem;
	}

	.sign-in {
		flex: 1;
		border-radius: 0.625rem 1.75rem 1.75rem 0.625rem;
	}

	.actions .ob-btn {
		padding-inline: 0.75rem;
	}

	.actions .ob-btn:global([data-pressed]) {
		flex-grow: 2;
		border-radius: 1.75rem;
	}
</style>
