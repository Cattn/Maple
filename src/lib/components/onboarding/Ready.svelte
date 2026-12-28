<script lang="ts">
	import Artwork from '#lib/components/Artwork.svelte';
	import LyricsIcon from '#lib/components/LyricsIcon.svelte';
	import Shape from '#lib/components/wrapped/Shape.svelte';
	import { tracks } from '#lib/global.svelte.ts';
	import { importProgress } from '#lib/library.ts';
	import { PLAYER_ICONS, press } from '#lib/playerUi.ts';
	import { SavedUser } from '#lib/store.ts';
	import { WRAPPED_MIN_MINUTES } from '#lib/wrapped.ts';

	const CARDS = [
		{
			id: 'lyrics',
			label: 'Lyrics',
			theme: 'primary-container',
			text: 'Sing along with the lyrics'
		},
		{
			id: 'queue',
			label: 'Queue',
			theme: 'surface',
			text: 'Drag songs to change what’s up next'
		},
		{
			id: 'connect',
			label: 'Connect',
			theme: 'tertiary-container',
			text: 'Use your phone as a remote'
		},
		{
			id: 'wrapped',
			label: 'Wrapped',
			theme: 'night',
			text: `Listen for ${WRAPPED_MIN_MINUTES} minutes to unlock your year in music`
		}
	];
	const LYRICS = ['La la la la', 'Ooh, ooh, ooh', 'Na na na na', 'Hey, hey, hey'];
	const PLACEHOLDERS = ['Song One', 'Song Two', 'Song Three', 'Song Four'].map((title) => ({
		id: title,
		title,
		artist: 'Artist Name',
		album: title,
		image: undefined
	}));
	const ROTATE_MS = 4500;
	const year = String(new Date().getFullYear());

	let active = $state(0);
	let previous = $state(-1);
	let auto = $state(true);

	const name = $derived($SavedUser?.name?.trim() || $SavedUser?.username || '');
	const count = $derived(tracks().length);
	const queue = $derived(count >= 4 ? tracks().slice(0, 4) : PLACEHOLDERS);

	function show(index: number) {
		if (index === active) return;
		previous = active;
		active = index;
	}

	$effect(() => {
		if (!auto) return;
		const timer = setInterval(() => show((active + 1) % CARDS.length), ROTATE_MS);
		return () => clearInterval(timer);
	});
</script>

{#snippet icon(d: string)}
	<svg viewBox="0 0 24 24"><path fill="currentColor" fill-rule="evenodd" {d} /></svg>
{/snippet}

<div class="ob-grid">
	<div class="ob-copy">
		<h1 class="ob-title big w-display w-stretch" style="--d: 150ms" tabindex="-1">
			{name ? `All set, ${name}` : 'You’re all set'}
		</h1>
		<p class="ob-lead w-rise" style="--d: 400ms">
			{#if $importProgress?.running}
				Your songs are still being added. They’ll be in your library soon.
			{:else if count > 0}
				{count === 1 ? 'Your first song is' : `Your ${count.toLocaleString()} songs are`} ready to play.
			{:else}
				Your library’s empty for now, but you can add music anytime.
			{/if}
		</p>
	</div>

	<div class="showcase w-rise" style="--d: 350ms">
		<div class="deck">
			{#each CARDS as card, i (card.id)}
				<article
					class={['card', `wt-${card.theme}`, i === active && 'front', i === previous && 'leaving']}
					style:--pos={(i - active + CARDS.length) % CARDS.length}
					aria-hidden={i !== active}
				>
					<div class="scene {card.id}" aria-hidden="true">
						{#if card.id === 'lyrics'}
							<span class="mark"><LyricsIcon /></span>
							{#each LYRICS as line, n (line)}
								<p class="line" style="--n: {n}">{line}</p>
							{/each}
						{:else if card.id === 'queue'}
							{#each queue as track, n (track.id)}
								<div class="row r{n}">
									<Artwork
										path={track.image}
										label={track.album || track.title}
										lazy={false}
										class="thumb"
									/>
									<div class="names">
										<p>{track.title}</p>
										<p>{track.artist}</p>
									</div>
									<span class="grip"></span>
								</div>
							{/each}
						{:else if card.id === 'connect'}
							<div class="laptop">
								{@render icon(PLAYER_ICONS.laptop)}
								<span class="eq"><span></span><span></span><span></span><span></span></span>
							</div>
							<div class="remote">
								<Shape lobes={8} depth={0.1} color="rgb(var(--accent))" class="remote-shape" />
								<span class="phone">{@render icon(PLAYER_ICONS.phone)}</span>
							</div>
						{:else}
							<div class="burst b1">
								<Shape lobes={12} depth={0.07} color="rgb(var(--accent))" class="turn" />
							</div>
							<div class="burst b2">
								<Shape lobes={6} depth={0.16} color="rgb(var(--pop-2))" class="turn" />
							</div>
							<span class="year w-condensed">{year}</span>
						{/if}
					</div>
					<p class="caption">{card.text}</p>
				</article>
			{/each}
		</div>

		<div class="tabs" role="group" aria-label="Things to try">
			{#each CARDS as card, i (card.id)}
				<button
					type="button"
					use:press
					class={[i === active && 'on']}
					aria-pressed={i === active}
					onclick={() => {
						auto = false;
						show(i);
					}}
				>
					{card.label}
				</button>
			{/each}
		</div>
	</div>
</div>

<style>
	.showcase {
		--card-height: 19rem;
		--card-width: calc(var(--card-height) * 0.86);
		display: flex;
		width: 100%;
		min-width: 0;
		max-width: 27rem;
		flex-direction: column;
		align-items: center;
		gap: 1.75rem;
		justify-self: center;
	}

	.deck {
		position: relative;
		width: var(--card-width);
		height: var(--card-height);
	}

	.card {
		position: absolute;
		inset: 0;
		z-index: calc(4 - var(--pos));
		display: flex;
		flex-direction: column;
		gap: 1rem;
		overflow: hidden;
		padding: 1.25rem;
		border-radius: 2rem;
		background: rgb(var(--bg));
		color: rgb(var(--fg));
		box-shadow: 0 1.25rem 2.5rem -1.5rem rgb(0 0 0 / 0.5);
		transform: translateX(calc(var(--pos) * 7%)) rotate(calc(var(--pos) * 4deg - 3deg))
			scale(calc(1 - var(--pos) * 0.05));
		transition: transform var(--m3-util-easing-slow-spatial);
	}

	.card.leaving {
		animation: to-back 700ms cubic-bezier(0.3, 0, 0.1, 1);
	}

	@keyframes to-back {
		0% {
			z-index: 5;
			transform: rotate(-3deg);
		}
		45% {
			z-index: 5;
			transform: translateX(-72%) rotate(-14deg) scale(0.94);
		}
		46% {
			z-index: 0;
		}
		100% {
			z-index: 0;
		}
	}

	.card:not(.front) :global(*) {
		animation-play-state: paused;
	}

	.scene {
		position: relative;
		display: flex;
		min-height: 0;
		flex: 1;
		flex-direction: column;
	}

	.caption {
		position: relative;
		margin: 0;
		font-size: 1.125rem;
		line-height: 1.2;
		font-weight: 850;
		font-variation-settings: 'wdth' 112;
		text-wrap: balance;
	}

	.lyrics {
		justify-content: center;
		gap: 0.375rem;
	}

	.mark {
		position: absolute;
		top: -0.25rem;
		right: -0.25rem;
		display: grid;
		width: 2.75rem;
		height: 2.75rem;
		place-items: center;
		border-radius: 50%;
		background: rgb(var(--accent));
		color: rgb(var(--on-accent));
	}

	.line {
		margin: 0;
		font-size: calc(var(--card-height) * 0.095);
		line-height: 1.2;
		font-weight: 850;
		letter-spacing: -0.02em;
		white-space: nowrap;
		opacity: 0.3;
		transform-origin: left center;
		animation: sing 4.4s calc(var(--n) * 1.1s) infinite both;
	}

	@keyframes sing {
		0%,
		30%,
		100% {
			opacity: 0.3;
			transform: scale(0.96);
		}
		5%,
		24% {
			opacity: 1;
			transform: scale(1);
		}
	}

	.queue {
		--row: calc(var(--card-height) * 0.145);
		justify-content: center;
		gap: 0.375rem;
	}

	.row {
		display: grid;
		height: var(--row);
		grid-template-columns: calc(var(--row) - 0.75rem) minmax(0, 1fr) 1rem;
		align-items: center;
		gap: 0.75rem;
		padding: 0.375rem 0.75rem 0.375rem 0.375rem;
		border-radius: 0.875rem;
		background: rgb(var(--m3-scheme-surface-container-lowest));
	}

	.row :global(.thumb) {
		width: 100%;
		aspect-ratio: 1;
		border-radius: 0.625rem;
	}

	.names {
		min-width: 0;
	}

	.names p {
		overflow: hidden;
		margin: 0;
		font-size: 0.8125rem;
		line-height: 1.0625rem;
		font-weight: 700;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.names p + p {
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.75rem;
		font-weight: 500;
	}

	.grip {
		height: 0.5rem;
		border-block: 2px solid rgb(var(--m3-scheme-outline));
	}

	.r1 {
		animation: make-room 3.6s cubic-bezier(0.2, 0, 0, 1) infinite;
	}

	.r2 {
		position: relative;
		z-index: 1;
		animation: drag 3.6s cubic-bezier(0.2, 0, 0, 1) infinite;
	}

	@keyframes drag {
		0%,
		12%,
		100% {
			transform: none;
		}
		22% {
			background: rgb(var(--m3-scheme-primary-container));
			transform: scale(1.05) rotate(-1.5deg);
		}
		42% {
			background: rgb(var(--m3-scheme-primary-container));
			transform: translateY(calc(-1 * var(--row) - 0.375rem)) scale(1.05) rotate(-1.5deg);
		}
		52%,
		86% {
			transform: translateY(calc(-1 * var(--row) - 0.375rem));
		}
	}

	@keyframes make-room {
		0%,
		28%,
		100% {
			transform: none;
		}
		42%,
		86% {
			transform: translateY(calc(var(--row) + 0.375rem));
		}
	}

	.laptop {
		position: absolute;
		top: 50%;
		left: -4%;
		display: grid;
		width: 82%;
		place-items: center;
		translate: 0 -56%;
	}

	.laptop > :global(*) {
		grid-area: 1 / 1;
	}

	.eq {
		display: flex;
		height: 24%;
		align-items: flex-end;
		gap: 0.375rem;
		margin-top: -14%;
	}

	.eq span {
		width: 0.5rem;
		height: 100%;
		border-radius: 999px;
		background: rgb(var(--accent));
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

	.remote {
		position: absolute;
		right: -6%;
		bottom: 2%;
		display: grid;
		width: 48%;
		aspect-ratio: 1;
		place-items: center;
	}

	.remote > :global(*) {
		grid-area: 1 / 1;
	}

	.remote > :global(.remote-shape) {
		width: 100%;
		height: 100%;
		animation: w-spin 24s linear infinite;
	}

	.phone {
		position: relative;
		z-index: 1;
		width: 52%;
		color: rgb(var(--on-accent));
		animation: tap 2.2s ease-in-out infinite;
	}

	.phone svg {
		display: block;
	}

	@keyframes tap {
		0%,
		60%,
		100% {
			transform: rotate(8deg);
		}
		30% {
			transform: rotate(-4deg) scale(1.08);
		}
	}

	.wrapped {
		align-items: center;
		justify-content: center;
	}

	.burst {
		position: absolute;
		aspect-ratio: 1;
	}

	.burst :global(.turn) {
		display: block;
		width: 100%;
		height: 100%;
		animation: w-spin 22s linear infinite;
	}

	.b1 {
		top: 50%;
		left: 50%;
		width: calc(var(--card-height) * 0.6);
		translate: -50% -50%;
	}

	.b2 {
		right: -8%;
		bottom: -2%;
		width: 28%;
	}

	.year {
		position: relative;
		color: rgb(var(--on-accent));
		font-size: calc(var(--card-height) * 0.25);
		animation: w-breathe 2.4s ease-in-out infinite;
	}

	.tabs {
		display: flex;
		width: 100%;
		gap: 0.25rem;
	}

	.tabs button {
		height: 2.75rem;
		min-width: 0;
		flex: 1 1 auto;
		padding-inline: 0.5rem;
		border: none;
		border-radius: 0.625rem;
		background: rgb(var(--fg) / 0.14);
		color: rgb(var(--fg));
		font: inherit;
		font-size: 0.875rem;
		font-weight: 750;
		cursor: pointer;
		transition:
			flex-grow var(--m3-util-easing-fast-spatial),
			border-radius var(--m3-util-easing-spatial),
			background-color var(--m3-util-easing),
			color var(--m3-util-easing);
		-webkit-tap-highlight-color: transparent;
	}

	.tabs button:first-child {
		border-radius: 1.375rem 0.625rem 0.625rem 1.375rem;
	}

	.tabs button:last-child {
		border-radius: 0.625rem 1.375rem 1.375rem 0.625rem;
	}

	.tabs button:hover {
		background: rgb(var(--fg) / 0.22);
	}

	.tabs button.on {
		flex-grow: 1.6;
		border-radius: 1.375rem;
		background: rgb(var(--fg));
		color: rgb(var(--bg));
	}

	.tabs button:global([data-pressed]) {
		flex-grow: 2;
	}

	.tabs button:focus-visible {
		outline: 3px solid rgb(var(--fg));
		outline-offset: 2px;
	}

	@media (min-width: 60rem) {
		.showcase {
			--card-height: clamp(17rem, calc(100vh - 18rem), 27rem);
			gap: 2.25rem;
		}

		.big {
			font-size: clamp(3.5rem, min(6.4vw, 13vh), 7rem);
		}

		.card {
			padding: 1.5rem;
		}

		.caption {
			font-size: 1.5rem;
		}
	}
</style>
