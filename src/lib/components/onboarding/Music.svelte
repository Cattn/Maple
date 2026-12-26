<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { flip } from 'svelte/animate';
	import { cubicOut } from 'svelte/easing';
	import { fade, fly } from 'svelte/transition';
	import Artwork from '#lib/components/Artwork.svelte';
	import WaveSeek from '#lib/components/WaveSeek.svelte';
	import Shape from '#lib/components/wrapped/Shape.svelte';
	import { albums, artists, tracks } from '#lib/global.svelte.ts';
	import {
		createLibrary,
		importProgress,
		IOS_AUDIO_ACCEPT,
		isDirectoryPickerSupported,
		isMobileImportPlatform,
		isWebkitDirectorySupported,
		pickLibraryDirectory,
		pickLibraryFolder,
		type ImportedTrack
	} from '#lib/library.ts';
	import { press } from '#lib/playerUi.ts';
	import { ICONS } from './types';

	let canLink = $state(false);
	let canPickFolder = $state(false);
	let canDrop = $state(false);
	let busy = $state(false);
	let addingMore = $state(false);
	let dragDepth = $state(0);
	let recent = $state.raw<ImportedTrack[]>([]);

	const running = $derived($importProgress?.running ?? false);
	const view = $derived(
		running ? 'importing' : tracks().length > 0 && !addingMore ? 'done' : 'pick'
	);
	const covers = $derived(albums().slice(0, 4));
	const counts = $derived([
		{ value: tracks().length, label: tracks().length === 1 ? 'song' : 'songs' },
		{ value: albums().length, label: albums().length === 1 ? 'album' : 'albums' },
		{ value: artists().length, label: artists().length === 1 ? 'artist' : 'artists' }
	]);

	$effect(() => {
		if (!running) return;
		const sync = () => (recent = $importProgress?.recent ?? []);
		untrack(sync);
		const timer = setInterval(sync, 450);
		return () => clearInterval(timer);
	});

	onMount(() => {
		canLink = isDirectoryPickerSupported();
		canPickFolder = canLink || isWebkitDirectorySupported();
		canDrop = !isMobileImportPlatform();
	});

	async function add(selection: File[] | FileSystemDirectoryHandle | null) {
		if (!selection || (Array.isArray(selection) && !selection.length)) return;
		addingMore = false;
		await createLibrary(selection);
	}

	async function pickFolder(link: boolean) {
		if (busy) return;
		busy = true;
		let selection: File[] | FileSystemDirectoryHandle | null;
		try {
			selection = link ? await pickLibraryFolder() : await pickLibraryDirectory();
		} finally {
			busy = false;
		}
		await add(selection);
	}

	function onInput(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const files = Array.from(input.files ?? []);
		input.value = '';
		void add(files);
	}

	const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;

	function onDragEnter(event: DragEvent) {
		if (!hasFiles(event)) return;
		event.preventDefault();
		dragDepth++;
	}

	function onDragOver(event: DragEvent) {
		if (!hasFiles(event) || !event.dataTransfer) return;
		event.preventDefault();
		event.dataTransfer.dropEffect = 'copy';
	}

	function onDrop(event: DragEvent) {
		if (!hasFiles(event)) return;
		event.preventDefault();
		dragDepth = 0;
		if (!running) void add(Array.from(event.dataTransfer?.files ?? []));
	}
</script>

<svelte:window
	ondragenter={onDragEnter}
	ondragover={onDragOver}
	ondragleave={() => (dragDepth = Math.max(0, dragDepth - 1))}
	ondrop={onDrop}
/>

{#snippet icon(d: string)}
	<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" {d} /></svg>
{/snippet}

<div class="ob-grid">
	<div class="ob-copy">
		<h1 class="ob-title w-display w-rise" style="--d: 150ms" tabindex="-1">Bring your music</h1>
		<p class="ob-lead w-rise" style="--d: 260ms">
			Add the songs you already have, and Maple will sort them!
		</p>
	</div>

	<div class="ob-panel w-rise" style="--d: 380ms">
		{#if view === 'importing' && $importProgress}
			{@const progress = $importProgress}
			<div class="importing" in:fade={{ duration: 250 }}>
				<div class="head">
					<h2 class="heading">Adding your music</h2>
					<span class="count" aria-live="off">
						{progress.processed.toLocaleString()}{#if progress.total}
							&nbsp;of {progress.total.toLocaleString()}{/if}
					</span>
				</div>
				<div
					role="progressbar"
					aria-label="Adding your music"
					aria-valuemin={0}
					aria-valuemax={progress.total}
					aria-valuenow={progress.total ? progress.processed : undefined}
				>
					<div aria-hidden="true" inert>
						<WaveSeek
							value={progress.total ? progress.processed : 1}
							max={progress.total ?? 1}
							playing
						/>
					</div>
				</div>
				<p class="file">{progress.fileName || 'Looking for songs…'}</p>
				<ul class="queue" aria-label="Recently added">
					{#each recent as track (track.id)}
						<li
							animate:flip={{ duration: 300, easing: cubicOut }}
							in:fly={{ y: -16, duration: 300, easing: cubicOut }}
						>
							<Artwork
								path={track.image}
								label={track.album || track.title}
								lazy={false}
								class="thumb"
							/>
							<div class="text">
								<p class="name">{track.title}</p>
								<p class="sub">{track.artist}</p>
							</div>
							<span class="tick" aria-hidden="true">
								{@render icon('M9.55 18l-5.7-5.7l1.425-1.425L9.55 15.15l9.175-9.175L20.15 7.4z')}
							</span>
						</li>
					{/each}
				</ul>
			</div>
		{:else if view === 'done'}
			<div class="done" in:fade={{ duration: 250 }}>
				<div class={['covers', covers.length < 4 && 'few']} aria-hidden="true">
					{#each covers as album, i (album.id)}
						<div class="w-pop" style="--d: {100 + i * 90}ms">
							<Artwork path={album.image} label={album.name} lazy={false} class="cover" />
						</div>
					{/each}
				</div>
				<h2 class="heading">Music added</h2>
				<dl class="stats">
					{#each counts as stat (stat.label)}
						<div>
							<dt>{stat.label}</dt>
							<dd class="w-condensed">{stat.value.toLocaleString()}</dd>
						</div>
					{/each}
				</dl>
				<button type="button" use:press class="ob-btn" onclick={() => (addingMore = true)}>
					{@render icon(ICONS.upload)}
					Add more music
				</button>
			</div>
		{:else}
			<div class="pick" in:fade={{ duration: 250 }}>
				{#if canLink}
					<button
						type="button"
						use:press
						class="tile lead"
						disabled={busy}
						onclick={() => pickFolder(true)}
					>
						<span class="ob-badge">
							<Shape
								lobes={8}
								depth={0.12}
								color="rgb(var(--m3-scheme-on-primary))"
								class="shape"
							/>
							<svg class="glyph" viewBox="0 0 24 24" aria-hidden="true">
								<path fill="currentColor" d={ICONS.link} />
							</svg>
						</span>
						<span class="tile-text">
							<span class="tile-title">Link a folder</span>
							<span class="tile-body">Play straight from a folder, no copies needed.</span>
						</span>
					</button>
				{/if}
				<div class="more">
					{#if canLink}
						<button
							type="button"
							use:press
							class="ob-btn"
							disabled={busy}
							onclick={() => pickFolder(false)}
						>
							{@render icon(ICONS.folder)}
							Copy a folder
						</button>
					{:else if canPickFolder}
						<label use:press class="ob-btn primary">
							<input type="file" multiple webkitdirectory onchange={onInput} />
							{@render icon(ICONS.folder)}
							Copy a folder
						</label>
					{/if}
					<label use:press class={['ob-btn', !canPickFolder && 'primary']}>
						<input
							type="file"
							multiple
							accept={IOS_AUDIO_ACCEPT}
							disabled={busy}
							onchange={onInput}
						/>
						{@render icon(ICONS.note)}
						Choose files
					</label>
				</div>
				<p class="hint">
					Copies are stored inside Maple on this device.
					{#if canDrop}You can also drop audio files here.{/if}
				</p>
			</div>
		{/if}
	</div>
</div>

{#if dragDepth > 0 && !running}
	<div class="drop" role="status" transition:fade={{ duration: 150 }}>
		<div class="drop-shape" aria-hidden="true">
			<Shape lobes={9} depth={0.1} color="rgb(var(--m3-scheme-primary))" />
		</div>
		<p class="w-display">Drop to add</p>
	</div>
{/if}

<style>
	.importing,
	.done,
	.pick {
		display: flex;
		min-width: 0;
		flex-direction: column;
		gap: 1rem;
	}

	.head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 1rem;
	}

	.heading {
		margin: 0;
		font-size: 1.375rem;
		line-height: 1.75rem;
		font-weight: 800;
		font-variation-settings: 'wdth' 112;
	}

	.count {
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.875rem;
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}

	.file,
	.name,
	.sub {
		overflow: hidden;
		margin: 0;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.file {
		margin-top: -0.5rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
		line-height: 1.125rem;
	}

	.queue {
		display: flex;
		min-height: 17.5rem;
		margin: 0;
		padding: 0;
		flex-direction: column;
		gap: 0.25rem;
		list-style: none;
	}

	.queue li {
		display: grid;
		grid-template-columns: 3.25rem minmax(0, 1fr) auto;
		align-items: center;
		gap: 0.875rem;
		padding: 0.5rem 0.75rem 0.5rem 0.5rem;
		border-radius: 1.125rem;
		background: rgb(var(--m3-scheme-surface-container-high));
	}

	.queue :global(.thumb) {
		width: 3.25rem;
		height: 3.25rem;
		border-radius: 0.75rem;
	}

	.text {
		min-width: 0;
	}

	.name {
		font-size: 0.9375rem;
		line-height: 1.25rem;
		font-weight: 600;
	}

	.sub {
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
		line-height: 1.125rem;
	}

	.tick {
		display: grid;
		width: 1.5rem;
		height: 1.5rem;
		padding: 0.25rem;
		border-radius: 50%;
		background: rgb(var(--m3-scheme-primary));
		color: rgb(var(--m3-scheme-on-primary));
	}

	.covers {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 0.5rem;
	}

	.covers.few {
		grid-template-columns: repeat(auto-fit, minmax(0, 7rem));
	}

	.covers :global(.cover) {
		width: 100%;
		aspect-ratio: 1;
		border-radius: 1.25rem;
	}

	.stats {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 0.25rem;
		margin: 0;
	}

	.stats div {
		display: flex;
		flex-direction: column-reverse;
		gap: 0.25rem;
		padding: 1rem;
		border-radius: 0.5rem;
		background: rgb(var(--m3-scheme-primary-container));
		color: rgb(var(--m3-scheme-on-primary-container));
	}

	.stats div:first-child {
		border-radius: 1.5rem 0.5rem 0.5rem 1.5rem;
	}

	.stats div:last-child {
		border-radius: 0.5rem 1.5rem 1.5rem 0.5rem;
	}

	.stats dt {
		font-size: 0.875rem;
		font-weight: 600;
	}

	.stats dd {
		margin: 0;
		font-size: 3.5rem;
	}

	.tile {
		position: relative;
		display: flex;
		align-items: center;
		gap: 1rem;
		padding: 1.5rem 1.25rem;
		border: none;
		border-radius: 1.5rem;
		background: rgb(var(--m3-scheme-primary));
		color: rgb(var(--m3-scheme-on-primary));
		font: inherit;
		text-align: left;
		cursor: pointer;
		outline: none;
		transition: border-radius var(--m3-util-easing-spatial);
		-webkit-tap-highlight-color: transparent;
	}

	@media (hover: hover) {
		.tile:hover {
			border-radius: 2.5rem;
		}

		.tile:hover .ob-badge > :global(.shape) {
			rotate: 45deg;
		}
	}

	.tile:global([data-pressed]) {
		border-radius: 0.875rem;
	}

	.tile:focus-visible {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: 3px;
	}

	.tile:disabled {
		opacity: 0.7;
		cursor: progress;
	}

	.tile .ob-badge {
		flex: none;
		width: 4rem;
		height: 4rem;
		color: rgb(var(--m3-scheme-primary));
	}

	.tile .ob-badge > :global(.shape) {
		transition: rotate var(--m3-util-easing-slow-spatial);
	}

	.tile-text {
		display: flex;
		min-width: 0;
		flex-direction: column;
		gap: 0.25rem;
	}

	.tile-title {
		font-size: 1.375rem;
		line-height: 1.75rem;
		font-weight: 900;
		font-variation-settings: 'wdth' 130;
	}

	.tile-body {
		font-size: 0.9375rem;
		line-height: 1.3;
		font-weight: 500;
	}

	.more {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}

	.more .ob-btn {
		flex: 1 1 11rem;
	}

	.hint {
		margin: 0;
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
		line-height: 1.25rem;
	}

	.drop {
		position: fixed;
		inset: 0;
		z-index: 5;
		display: grid;
		place-items: center;
		background: rgb(var(--bg) / 0.92);
		color: rgb(var(--m3-scheme-on-primary));
		pointer-events: none;
	}

	.drop > * {
		grid-area: 1 / 1;
	}

	.drop-shape {
		width: min(80vw, 70vh);
		animation: w-spin 24s linear infinite;
	}

	.drop p {
		position: relative;
		margin: 0;
		font-size: clamp(2rem, 6vw, 4.5rem);
	}
</style>
