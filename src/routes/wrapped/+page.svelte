<script lang="ts">
	import '#lib/components/wrapped/wrapped.css';
	import { onMount } from 'svelte';
	import { get } from 'svelte/store';
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { fade, scale } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import { OPFS } from '#lib/opfs.ts';
	import { normalizeStats } from '#lib/stats.ts';
	import { SavedUser, stats, title } from '#lib/store.ts';
	import {
		buildWrapped,
		collectArtwork,
		collectDisplayedArt,
		hasEnoughForWrapped,
		wrappedProgress,
		WRAPPED_MIN_MINUTES,
		type WrappedData
	} from '#lib/wrapped.ts';
	import { findMissingArtwork } from '#lib/artwork.ts';
	import WrappedStory from '#lib/components/wrapped/WrappedStory.svelte';
	import Shape from '#lib/components/wrapped/Shape.svelte';
	import { fillScroller } from '#lib/scroller.ts';

	const MIN_LOADING_MS = 1600;
	const IMAGE_BUDGET_MS = 2500;
	const messages = [
		'Counting every minute…',
		'Ranking your favorites…',
		'Finding your sound…',
		'Wrapping it all up…'
	];

	let status = $state<'loading' | 'ready' | 'empty'>('loading');
	let data = $state.raw<WrappedData | null>(null);
	let message = $state(0);

	const name = $derived($SavedUser?.name?.trim() || $SavedUser?.username || '');
	const year = new Date().getFullYear();

	const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

	async function load() {
		const started = performance.now();
		const [stored, tracks, artists, albums] = await Promise.all([
			OPFS.getStats().catch(() => null),
			OPFS.get()
				.tracks()
				.catch(() => []),
			OPFS.get()
				.artists()
				.catch(() => []),
			OPFS.get()
				.albums()
				.catch(() => [])
		]);
		const live = get(stats);
		const snapshot = normalizeStats(
			stored && stored.playCount > live.playCount ? stored : live.playCount > 0 ? live : stored
		);
		const library = { tracks, artists, albums };
		let built = buildWrapped(snapshot, library);
		if (hasEnoughForWrapped(built)) {
			const missing = await Promise.race([
				findMissingArtwork(collectArtwork(built)),
				wait(IMAGE_BUDGET_MS).then(() => null)
			]);
			if (missing?.size) built = buildWrapped(snapshot, library, new Date(), missing);
			await Promise.race([
				Promise.allSettled(collectDisplayedArt(built).map((path) => OPFS.getImageUrl(path))),
				wait(IMAGE_BUDGET_MS)
			]);
		}
		await wait(Math.max(0, MIN_LOADING_MS - (performance.now() - started)));
		data = built;
		status = hasEnoughForWrapped(built) ? 'ready' : 'empty';
	}

	let cameFromApp = false;

	afterNavigate(({ from }) => {
		cameFromApp = Boolean(from?.url);
	});

	function close() {
		if (cameFromApp && history.length > 1) {
			history.back();
			return;
		}
		void goto(resolve('/'));
	}

	onMount(() => {
		title.set('Wrapped');
		const ticker = setInterval(() => {
			message = (message + 1) % messages.length;
		}, 900);
		void load().finally(() => clearInterval(ticker));
		return () => clearInterval(ticker);
	});

	const unlock = $derived(wrappedProgress(data ?? { secondsListened: 0, topSongs: [] }));
	const playsSoFar = $derived(data?.plays ?? 0);
</script>

<div class="wrapped-page" use:fillScroller>
	{#if status === 'ready' && data}
		<div class="layer" in:scale={{ start: 0.96, duration: 700, easing: cubicOut, opacity: 0 }}>
			<WrappedStory {data} {name} onClose={close} />
		</div>
	{:else if status === 'empty'}
		<div class="layer center" in:fade={{ duration: 400 }}>
			<div
				class="card wt-primary-container"
				in:scale={{ start: 0.94, duration: 600, easing: cubicOut }}
			>
				<div class="card-shape" aria-hidden="true">
					<Shape lobes={9} depth={0.1} color="rgb(var(--accent) / 0.18)" class="slow-spin" />
				</div>
				<div class="card-body">
					<div class="badge w-pop" style="--d: 150ms" aria-hidden="true">
						<Shape lobes={8} depth={0.12} color="rgb(var(--accent))" class="slow-spin" />
						<svg viewBox="0 0 24 24" class="note">
							<path
								fill="currentColor"
								d="M12 5v8.55c-.94-.54-2.1-.75-3.33-.32c-1.34.48-2.37 1.67-2.61 3.07a4.007 4.007 0 0 0 4.59 4.65c1.96-.31 3.35-2.11 3.35-4.1V7h2c1.1 0 2-.9 2-2s-.9-2-2-2h-2c-1.1 0-2 .9-2 2"
							/>
						</svg>
					</div>
					<p class="w-eyebrow w-rise" style="--d: 300ms">Maple Wrapped {year}</p>
					<h1 class="w-display w-rise headline" style="--d: 400ms">
						Your story is still being written
					</h1>
					{#if unlock.hasTime}
						<p class="w-muted w-rise copy" style="--d: 550ms">
							You’ve listened enough, but the songs you played are no longer in your library. Play a
							few tracks from your current library to unlock your Wrapped.
						</p>
					{:else}
						<p class="w-muted w-rise copy" style="--d: 550ms">
							Listen to at least <b>{WRAPPED_MIN_MINUTES} minutes</b> of music in Maple to unlock your
							Wrapped. Only time spent actually playing counts, so skipped tracks won’t get you there.
						</p>
					{/if}
					<div class="meter w-rise" style="--d: 700ms">
						<div class="meter-head">
							<span class="meter-value">
								<b>{Math.min(unlock.minutesListened, WRAPPED_MIN_MINUTES)}</b> / {WRAPPED_MIN_MINUTES}
								minutes
							</span>
							<span class="meter-remaining">
								{#if unlock.hasTime}
									Done
								{:else}
									{unlock.minutesRemaining} min to go
								{/if}
							</span>
						</div>
						<div
							class="meter-track"
							role="progressbar"
							aria-label="Listening time toward unlocking Wrapped"
							aria-valuemin={0}
							aria-valuemax={WRAPPED_MIN_MINUTES}
							aria-valuenow={Math.min(unlock.minutesListened, WRAPPED_MIN_MINUTES)}
						>
							<span
								class="meter-fill w-grow-x"
								style="--d: 900ms; --t: 1400ms; width: {Math.max(4, unlock.progress * 100)}%"
							></span>
						</div>
						<span class="meter-label">
							{playsSoFar.toLocaleString()}
							{playsSoFar === 1 ? 'play' : 'plays'} so far
						</span>
					</div>
					<div class="actions w-rise" style="--d: 850ms">
						<button type="button" class="btn primary" onclick={() => goto(resolve('/tracks'))}
							>Open library</button
						>
						<button type="button" class="btn" onclick={close}>Back home</button>
					</div>
				</div>
			</div>
		</div>
	{:else}
		<div class="layer center" out:fade={{ duration: 350 }}>
			<div class="card wt-primary loader" role="status" aria-live="polite">
				<div class="loader-shapes" aria-hidden="true">
					<div class="ls ls1"><Shape lobes={12} depth={0.07} color="rgb(var(--pop))" /></div>
					<div class="ls ls2"><Shape lobes={6} depth={0.16} color="rgb(var(--accent))" /></div>
					<div class="ls ls3"><Shape lobes={4} depth={0.22} color="rgb(var(--pop-2))" /></div>
				</div>
				<div class="loader-text">
					<span class="w-condensed loader-year">{year}</span>
					{#key message}
						<span class="loader-msg" in:fade={{ duration: 250 }}>{messages[message]}</span>
					{/key}
				</div>
			</div>
		</div>
	{/if}
</div>

<style>
	.wrapped-page {
		position: relative;
		height: 100dvh;
		overflow: hidden;
	}

	@media (min-width: 768px) {
		.wrapped-page {
			height: calc(100dvh - 7.5rem);
		}
	}

	.layer {
		position: absolute;
		inset: 0;
	}

	.center {
		display: grid;
		place-items: center;
		padding: 0;
		container-type: size;
	}

	@media (min-width: 768px) {
		.center {
			padding: 1.25rem 1.5rem 2.25rem;
		}
	}

	.card {
		position: relative;
		width: min(100cqw, 500px);
		height: 100cqh;
		overflow: hidden;
		background: rgb(var(--bg));
		color: rgb(var(--fg));
		container-type: size;
	}

	@media (min-width: 768px) {
		.card {
			--w: min(100cqw - 9rem, 100cqh * 9 / 16, 520px);
			width: var(--w);
			height: min(100cqh, var(--w) * 16 / 9);
			border-radius: 2rem;
			box-shadow: 0 2rem 4rem -2rem rgb(0 0 0 / 0.45);
		}
	}

	.card :global(.slow-spin) {
		display: block;
		width: 100%;
		height: 100%;
		animation: w-spin 40s linear infinite;
	}

	.card-shape {
		position: absolute;
		right: -35cqw;
		top: -20cqw;
		width: 110cqw;
		height: 110cqw;
	}

	.card-body {
		position: relative;
		display: flex;
		height: 100%;
		flex-direction: column;
		justify-content: center;
		gap: 2cqh;
		padding: 8cqw;
	}

	.badge {
		position: relative;
		display: grid;
		width: min(30cqw, 16cqh);
		aspect-ratio: 1;
		place-items: center;
		margin-bottom: 2cqh;
	}

	.badge > :global(*) {
		grid-area: 1 / 1;
	}

	.note {
		position: relative;
		width: 40%;
		height: 40%;
		color: rgb(var(--on-accent));
	}

	.headline {
		font-size: min(10.5cqw, 6.5cqh);
	}

	.copy {
		font-size: max(0.9rem, 4cqw);
		line-height: 1.45;
	}

	.meter {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		margin-top: 1cqh;
	}

	.meter-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 1rem;
	}

	.meter-value {
		font-size: max(0.95rem, 4.2cqw);
		font-weight: 600;
	}

	.meter-value b {
		font-size: 1.35em;
		font-weight: 900;
		color: rgb(var(--accent));
	}

	.meter-remaining {
		font-size: max(0.75rem, 3.2cqw);
		font-weight: 800;
		font-variation-settings: 'wdth' 115;
		white-space: nowrap;
	}

	.meter-track {
		height: 0.6rem;
		border-radius: 999px;
		background: rgb(var(--fg) / 0.12);
		overflow: hidden;
	}

	.meter-fill {
		display: block;
		height: 100%;
		border-radius: 999px;
		background: rgb(var(--accent));
	}

	.meter-label {
		font-size: max(0.75rem, 3.2cqw);
		font-weight: 700;
		opacity: 0.75;
	}

	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.6rem;
		margin-top: 2cqh;
	}

	.btn {
		height: 2.75rem;
		border: none;
		border-radius: 1.375rem;
		padding: 0 1.4rem;
		background: rgb(var(--fg) / 0.12);
		color: rgb(var(--fg));
		font: inherit;
		font-size: 0.9rem;
		font-weight: 750;
		cursor: pointer;
		transition:
			background-color 200ms ease,
			border-radius 300ms ease;
	}

	.btn:hover {
		background: rgb(var(--fg) / 0.2);
		border-radius: 0.9rem;
	}

	.btn.primary {
		background: rgb(var(--accent));
		color: rgb(var(--on-accent));
	}

	.btn.primary:hover {
		background: rgb(var(--accent) / 0.88);
	}

	.btn:focus-visible {
		outline: 3px solid rgb(var(--fg));
		outline-offset: 2px;
	}

	.loader {
		display: grid;
		place-items: center;
	}

	.loader-shapes {
		position: absolute;
		inset: 0;
	}

	.ls {
		position: absolute;
	}

	.ls :global(svg) {
		display: block;
		width: 100%;
		height: 100%;
	}

	.ls1 {
		width: 92cqw;
		height: 92cqw;
		right: -42cqw;
		top: -40cqw;
		animation: w-spin 9s linear infinite;
	}

	.ls2 {
		width: 66cqw;
		height: 66cqw;
		right: -20cqw;
		bottom: -26cqw;
		animation: w-spin 6s linear infinite reverse;
	}

	.ls3 {
		width: 26cqw;
		height: 26cqw;
		left: -9cqw;
		top: 26cqh;
		animation: w-spin 5s linear infinite;
	}

	.loader-text {
		position: relative;
		display: grid;
		justify-items: center;
		gap: 1rem;
		text-align: center;
	}

	.loader-text > :global(*) {
		grid-column: 1;
	}

	.loader-year {
		font-size: min(38cqw, 26cqh);
		animation: w-breathe 1.8s ease-in-out infinite;
	}

	.loader-msg {
		grid-row: 2;
		font-size: max(0.95rem, 4.2cqw);
		font-weight: 700;
		font-variation-settings: 'wdth' 115;
	}
</style>
