<script lang="ts">
	import { resolve } from '$app/paths';
	import { artistsOf, artistText } from '#lib/artists.ts';
	import type { Song } from '#lib/types/index.ts';
	import Artwork from '#lib/components/Artwork.svelte';
	import Shape from '#lib/components/wrapped/Shape.svelte';
	import { ICONS as GLYPHS } from '#lib/components/onboarding/types.ts';
	import {
		connectDevices,
		positionOf,
		remote,
		sendCommand,
		type ConnectDevice
	} from '#lib/connect.ts';
	import {
		albumOf,
		countSongs,
		dailyQueue,
		findSource,
		playInAlbum,
		playInOrder,
		type Library
	} from '#lib/home.ts';
	import { createLibrary, importProgress } from '#lib/library.ts';
	import { isMixId, mixSlug } from '#lib/mixes.ts';
	import { canControl, isRemote, viewPlaying, viewSong } from '#lib/nowPlaying.ts';
	import { playQueueIndex, startPlayback, togglePlay } from '#lib/player.ts';
	import { PLAYER_ICONS as ICONS, deviceIcon, formatTime, press } from '#lib/playerUi.ts';
	import { resumeSession, restoringSession, savedSession } from '#lib/session.ts';
	import {
		loopMode,
		queueState,
		recentlyPlayed,
		stats,
		switchMode,
		type QueueSource
	} from '#lib/store.ts';
	import { switchDevice } from '#lib/switching.ts';
	import { toast } from '#lib/toast.ts';
	import UpNext, { type Upcoming } from './UpNext.svelte';

	let {
		library,
		queue: showQueue = true,
		column = false,
		onDevice
	}: {
		library: Library;
		queue?: boolean;
		column?: boolean;
		onDevice?: () => void;
	} = $props();

	const ROWS = 4;
	const MORE = 50;
	const ROW = 56;
	const HEADING = 30;
	const SECTION_GAP = 12;
	const LIST_PADDING = 25;

	let listHeight = $state(0);
	const keepHeight = (height: number) => {
		if (height) listHeight = height;
	};
	const listRoom = $derived(listHeight - LIST_PADDING - HEADING);
	const fits = $derived(Math.max(0, Math.floor(listRoom / ROW)));

	const upcomingCount = $derived(!showQueue ? 0 : column ? fits : ROWS);

	let busy = $state(false);

	const count = $derived(library.tracks.length);
	const byId = $derived(new Map(library.tracks.map((song) => [song.id, song])));
	const elsewhere = $derived<ConnectDevice | undefined>(
		$connectDevices.find(({ state }) => state?.playing && state.track)
	);
	const saved = $derived.by(() => {
		if (!$savedSession) return null;
		const song = byId.get($savedSession.snapshot.current.id);
		return song ? { song, session: $savedSession } : null;
	});
	const last = $derived(
		$recentlyPlayed.map((song) => song && byId.get(song.id)).find((song) => !!song)
	);
	const view = $derived(
		$viewSong.id && ($isRemote || !$restoringSession)
			? 'playing'
			: $importProgress?.running && !saved && !last
				? 'importing'
				: elsewhere
					? 'elsewhere'
					: !count
						? 'empty'
						: saved
							? 'resume'
							: last
								? 'last'
								: 'start'
	);
	const starter = $derived(view === 'start' ? dailyQueue(library.tracks) : []);
	const live = $derived(view === 'playing' || view === 'elsewhere');
	const remoteTrack = $derived(elsewhere?.state?.track);
	const song = $derived<Pick<Song, 'title' | 'artist' | 'artists' | 'album' | 'image'> | undefined>(
		view === 'playing'
			? $viewSong
			: view === 'elsewhere' && remoteTrack
				? { ...remoteTrack, image: remoteTrack.artwork }
				: view === 'resume'
					? saved?.song
					: view === 'last'
						? last
						: starter[0]
	);
	const title = $derived(song?.title?.trim() || 'Unknown track');

	const source = $derived(
		$isRemote
			? ($remote?.timed?.state.source ?? { type: 'none' })
			: view === 'resume'
				? (saved?.session.snapshot.source ?? { type: 'none' })
				: $queueState.source
	);
	const link = $derived.by(() => {
		if ($isRemote || !source.id) return null;
		const { id } = source;
		if (source.type === 'album' && findSource(library.albums, id))
			return { path: `/albums/album/${id}`, label: 'Open album' };
		if (source.type === 'playlist' && library.playlists.some((entry) => entry.id === id))
			return { path: `/playlists/playlist/${id}`, label: 'Open playlist' };
		if (source.type === 'artist' && findSource(library.artists, id))
			return { path: `/artists/artist/${id}`, label: 'Open artist' };
		if (source.type === 'custom' && isMixId(id))
			return { path: `/playlists/mix/${mixSlug(id)}`, label: 'Open mix' };
		return null;
	});

	const linked = $derived(!!link && view !== 'elsewhere' && view !== 'last');
	const single = $derived(!(view === 'playing' && $isRemote) && !linked);

	const upcoming = $derived.by((): Upcoming[] => {
		if (view === 'elsewhere' || (view === 'playing' && $isRemote)) {
			const queue = (view === 'elsewhere' ? elsewhere?.state : $remote?.timed?.state)?.queue ?? [];
			const reachable = view === 'playing' && $canControl('playIndex');
			return queue.slice(0, upcomingCount).map((track, index) => ({
				track: { ...track, image: byId.get(track.id)?.image ?? track.artwork },
				deviceId: (view === 'elsewhere' ? elsewhere : $remote)?.device.id,
				play: reachable ? () => void sendCommand({ type: 'playIndex', index }) : undefined
			}));
		}
		if (view === 'playing') {
			const { items, currentIndex } = $queueState;
			const around = $loopMode === 'all' ? currentIndex : 0;
			return [...items.slice(currentIndex + 1), ...items.slice(0, around)]
				.slice(0, upcomingCount)
				.map((track, i) => ({
					track,
					play: () => void playQueueIndex((currentIndex + 1 + i) % items.length)
				}));
		}
		if (view === 'resume' && saved) {
			const { before = [], current, queue, source, loop } = saved.session.snapshot;
			const find = (list: { id: string }[]) =>
				list.map(({ id }) => byId.get(id)).filter((song): song is Song => !!song);
			const earlier = find(before);
			const next = find(queue);
			const order = loop === 'all' ? [...next, ...earlier] : next;
			return order.slice(0, upcomingCount).map((track) => ({
				track,
				play: () =>
					void run(() =>
						startPlayback([...earlier, ...find([current]), ...next], track, {
							type: source.type as QueueSource,
							id: source.id,
							label: source.label
						})
					)
			}));
		}
		if (view === 'last' && last) {
			const items = albumOf(last, library)?.items ?? [];
			const at = items.findIndex(({ id }) => id === last.id);
			return items.slice(at + 1, at + 1 + upcomingCount).map((track) => ({
				track,
				play: () => void run(() => playInAlbum(track, library))
			}));
		}
		return starter.slice(1, 1 + upcomingCount).map((track) => ({
			track,
			play: () => void run(() => playInOrder(starter, track))
		}));
	});

	const rows = $derived(upcoming.length);
	const spare = $derived.by(() => {
		if (!column) return !rows ? ROWS : rows < 3 ? 3 - rows : 0;
		if (!rows) return fits;
		return Math.max(0, Math.floor((listRoom - rows * ROW - SECTION_GAP - HEADING) / ROW));
	});
	const suggestions = $derived.by(() => {
		if (!showQueue || !spare || !song) return null;
		const skip = new Set([
			...(view === 'playing' ? $queueState.items : []).map(({ id }) => id),
			...upcoming.map(({ track }) => track.id),
			view === 'playing'
				? $viewSong.id
				: view === 'start'
					? starter[0]?.id
					: (saved?.song ?? last)?.id
		]);
		const left = dailyQueue(library.tracks).filter(({ id }) => !skip.has(id));
		const [artist] = artistsOf(song);
		const same = left.filter((track) => artist && artistsOf(track).includes(artist));
		const queue = [...same, ...left.filter((track) => !same.includes(track))].slice(0, MORE);
		return {
			heading: same.length >= spare ? `More from ${artist}` : 'More to play',
			items: queue.slice(0, spare).map((track) => ({
				track,
				play: () => void run(() => playInOrder(queue, track))
			}))
		};
	});
	const blank = $derived(listHeight > 0 && !rows && !suggestions?.items.length);
	const rowGap = $derived.by(() => {
		const more = suggestions?.items.length ?? 0;
		const taken = (rows + more) * ROW + (rows && more ? SECTION_GAP + HEADING : 0);
		const left = listRoom - taken;
		return left > 0 && left < ROW * 2 ? Math.floor(left / (rows + more)) : 0;
	});
	const position = $derived(saved?.session.snapshot.position ?? 0);
	const playCount = $derived(
		$stats.perSongPlayCount[
			(view === 'playing' ? $viewSong : view === 'resume' ? saved?.song : last)?.id ?? ''
		] ?? 0
	);
	const details = $derived(
		[
			song?.album,
			view !== 'elsewhere' &&
				playCount > 0 &&
				`${playCount.toLocaleString()} ${playCount === 1 ? 'play' : 'plays'}`
		]
			.filter(Boolean)
			.join(' · ')
	);
	const otherDevice = $derived(
		$connectDevices.find(({ device }) => !device.app && (device.trackCount ?? 0) > 0)?.device
	);

	function control(id: string) {
		onDevice?.();
		void switchDevice(id);
	}

	async function run(action: () => Promise<unknown>) {
		if (busy) return;
		busy = true;
		try {
			await action();
		} catch (error) {
			console.error('Unable to start playback:', error);
			toast.error('Could not start playback.');
		} finally {
			busy = false;
		}
	}
</script>

{#snippet icon(d: string)}
	<svg viewBox="0 0 24 24" aria-hidden="true"
		><path fill="currentColor" fill-rule="evenodd" {d} /></svg
	>
{/snippet}

{#snippet progress(value: number)}
	<span class="track" aria-hidden="true"
		><span style:width="{Math.min(100, value * 100)}%"></span></span
	>
{/snippet}

{#snippet badge()}
	<div class="badge" aria-hidden="true">
		<Shape lobes={12} depth={0.07} color="rgb(var(--m3-scheme-primary))" class="badge-shape" />
		<svg viewBox="0 0 24 24"><path fill="currentColor" d={GLYPHS.note} /></svg>
	</div>
{/snippet}

<section
	class={[
		'hero',
		!song && 'welcome',
		song && single && 'single',
		song && linked && 'linked',
		view === 'empty' && 'empty',
		column && 'column'
	]}
	aria-label={live
		? 'Now playing'
		: song
			? view === 'start'
				? 'From your library'
				: 'Last played'
			: 'Welcome'}
>
	{#if song}
		<Artwork path={song.image} label={song.album || title} lazy={false} class="hero-art" />
		<div class="copy">
			<div class="title-line">
				{#if live}
					<span
						class={['hm-eq', view === 'playing' && !$viewPlaying && 'paused']}
						aria-hidden="true"
					>
						<span></span><span></span><span></span>
					</span>
				{/if}
				<h2 class="title" {title}>{title}</h2>
			</div>
			<p class="artist">{artistText(song) || 'Unknown artist'}</p>
			{#if details && !column}<p class="details">{details}</p>{/if}
		</div>
		<div class="foot">
			<div class="hm-group">
				{#if view === 'playing'}
					<button
						type="button"
						use:press
						class="ob-btn hm-btn primary focus-none"
						onclick={togglePlay}
					>
						{@render icon($viewPlaying ? ICONS.pause : ICONS.play)}
						{$viewPlaying ? 'Pause' : 'Play'}
					</button>
					{#if $isRemote}
						<button
							type="button"
							use:press
							class="ob-btn hm-btn focus-none"
							onclick={() => switchDevice(null)}
						>
							{$switchMode === 'continue' && $viewPlaying ? 'Play here instead' : 'Disconnect'}
						</button>
					{/if}
				{:else if view === 'elsewhere' && elsewhere}
					<button
						type="button"
						use:press
						class="ob-btn hm-btn primary focus-none"
						onclick={() => control(elsewhere.device.id)}
					>
						{@render icon(
							elsewhere.device.app ? ICONS.devices : deviceIcon(elsewhere.device.deviceType)
						)}
						<span class="control">Control {elsewhere.device.name}</span>
					</button>
				{:else}
					<button
						type="button"
						use:press
						class="ob-btn hm-btn primary focus-none"
						disabled={busy}
						onclick={() =>
							run(async () => {
								if (view === 'resume' && saved) await resumeSession(saved.session);
								else if (last) await playInAlbum(last, library);
								else if (starter.length) await playInOrder(starter, starter[0]);
							})}
					>
						{@render icon(ICONS.play)}
						{view === 'resume'
							? position > 1
								? `Resume at ${formatTime(position)}`
								: 'Resume'
							: view === 'last'
								? 'Play again'
								: 'Play'}
					</button>
				{/if}
				{#if link && linked}
					<a
						href={resolve(...([link.path] as Parameters<typeof resolve>))}
						use:press
						class="ob-btn hm-btn focus-none">{link.label}</a
					>
				{/if}
			</div>
		</div>
	{:else if view === 'importing'}
		<div class="copy">
			<h2 class="title">Adding your music</h2>
			<p class="lead" role="status">
				{$importProgress?.total
					? `${$importProgress.processed.toLocaleString()} of ${countSongs($importProgress.total)}`
					: `${countSongs($importProgress?.processed ?? 0)} so far`}
			</p>
			{#if $importProgress?.total}
				<div class="progress">
					{@render progress($importProgress.processed / $importProgress.total)}
				</div>
			{/if}
		</div>
		{@render badge()}
	{:else}
		<div class="copy">
			<h2 class="title">No music yet</h2>
			{#if otherDevice}
				<p class="lead">{countSongs(otherDevice.trackCount ?? 0)} on {otherDevice.name}</p>
			{/if}
			<div class="hm-group">
				<button
					type="button"
					use:press
					class="ob-btn hm-btn primary focus-none"
					onclick={() => createLibrary()}
				>
					{@render icon(GLYPHS.upload)}
					Add music
				</button>
				{#if otherDevice}
					<button
						type="button"
						use:press
						class="ob-btn hm-btn focus-none"
						onclick={() => control(otherDevice.id)}
					>
						Play from {otherDevice.name}
					</button>
				{/if}
			</div>
		</div>
		{@render badge()}
	{/if}
</section>

{#if column}
	<div
		class={['hm-panel queue', blank && 'blank']}
		style:--row-gap="{rowGap}px"
		bind:clientHeight={null, keepHeight}
	>
		{#if upcoming.length}
			<UpNext heading="Up next" items={upcoming} bare />
		{/if}
		{#if suggestions?.items.length}
			<UpNext {...suggestions} bare />
		{/if}
	</div>
{:else if song && showQueue && (upcoming.length || suggestions?.items.length)}
	<div class="after">
		{#if upcoming.length}
			<UpNext heading="Up next" items={upcoming} />
		{/if}
		{#if suggestions?.items.length}
			<UpNext {...suggestions} />
		{/if}
	</div>
{/if}

<style>
	.hero {
		display: grid;
		min-width: 0;
		min-height: 19rem;
		grid-template-columns: auto minmax(0, 1fr);
		grid-template-rows: auto auto;
		align-content: center;
		gap: 1.25rem 1.5rem;
		padding: 1.25rem;
		border-radius: 1.75rem;
		background: rgb(var(--m3-scheme-surface-container));
		color: rgb(var(--m3-scheme-on-surface));
	}

	.welcome .copy {
		align-self: center;
	}

	.title + .hm-group {
		margin-top: 1.25rem;
	}

	.hero > :global(.hero-art) {
		width: 16.5rem;
		height: 16.5rem;
		grid-row: 1 / 3;
		align-self: center;
		border-radius: 1rem;
	}

	.copy {
		display: flex;
		min-width: 0;
		flex-direction: column;
		align-items: flex-start;
		align-self: end;
	}

	.title-line {
		display: flex;
		max-width: 100%;
		align-items: center;
		gap: 0.625rem;
	}

	.title-line .hm-eq {
		height: 1.125rem;
	}

	.control {
		overflow: hidden;
		max-width: 16rem;
		text-overflow: ellipsis;
	}

	.artist,
	.details {
		overflow: hidden;
		max-width: 100%;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.title {
		margin: 0;
		color: rgb(var(--m3-scheme-primary));
		font-size: 2rem;
		line-height: 1.2;
		font-weight: 850;
		font-variation-settings: 'wdth' 112;
		overflow-wrap: anywhere;
	}

	.title-line .title {
		overflow: hidden;
		min-width: 0;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.artist {
		margin: 0.25rem 0 0;
		font-size: 1.0625rem;
		line-height: 1.5rem;
		font-weight: 600;
	}

	.details {
		margin: 0;
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.875rem;
		line-height: 1.25rem;
	}

	.lead {
		max-width: 28rem;
		margin: 0.25rem 0 1.25rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 1rem;
		line-height: 1.5rem;
		text-wrap: pretty;
	}

	.progress {
		display: flex;
		width: 100%;
		max-width: 22rem;
	}

	.track {
		height: 0.25rem;
		flex: 1;
		overflow: hidden;
		border-radius: 999px;
		background: rgb(var(--m3-scheme-secondary-container));
	}

	.track > span {
		display: block;
		height: 100%;
		border-radius: inherit;
		background: rgb(var(--m3-scheme-primary));
		transition: width var(--m3-util-easing-slow);
	}

	.foot {
		min-width: 0;
		align-self: start;
	}

	.queue {
		min-height: 9rem;
		flex: 1 1 0;
		gap: 0.75rem;
		overflow: hidden;
		padding: 1.0625rem 0.75rem 0.5rem;
	}

	.queue.blank {
		background: none;
	}

	.hero.column {
		min-height: 0;
		flex: none;
		gap: 0.875rem;
		padding: 0.875rem;
	}

	.column > :global(.hero-art) {
		width: 8.5rem;
		height: 8.5rem;
		grid-row: auto;
	}

	.column .copy {
		align-self: center;
	}

	.column .title {
		font-size: 1.5rem;
	}

	.column .artist {
		margin: 0.125rem 0 0;
		font-size: 1rem;
	}

	.column .foot {
		grid-column: 1 / -1;
	}

	.column:not(.welcome) .hm-group > :global(.ob-btn) {
		flex: 1 1 0;
		padding-inline: 0.75rem;
	}

	.column.single {
		grid-template-rows: 1fr auto;
		row-gap: 0.625rem;
	}

	.column.single > :global(.hero-art) {
		grid-row: 1 / 3;
	}

	.column.single .foot {
		grid-column: 2;
		align-self: end;
	}

	.column.welcome {
		padding: 1.25rem;
	}

	.column .badge {
		width: 5rem;
		margin: 0;
	}

	.column .badge > svg:last-child {
		width: 2.25rem;
		height: 2.25rem;
	}

	.after {
		display: flex;
		min-width: 0;
		flex-direction: column;
		gap: 0.5rem;
	}

	.welcome {
		grid-template-columns: minmax(0, 1fr) auto;
		grid-template-rows: auto;
		align-items: center;
		padding: 1.25rem 1.25rem 1.25rem 2rem;
	}

	.empty {
		background: rgb(var(--m3-scheme-primary-container));
		color: rgb(var(--m3-scheme-on-primary-container));
	}

	.empty :is(.title, .lead) {
		color: inherit;
	}

	.empty .title {
		font-size: 2.5rem;
	}

	.empty .hm-group > :global(.ob-btn:not(.primary)) {
		background: rgb(var(--m3-scheme-on-primary-container) / 0.1);
		color: inherit;
	}

	.badge {
		position: relative;
		display: grid;
		width: 12rem;
		margin-right: 2rem;
		aspect-ratio: 1;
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
		width: 5rem;
		height: 5rem;
	}

	@container home (width < 38rem) {
		.empty {
			grid-template-columns: minmax(0, 1fr);
			padding: 1.25rem;
		}

		.empty .title {
			font-size: 1.75rem;
		}

		.empty .badge {
			width: 5rem;
			margin: 0;
			order: -1;
		}

		.empty .badge > svg:last-child {
			width: 2.25rem;
			height: 2.25rem;
		}
	}

	@media (width < 48rem) {
		.copy {
			align-self: center;
		}

		.hero {
			min-height: 0;
			gap: 0.875rem;
			padding: 0.875rem;
		}

		.hero > :global(.hero-art) {
			width: clamp(6.5rem, 34vw, 8.5rem);
			height: auto;
			aspect-ratio: 1;
			grid-row: auto;
		}

		.title {
			font-size: 1.375rem;
		}

		.artist {
			margin: 0;
			font-size: 0.9375rem;
			line-height: 1.375rem;
		}

		.details {
			display: none;
		}

		.foot {
			grid-column: 1 / -1;
		}

		.hero:not(.welcome) .hm-group > :global(.ob-btn) {
			flex: 1 1 0;
			padding-inline: 0.75rem;
		}

		.hero.linked .hm-group > :global(.primary) {
			flex-grow: 1.35;
		}

		.hero.single {
			grid-template-rows: 1fr auto;
			row-gap: 0.625rem;
		}

		.single > :global(.hero-art) {
			grid-row: 1 / 3;
		}

		.single .foot {
			grid-column: 2;
			align-self: end;
		}

		.welcome {
			grid-template-columns: minmax(0, 1fr);
			padding: 1.25rem;
		}

		.empty .title {
			font-size: 1.75rem;
		}

		.badge {
			width: 5rem;
			margin: 0;
			order: -1;
		}

		.badge > svg:last-child {
			width: 2.25rem;
			height: 2.25rem;
		}
	}
</style>
