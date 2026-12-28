<script lang="ts">
	import Art from '../Art.svelte';
	import Shape from '../Shape.svelte';
	import { toast } from '#lib/toast.ts';
	import { startPlayback } from '#lib/player.ts';
	import type { SlideProps } from '../types';

	let { data, name, onReplay, capture, onDownload, capturing }: SlideProps = $props();

	let sharing = $state(false);

	const hero = $derived(data.topArtists[0]);
	const stats = $derived(
		[
			{ label: 'Minutes listened', value: data.minutes.toLocaleString(), number: true },
			data.genres[0] ? { label: 'Top genre', value: data.genres[0].name, number: false } : null,
			{ label: 'Songs played', value: data.uniqueSongs.toLocaleString(), number: true },
			{ label: 'Personality', value: data.personality.title.replace(/^The /, ''), number: false }
		].filter((stat): stat is { label: string; value: string; number: boolean } => Boolean(stat))
	);

	function shareText() {
		const lines = [
			`My ${data.year} Maple Wrapped 🍁`,
			`${data.minutes.toLocaleString()} minutes listened`,
			hero ? `Top artist: ${hero.name}` : null,
			data.topSongs[0] ? `Top song: ${data.topSongs[0].title} by ${data.topSongs[0].artist}` : null,
			data.genres[0] ? `Top genre: ${data.genres[0].name}` : null,
			`Listening personality: ${data.personality.title}`
		];
		return lines.filter(Boolean).join('\n');
	}

	async function share() {
		if (sharing) return;
		sharing = true;
		const title = `My ${data.year} Maple Wrapped`;
		const text = shareText();
		try {
			const blob = await capture();
			const file = blob
				? new File([blob], `maple-wrapped-${data.year}.png`, { type: 'image/png' })
				: null;
			try {
				if (file && navigator.canShare?.({ files: [file] })) {
					await navigator.share({ title, text, files: [file] });
					return;
				}
				if (navigator.share) {
					await navigator.share({ title, text });
					return;
				}
			} catch (error) {
				if (error instanceof DOMException && error.name === 'AbortError') return;
			}
			try {
				if (blob && 'ClipboardItem' in window) {
					await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
					toast.success('Your Wrapped image was copied to the clipboard.');
				} else {
					await navigator.clipboard.writeText(text);
					toast.success('Your Wrapped summary was copied.');
				}
			} catch {
				toast.error('Could not share your Wrapped.');
			}
		} finally {
			sharing = false;
		}
	}

	function play() {
		void startPlayback(
			data.topSongs.map((s) => s.song),
			data.topSongs[0].id,
			{ type: 'custom', label: 'Maple Wrapped' }
		);
	}
</script>

<div class="w-body summary">
	<div class="card w-blur" style="--d: 150ms; --t: 1100ms">
		<div class="head">
			<div class="hero">
				<div class="hero-shape w-spin-in" style="--d: 450ms">
					<Shape lobes={10} depth={0.08} color="rgb(var(--pop))" class="hero-spin" />
				</div>
				<div class="hero-art w-pop" style="--d: 600ms">
					<Art path={hero?.image} alt={hero?.name ?? ''} kind="artist" class="hero-img" />
				</div>
			</div>
			<div class="head-text">
				<span class="brand w-rise" style="--d: 500ms">Maple Wrapped</span>
				<span class="yr w-condensed w-stretch" style="--d: 650ms">{data.year}</span>
				{#if name}
					<span class="who w-rise w-truncate" style="--d: 800ms">{name}</span>
				{/if}
			</div>
		</div>

		<div class="cols">
			<div class="col">
				<p class="col-title w-rise" style="--d: 900ms">Top artists</p>
				<ol>
					{#each data.topArtists as artist, i (artist.name)}
						<li class="w-from-left" style="--d: {1000 + i * 80}ms">
							<span class="n">{i + 1}</span>
							<span class="w-truncate">{artist.name}</span>
						</li>
					{/each}
				</ol>
			</div>
			<div class="col">
				<p class="col-title w-rise" style="--d: 950ms">Top songs</p>
				<ol>
					{#each data.topSongs as song, i (song.id)}
						<li class="w-from-left" style="--d: {1050 + i * 80}ms">
							<span class="n">{i + 1}</span>
							<span class="w-truncate">{song.title}</span>
						</li>
					{/each}
				</ol>
			</div>
		</div>

		<div class="stats">
			{#each stats as stat, i (stat.label)}
				<div class="stat w-rise" style="--d: {1450 + i * 100}ms">
					<p class="col-title">{stat.label}</p>
					{#if stat.number}
						<p class="big w-condensed">{stat.value}</p>
					{:else}
						<p class="big text w-display">{stat.value}</p>
					{/if}
				</div>
			{/each}
		</div>
	</div>

	<div class="actions w-rise" style="--d: 1900ms" data-capture-ignore>
		<button
			type="button"
			class="action primary"
			onclick={share}
			disabled={sharing || capturing}
			aria-busy={sharing}
		>
			{#if sharing}
				<span class="spinner" aria-hidden="true"></span>
			{:else}
				<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
					<path
						fill="currentColor"
						d="M17 22q-1.25 0-2.125-.875T14 19q0-.15.075-.7L7.05 14.2q-.4.375-.925.588T5 15q-1.25 0-2.125-.875T2 12t.875-2.125T5 9q.6 0 1.125.213t.925.587l7.025-4.1q-.05-.175-.062-.337T14 5q0-1.25.875-2.125T17 2t2.125.875T20 5t-.875 2.125T17 8q-.6 0-1.125-.213T14.95 7.2l-7.025 4.1q.05.175.063.338T8 12t-.012.363t-.063.337l7.025 4.1q.4-.375.925-.587T17 16q1.25 0 2.125.875T20 19t-.875 2.125T17 22"
					/>
				</svg>
			{/if}
			Share
		</button>
		<button
			type="button"
			class="action"
			onclick={onDownload}
			disabled={sharing || capturing}
			aria-busy={capturing && !sharing}
		>
			{#if capturing && !sharing}
				<span class="spinner" aria-hidden="true"></span>
			{:else}
				<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
					<path
						fill="currentColor"
						d="M12 15.575q-.2 0-.375-.062T11.3 15.3l-3.6-3.6q-.3-.3-.288-.7t.288-.7q.3-.3.713-.312t.712.287L11 12.15V5q0-.425.288-.712T12 4t.713.288T13 5v7.15l1.875-1.875q.3-.3.713-.288t.712.313q.275.3.288.7t-.288.7l-3.6 3.6q-.15.15-.325.213t-.375.062M6 20q-.825 0-1.412-.587T4 18v-2q0-.425.288-.712T5 15t.713.288T6 16v2h12v-2q0-.425.288-.712T19 15t.713.288T20 16v2q0 .825-.587 1.413T18 20z"
					/>
				</svg>
			{/if}
			Save
		</button>
		<button
			type="button"
			class="action icon-only"
			onclick={play}
			aria-label="Play your top songs"
			title="Play your top songs"
		>
			<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
				<path
					fill="currentColor"
					d="M8 17.175V6.825q0-.425.3-.713t.7-.287q.125 0 .263.037t.262.113l8.15 5.175q.225.15.338.375t.112.475t-.112.475t-.338.375l-8.15 5.175q-.125.075-.262.113T9 18.175q-.4 0-.7-.288t-.3-.712"
				/>
			</svg>
		</button>
		<button
			type="button"
			class="action icon-only"
			onclick={onReplay}
			aria-label="Watch again"
			title="Watch again"
		>
			<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
				<path
					fill="currentColor"
					d="M12 22q-1.875 0-3.512-.712t-2.85-1.925t-1.925-2.85T3 13t.713-3.512t1.924-2.85t2.85-1.925T12 4h.15L10.6 2.45L12 1l4 4l-4 4l-1.4-1.45L12.15 6H12Q9.075 6 7.038 8.038T5 13t2.038 4.963T12 20t4.963-2.037T19 13h2q0 1.875-.712 3.513t-1.925 2.85t-2.85 1.924T12 22"
				/>
			</svg>
		</button>
	</div>
</div>

<style>
	.summary {
		justify-content: center;
		gap: 2cqh;
		padding-top: calc(4.25rem + 1cqh + env(safe-area-inset-top, 0px));
	}

	.card {
		display: flex;
		flex-direction: column;
		gap: min(3.4cqh, 2rem);
		min-height: 0;
		border-radius: 1.75rem;
		padding: 5cqw;
		background: rgb(var(--accent));
		color: rgb(var(--on-accent));
		box-shadow: 0 1.5rem 3rem -1.5rem rgb(0 0 0 / 0.45);
		--fg: var(--on-accent);
	}

	.head {
		display: flex;
		align-items: center;
		gap: 4cqw;
	}

	.hero {
		position: relative;
		display: grid;
		flex: none;
		width: min(38cqw, 22cqh);
		aspect-ratio: 1;
		place-items: center;
	}

	.hero > * {
		grid-area: 1 / 1;
	}

	.hero-shape {
		width: 100%;
		height: 100%;
	}

	.hero-shape :global(.hero-spin) {
		display: block;
		width: 100%;
		height: 100%;
		animation: w-spin 30s linear infinite;
	}

	.hero-art {
		width: 80%;
		aspect-ratio: 1;
		border-radius: 999px;
		overflow: hidden;
	}

	.hero-art :global(.hero-img) {
		width: 100%;
		height: 100%;
	}

	.head-text {
		display: flex;
		min-width: 0;
		flex-direction: column;
		gap: 0.6cqh;
	}

	.brand {
		font-size: max(0.75rem, 3.4cqw);
		font-weight: 800;
		font-variation-settings: 'wdth' 125;
		opacity: 0.8;
	}

	.yr {
		font-size: min(17cqw, 10cqh);
	}

	.who {
		font-size: max(0.8rem, 3.6cqw);
		font-weight: 700;
	}

	.cols {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 4cqw;
		min-height: 0;
	}

	.col {
		min-width: 0;
	}

	.col-title {
		margin-bottom: 0.4rem;
		font-size: max(0.68rem, 2.9cqw);
		font-weight: 800;
		font-variation-settings: 'wdth' 125;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		opacity: 0.7;
	}

	ol {
		display: flex;
		flex-direction: column;
		gap: 0.35cqh;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		display: flex;
		min-width: 0;
		align-items: baseline;
		gap: 0.45em;
		font-size: max(0.8rem, 3.7cqw);
		font-weight: 750;
		line-height: 1.35;
	}

	.n {
		flex: none;
		width: 1em;
		opacity: 0.6;
		font-variant-numeric: tabular-nums;
	}

	.stats {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 1.8cqh 4cqw;
	}

	.stat {
		min-width: 0;
	}

	.big {
		font-size: min(11cqw, 6cqh);
	}

	.big.text {
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		font-size: min(5.6cqw, 3.4cqh);
		font-variation-settings:
			'wdth' 100,
			'opsz' 144;
		letter-spacing: -0.02em;
		line-height: 1.05;
		overflow-wrap: break-word;
	}

	.actions {
		display: flex;
		gap: 0.6rem;
	}

	.action {
		display: inline-flex;
		flex: 1;
		height: 3.25rem;
		align-items: center;
		justify-content: center;
		gap: 0.5rem;
		border: none;
		border-radius: 1.625rem;
		background: rgb(var(--fg) / 0.14);
		color: rgb(var(--fg));
		font: inherit;
		font-size: 0.95rem;
		font-weight: 750;
		cursor: pointer;
		transition:
			transform 250ms cubic-bezier(0.34, 1.56, 0.64, 1),
			background-color 200ms ease,
			border-radius 300ms ease;
	}

	.action:hover {
		background: rgb(var(--fg) / 0.22);
		border-radius: 1rem;
	}

	.action:active {
		transform: scale(0.96);
	}

	.action:focus-visible {
		outline: 3px solid rgb(var(--fg));
		outline-offset: 2px;
	}

	.action.primary {
		background: rgb(var(--fg));
		color: rgb(var(--bg));
	}

	.action.primary:hover {
		background: rgb(var(--fg) / 0.9);
	}

	.icon-only {
		flex: none;
		width: 3.25rem;
	}

	.action:disabled {
		cursor: progress;
		opacity: 0.85;
	}

	.spinner {
		width: 1.1rem;
		height: 1.1rem;
		border: 2.5px solid currentColor;
		border-right-color: transparent;
		border-radius: 999px;
		animation: w-spin 700ms linear infinite;
		animation-play-state: running !important;
	}
</style>
