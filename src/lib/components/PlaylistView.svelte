<script lang="ts">
	import { tick } from 'svelte';
	import { MediaQuery, SvelteSet } from 'svelte/reactivity';
	import { cubicOut } from 'svelte/easing';
	import { fly } from 'svelte/transition';
	import { easeEmphasizedDecel } from 'm3-svelte';
	import type { Playlist, Song } from '$lib/types';
	import { tracks } from '$lib/global.svelte';
	import { queueState, shuffleEnabled, sortCache } from '$lib/store';
	import { isRemote, viewPlaying, viewSong } from '$lib/nowPlaying';
	import { startPlayback, togglePlay } from '$lib/player';
	import { addToQueue } from '$lib/queue';
	import { sendPlaylist } from '$lib/devices';
	import { toast } from '$lib/toast';
	import { visibleFlip } from '$lib/animate';
	import { PLAYER_ICONS, formatTime, formatTotal, press } from '$lib/playerUi';
	import { Reorder } from '$lib/reorder.svelte';
	import { fillScroller, findScroller } from '$lib/scroller';
	import Artwork from './Artwork.svelte';
	import SelectMenu from './SelectMenu.svelte';
	import TrackMenu from './TrackMenu.svelte';

	type Item = Song & { playlistIndex: number };
	type SortKey = 'playlistIndex' | 'title' | 'artist' | 'album' | 'year' | 'duration';

	let {
		playlist,
		loaded,
		items,
		onSave,
		onDelete,
		onAdd,
		onRemove,
		onMove
	}: {
		playlist: Playlist | null;
		loaded: boolean;
		items: Item[];
		onSave: (name: string, description: string, image: Blob | null) => Promise<void>;
		onDelete: () => Promise<void>;
		onAdd: (ids: string[]) => Promise<void>;
		onRemove: (index: number) => Promise<void>;
		onMove: (from: number, to: number) => Promise<void>;
	} = $props();

	const ICONS = {
		...PLAYER_ICONS,
		grip: 'M9 20q-.825 0-1.412-.587T7 18t.588-1.412T9 16t1.413.588T11 18t-.587 1.413T9 20m6 0q-.825 0-1.412-.587T13 18t.588-1.412T15 16t1.413.588T17 18t-.587 1.413T15 20m-6-6q-.825 0-1.412-.587T7 12t.588-1.412T9 10t1.413.588T11 12t-.587 1.413T9 14m6 0q-.825 0-1.412-.587T13 12t.588-1.412T15 10t1.413.588T17 12t-.587 1.413T15 14M9 8q-.825 0-1.412-.587T7 6t.588-1.412T9 4t1.413.588T11 6t-.587 1.413T9 8m6 0q-.825 0-1.412-.587T13 6t.588-1.412T15 4t1.413.588T17 6t-.587 1.413T15 8',
		more: 'M12 20q-.825 0-1.412-.587T10 18t.588-1.412T12 16t1.413.588T14 18t-.587 1.413T12 20m0-6q-.825 0-1.412-.587T10 12t.588-1.412T12 10t1.413.588T14 12t-.587 1.413T12 14m0-6q-.825 0-1.412-.587T10 6t.588-1.412T12 4t1.413.588T14 6t-.587 1.413T12 8',
		remove:
			'M14.4 21L13 19.6l2.6-2.6l-2.6-2.6l1.4-1.4l2.6 2.6l2.6-2.6l1.4 1.4l-2.6 2.6l2.6 2.6l-1.4 1.4l-2.6-2.6zM3 16v-2h7v2zm0-4v-2h11v2zm0-4V6h11v2z',
		edit: 'M5 19h1.425L16.2 9.225L14.775 7.8L5 17.575zm-2 2v-4.25L16.2 3.575q.3-.275.663-.425t.762-.15t.775.15t.65.45L20.425 5q.3.275.438.65T21 6.4q0 .4-.137.763t-.438.662L7.25 21zM19 6.4L17.6 5zm-3.525 2.125l-.7-.725L16.2 9.225z',
		send: 'M7 23q-.825 0-1.412-.587T5 21V3q0-.825.588-1.412T7 1h10q.825 0 1.413.588T19 3v3.1q.45.175.725.55T20 7.5v2q0 .475-.275.85T19 10.9V21q0 .825-.587 1.413T17 23zm0-2h10V3H7zm1-10v2h4.15l-1.55 1.6L12 16l4-4l-4-4l-1.4 1.4l1.55 1.6z',
		add: 'M11 13H5v-2h6V5h2v6h6v2h-6v6h-2z',
		search:
			'm19.6 21l-6.3-6.3q-.75.6-1.725.95T9.5 16q-2.725 0-4.612-1.888T3 9.5t1.888-4.612T9.5 3t4.613 1.888T16 9.5q0 1.1-.35 2.075T14.7 13.3l6.3 6.3zM9.5 14q1.875 0 3.188-1.312T14 9.5t-1.312-3.187T9.5 5T6.313 6.313T5 9.5t1.313 3.188T9.5 14',
		arrowUp: 'M11 20V7.825l-5.6 5.6L4 12l8-8l8 8l-1.4 1.425l-5.6-5.6V20z',
		trash:
			'M7 21q-.825 0-1.412-.587T5 19V6H4V4h5V3h6v1h5v2h-1v13q0 .825-.587 1.413T17 21zM17 6H7v13h10zM9 17h2V8H9zm4 0h2V8h-2z',
		photo:
			'M5 21q-.825 0-1.412-.587T3 19V5q0-.825.588-1.412T5 3h8v2H5v14h14v-8h2v8q0 .825-.587 1.413T19 21zm1-4h12l-3.75-5l-3 4L9 13zm11-8V7h-2V5h2V3h2v2h2v2h-2v2z',
		note: 'M10 21q-1.65 0-2.825-1.175T6 17t1.175-2.825T10 13q.575 0 1.063.138t.937.412V4q0-.425.288-.712T13 3h4q.425 0 .713.288T18 4v2q0 .425-.288.713T17 7h-3v10q0 1.65-1.175 2.825T10 21'
	};

	const SORTS: { id: SortKey; name: string }[] = [
		{ id: 'playlistIndex', name: 'Playlist order' },
		{ id: 'title', name: 'Title' },
		{ id: 'artist', name: 'Artist' },
		{ id: 'album', name: 'Album' },
		{ id: 'year', name: 'Year' },
		{ id: 'duration', name: 'Duration' }
	];
	const SORT_CACHE = 'playlist-tracks';

	const touch = new MediaQuery('(max-width: 767.98px), (pointer: coarse)');

	let sortKey = $state<string>(sortCache[SORT_CACHE]?.sortKey ?? 'playlistIndex');
	let descending = $state(sortCache[SORT_CACHE]?.descending ?? false);
	let editing = $state(false);
	let query = $state('');
	let searchField = $state<HTMLInputElement>();

	const matches = (song: Song, text: string) =>
		[song.title, song.artist, song.album].some((field) => field?.toLowerCase().includes(text));

	const sorted = $derived.by(() => {
		const key = sortKey as SortKey;
		const list = [...items].sort((a, b) => {
			const left = a[key];
			const right = b[key];
			const order =
				typeof left === 'string' && typeof right === 'string'
					? left.localeCompare(right)
					: Number(left ?? 0) - Number(right ?? 0);
			return descending ? -order : order;
		});
		return list;
	});
	const needle = $derived(query.trim().toLowerCase());
	const shown = $derived(needle ? sorted.filter((song) => matches(song, needle)) : sorted);
	const canReorder = $derived(
		sortKey === 'playlistIndex' && !descending && !needle && (editing || !touch.current)
	);
	const totalSeconds = $derived(items.reduce((sum, song) => sum + (song.duration || 0), 0));

	$effect(() => {
		sortCache[SORT_CACHE] = { items, sortKey, descending, sorted };
	});

	const plural = (count: number) => `${count.toLocaleString()} ${count === 1 ? 'track' : 'tracks'}`;

	const isSource = $derived(
		!!playlist &&
			!$isRemote &&
			$queueState.source.type === 'playlist' &&
			$queueState.source.id === playlist.id
	);
	const playing = $derived(isSource && $viewPlaying);

	function playFrom(list: Song[], start: Song) {
		void startPlayback([...list], start, {
			type: 'playlist',
			id: playlist?.id,
			label: playlist?.name ?? 'Playlist'
		});
	}

	function playAll() {
		if (isSource) togglePlay();
		else if (sorted.length) playFrom(sorted, sorted[0]);
	}

	function shuffleAll() {
		if (!sorted.length) return;
		shuffleEnabled.set(true);
		playFrom(sorted, sorted[Math.floor(Math.random() * sorted.length)]);
	}

	function playTrack(song: Song) {
		if (isSource && $viewSong.id === song.id) togglePlay();
		else playFrom(shown, song);
	}

	async function queueAll() {
		await addToQueue(sorted, playlist?.name ?? 'Playlist');
		toast.success(`Added ${plural(sorted.length)} to the queue`);
	}

	let expanded = $state(false);
	let saving = $state(false);
	let draftName = $state('');
	let draftDescription = $state('');
	let draftImage = $state<Blob | null>(null);
	let nameField = $state<HTMLTextAreaElement>();

	async function startEditing() {
		if (!playlist) return;
		draftName = playlist.name;
		draftDescription = playlist.description;
		draftImage = null;
		expanded = false;
		editing = true;
		await tick();
		if (!touch.current) nameField?.focus();
	}

	async function save() {
		if (saving) return;
		saving = true;
		try {
			await onSave(draftName, draftDescription, draftImage);
			editing = false;
		} catch (error) {
			console.error('Unable to save playlist:', error);
			toast.error('Could not save the playlist.');
		} finally {
			saving = false;
		}
	}

	function onEditKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.stopPropagation();
			editing = false;
		} else if (event.key === 'Enter' && !event.isComposing) {
			event.preventDefault();
			void save();
		}
	}

	let adding = $state(false);
	let root = $state<HTMLDivElement>();
	let returnTo = 0;
	let addQuery = $state('');
	let addField = $state<HTMLInputElement>();
	const picked = new SvelteSet<string>();
	const candidates = $derived.by(() => {
		if (!adding) return [];
		const existing = new Set(playlist?.tracks ?? []);
		return tracks()
			.filter((song) => !existing.has(song.id))
			.sort((a, b) => a.title.localeCompare(b.title));
	});
	const addNeedle = $derived(addQuery.trim().toLowerCase());
	const addable = $derived(
		addNeedle ? candidates.filter((song) => matches(song, addNeedle)) : candidates
	);

	async function openAdd() {
		picked.clear();
		addQuery = '';
		menu = null;
		returnTo = (root && findScroller(root)?.scrollTop) ?? 0;
		adding = true;
		await tick();
		if (!touch.current) addField?.focus();
	}

	async function closeAdd() {
		adding = false;
		await tick();
		if (root) findScroller(root)?.scrollTo({ top: returnTo });
	}

	function togglePick(id: string) {
		if (!picked.delete(id)) picked.add(id);
	}

	async function addPicked() {
		const ids = candidates.filter((song) => picked.has(song.id)).map((song) => song.id);
		if (!ids.length) return;
		await onAdd(ids);
		await closeAdd();
		picked.clear();
		toast.success(`Added ${plural(ids.length)}`);
	}

	let menu = $state<{
		id: string;
		position: { top: number; left: number; above?: number };
	} | null>(null);
	const menuTrack = $derived(menu ? items.find((song) => song.id === menu!.id) : undefined);

	const MENU_WIDTH = 208;
	const clampLeft = (left: number) =>
		Math.max(8, Math.min(left, window.innerWidth - MENU_WIDTH - 8));

	function openMenu(event: MouseEvent, id: string) {
		event.preventDefault();
		event.stopPropagation();
		if (menu?.id === id) {
			menu = null;
			return;
		}
		const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
		menu = {
			id,
			position: {
				top: rect.bottom + 4,
				left: clampLeft(rect.right - MENU_WIDTH),
				above: rect.top - 4
			}
		};
	}

	function openContextMenu(event: MouseEvent, id: string) {
		event.preventDefault();
		menu = {
			id,
			position: { top: event.clientY, left: clampLeft(event.clientX), above: event.clientY }
		};
	}

	const reorder = new Reorder((from, to) => void onMove(from, to));

	function onWindowKeydown(event: KeyboardEvent) {
		if ((event.metaKey || event.ctrlKey) && event.key === 'k') {
			event.preventDefault();
			(adding ? addField : searchField)?.focus();
		}
	}
</script>

<svelte:window onkeydown={onWindowKeydown} />

{#snippet icon(d: string)}
	<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" {d} /></svg>
{/snippet}

{#snippet equalizer(active: boolean)}
	<span class={['eq', !active && 'paused']} aria-hidden="true">
		<span></span><span></span><span></span>
	</span>
{/snippet}

{#snippet blank(glyph: string, heading: string, body: string)}
	<div class="empty">
		<span class="empty-badge" aria-hidden="true">{@render icon(glyph)}</span>
		<p class="empty-title">{heading}</p>
		<p class="empty-body">{body}</p>
	</div>
{/snippet}

<div class={['page', adding && 'adding']} bind:this={root} use:fillScroller>
	{#if loaded && !playlist}
		<section class="panel missing">
			{@render blank(
				ICONS.note,
				'Playlist not found',
				'It may have been deleted from this device.'
			)}
		</section>
	{:else}
		<div class="layout">
			<section class={['panel hero', editing && 'editing']} aria-label="Playlist details">
				<div class="cover">
					{#if playlist}
						<Artwork
							path={(editing && draftImage) || playlist.image}
							label={playlist.name}
							alt={playlist.name}
							kind="playlist"
							lazy={false}
							class="cover-img"
						/>
					{/if}
					{#if editing}
						<label class="cover-edit">
							<input
								type="file"
								accept="image/*"
								class="sr-only"
								onchange={(e) => (draftImage = e.currentTarget.files?.[0] ?? draftImage)}
							/>
							<span class="cover-edit-chip">{@render icon(ICONS.photo)} Change cover</span>
						</label>
					{/if}
				</div>

				<div class="about">
					{#if editing}
						<label class="field">
							<span>Name</span>
							<textarea
								class="focus-none"
								bind:this={nameField}
								bind:value={draftName}
								rows="1"
								onkeydown={onEditKeydown}
							></textarea>
						</label>
						<label class="field">
							<span>Description</span>
							<textarea
								class="focus-none"
								bind:value={draftDescription}
								rows="2"
								onkeydown={onEditKeydown}
							></textarea>
						</label>
					{:else if playlist}
						<h1 class={['title', playlist.name.length > 22 && 'long']} title={playlist.name}>
							{playlist.name}
						</h1>
						{#if playlist.description}
							<p class="description" title={playlist.description}>{playlist.description}</p>
						{/if}
						<p class="meta">
							{plural(items.length)}{totalSeconds ? ` · ${formatTotal(totalSeconds)}` : ''}
						</p>
					{/if}
				</div>

				<div class={['hero-actions', (expanded || editing) && 'open']}>
					{#if editing}
						<div class="group">
							<button
								type="button"
								use:press
								class="lead primary focus-none"
								disabled={saving}
								onclick={save}
							>
								{@render icon(ICONS.check)} Save
							</button>
							<button
								type="button"
								use:press
								class="tail tonal focus-none"
								onclick={() => (editing = false)}
							>
								Cancel
							</button>
						</div>
						<div class="tools">
							<button type="button" use:press class="tool danger focus-none" onclick={onDelete}>
								{@render icon(ICONS.trash)} Delete playlist
							</button>
						</div>
					{:else}
						<div class="group">
							<button
								type="button"
								use:press
								class={['lead primary focus-none', playing && 'playing']}
								disabled={!items.length}
								onclick={playAll}
							>
								{#key playing}
									<span class="play-icon">{@render icon(playing ? ICONS.pause : ICONS.play)}</span>
								{/key}
								{playing ? 'Pause' : 'Play'}
							</button>
							<button
								type="button"
								use:press
								class="tail tonal focus-none"
								disabled={!items.length}
								onclick={shuffleAll}
							>
								{@render icon(ICONS.shuffle)} Shuffle
							</button>
							<button
								type="button"
								use:press
								class="expand tonal focus-none"
								aria-label={expanded ? 'Fewer options' : 'More options'}
								aria-expanded={expanded}
								aria-controls="playlist-tools"
								onclick={() => (expanded = !expanded)}
							>
								{@render icon(ICONS.chevronDown)}
							</button>
						</div>
						<div class="tools" id="playlist-tools">
							<button
								type="button"
								use:press
								class="tool focus-none"
								disabled={!items.length}
								title="Add all to queue"
								onclick={queueAll}
							>
								{@render icon(ICONS.queue)} Queue
							</button>
							<button
								type="button"
								use:press
								class="tool focus-none"
								disabled={!items.length}
								title="Send to a device"
								onclick={() => playlist && sendPlaylist(playlist)}
							>
								{@render icon(ICONS.send)} Send
							</button>
							<button
								type="button"
								use:press
								class="tool focus-none"
								disabled={!playlist}
								title="Edit details"
								onclick={startEditing}
							>
								{@render icon(ICONS.edit)} Edit
							</button>
						</div>
					{/if}
				</div>
			</section>

			<section class="panel tracks" aria-label={adding ? 'Add tracks' : 'Tracks'}>
				{#if adding}
					<div
						class="mode"
						in:fly={{ x: 24, duration: 320, easing: easeEmphasizedDecel }}
						role="presentation"
						onkeydown={(e) => e.key === 'Escape' && closeAdd()}
					>
						<header class="head">
							<button
								type="button"
								use:press
								class="round focus-none"
								aria-label="Back to playlist"
								title="Back to playlist"
								onclick={closeAdd}
							>
								{@render icon(ICONS.back)}
							</button>
							<div class="head-text">
								<h2 class="heading">Add tracks</h2>
							</div>
							<label class="search wide">
								{@render icon(ICONS.search)}
								<input
									class="focus-none"
									bind:this={addField}
									bind:value={addQuery}
									type="search"
									placeholder="Search your library"
									aria-label="Search your library"
								/>
							</label>
						</header>

						{#if !addable.length}
							{#if addNeedle}
								{@render blank(
									ICONS.search,
									'No matches',
									`Nothing in your library matches “${addQuery.trim()}”.`
								)}
							{:else}
								{@render blank(
									ICONS.check,
									'Nothing left to add',
									'Every track in your library is already here.'
								)}
							{/if}
						{:else}
							<ul class="scroll picking">
								{#each addable as song (song.id)}
									{@const chosen = picked.has(song.id)}
									<li>
										<button
											type="button"
											class={['item pick focus-none', chosen && 'chosen']}
											aria-pressed={chosen}
											onclick={() => togglePick(song.id)}
										>
											<span class="thumb">
												<Artwork
													path={song.image}
													label={song.album || song.title}
													alt=""
													class="thumb-img"
												/>
												<span class="thumb-over" aria-hidden="true">
													{@render icon(chosen ? ICONS.check : ICONS.add)}
												</span>
											</span>
											<span class="text">
												<span class="name">{song.title}</span>
												<span class="sub">{song.artist}</span>
											</span>
											<span class="album">{song.album}</span>
											<span class="dur">{formatTime(song.duration)}</span>
										</button>
									</li>
								{/each}
							</ul>
						{/if}

						{#if picked.size}
							<div
								class="tray"
								transition:fly={{ y: 24, duration: 280, easing: easeEmphasizedDecel }}
							>
								<p aria-live="polite">{plural(picked.size)} selected</p>
								<button
									type="button"
									use:press
									class="text-btn focus-none"
									onclick={() => picked.clear()}
								>
									Clear
								</button>
								<button type="button" use:press class="pill primary focus-none" onclick={addPicked}>
									{@render icon(ICONS.add)} Add
								</button>
							</div>
						{/if}
					</div>
				{:else}
					<div class="mode">
						<header class="head">
							<div class="head-text">
								<h2 class="heading">Tracks</h2>
								{#if needle}
									<p class="found" aria-live="polite">{shown.length} of {items.length}</p>
								{/if}
							</div>
							{#if items.length}
								<div class="filters">
									<label class="search">
										{@render icon(ICONS.search)}
										<input
											class="focus-none"
											bind:this={searchField}
											bind:value={query}
											type="search"
											placeholder="Search"
											aria-label="Search this playlist"
											onkeydown={(e) => e.key === 'Escape' && (query = '')}
										/>
									</label>
									<SelectMenu
										options={SORTS}
										bind:value={sortKey}
										label="Sort by"
										size="pill"
										class="shrink-0"
									/>
									<button
										type="button"
										use:press
										class={['round filled focus-none', descending && 'flipped']}
										aria-label={descending ? 'Sorted descending' : 'Sorted ascending'}
										title={descending ? 'Descending' : 'Ascending'}
										onclick={() => (descending = !descending)}
									>
										{@render icon(ICONS.arrowUp)}
									</button>
								</div>
							{/if}
							<button
								type="button"
								use:press
								class="pill tonal add focus-none"
								disabled={!playlist}
								onclick={openAdd}
							>
								{@render icon(ICONS.add)} Add tracks
							</button>
						</header>

						{#if loaded && !items.length}
							{@render blank(
								ICONS.note,
								'This playlist is empty',
								'Add tracks from your library to get it going.'
							)}
						{:else if needle && !shown.length}
							{@render blank(
								ICONS.search,
								'No matches',
								`Nothing in this playlist matches “${query.trim()}”.`
							)}
						{:else}
							<ul
								class="scroll"
								ondragover={reorder.allow}
								ondrop={reorder.drop}
								ondragleave={reorder.leave}
							>
								{#each shown as song, i (song.id)}
									{@const index = song.playlistIndex - 1}
									{@const current = $viewSong.id === song.id}
									{@const active = current && $viewPlaying}
									<li
										data-index={index}
										animate:visibleFlip={{ duration: 300, easing: cubicOut }}
										class={[
											reorder.from === index && 'dragging',
											reorder.to === index && 'drop-before',
											reorder.to === index + 1 && i === shown.length - 1 && 'drop-after'
										]}
									>
										<div
											class={['item', current && 'current', menu?.id === song.id && 'menu-open']}
											role="button"
											tabindex="0"
											draggable={canReorder && !touch.current}
											aria-label="{active && isSource
												? 'Pause'
												: 'Play'} {song.title} by {song.artist}"
											onclick={() => playTrack(song)}
											onkeydown={(e) => {
												if (e.target !== e.currentTarget) return;
												if (e.key === 'Enter' || e.key === ' ') {
													e.preventDefault();
													e.stopPropagation();
													playTrack(song);
												}
											}}
											oncontextmenu={(e) => openContextMenu(e, song.id)}
											ondragstart={(e) => reorder.start(e, index)}
											ondragover={(e) => reorder.over(e, index)}
											ondragend={reorder.end}
										>
											<span class="number">
												{#if current}
													{@render equalizer(active)}
												{:else}
													{song.playlistIndex}
												{/if}
											</span>
											<span class="thumb">
												<Artwork
													path={song.image}
													label={song.album || song.title}
													alt=""
													class="thumb-img"
												/>
												<span class="thumb-over" aria-hidden="true">
													{#if current && touch.current}
														{@render equalizer(active)}
													{:else}
														{@render icon(active && isSource ? ICONS.pause : ICONS.play)}
													{/if}
												</span>
											</span>
											<span class="text">
												<span class="name" title={song.title}>{song.title}</span>
												<span class="sub" title={song.artist}>{song.artist}</span>
											</span>
											<span class="album" title={song.album}>{song.album}</span>
											{#if touch.current}
												<div class="touch-trail">
													<button
														type="button"
														use:press
														class="round focus-none"
														aria-label="More options for {song.title}"
														onclick={(e) => openMenu(e, song.id)}
													>
														{@render icon(ICONS.more)}
													</button>
													{#if canReorder}
														<span
															class="grip"
															role="presentation"
															onpointerdown={(e) => reorder.gripDown(e, index)}
															onpointermove={reorder.gripMove}
															onpointerup={reorder.gripUp}
															onpointercancel={reorder.gripUp}
															onclick={(e) => e.stopPropagation()}
															oncontextmenu={(e) => {
																e.preventDefault();
																e.stopPropagation();
															}}
														>
															{@render icon(ICONS.grip)}
														</span>
													{/if}
												</div>
											{:else}
												<div class="trail">
													<span class="dur">{formatTime(song.duration)}</span>
													<div class="actions">
														<button
															type="button"
															use:press
															class="round focus-none"
															aria-label="Remove {song.title} from playlist"
															title="Remove from playlist"
															onclick={(e) => {
																e.stopPropagation();
																void onRemove(index);
															}}
														>
															{@render icon(ICONS.remove)}
														</button>
														<button
															type="button"
															use:press
															class="round focus-none"
															aria-label="More options for {song.title}"
															title="More options"
															onclick={(e) => openMenu(e, song.id)}
														>
															{@render icon(ICONS.more)}
														</button>
													</div>
												</div>
											{/if}
										</div>
									</li>
								{/each}
							</ul>
						{/if}
					</div>
				{/if}
			</section>
		</div>
	{/if}
</div>

{#if menu && menuTrack}
	{@const target = menuTrack}
	{#key menu}
		<TrackMenu
			track={target}
			position={menu.position}
			onClose={() => (menu = null)}
			onRemove={() => void onRemove(target.playlistIndex - 1)}
		/>
	{/key}
{/if}

<style>
	.page {
		container: playlist / inline-size;
		--gap: 0.5rem;
		height: calc(100dvh - 7rem);
		padding: 0.5rem 0.5rem 0;
		color: rgb(var(--m3-scheme-on-surface));
	}

	:global(.inset-scrollbar) .page {
		--gap: 1rem;
		padding: 0;
	}

	.layout {
		display: grid;
		height: 100%;
		grid-template-columns: clamp(17rem, 29cqw, 30rem) minmax(0, 1fr);
		grid-template-rows: minmax(0, 1fr);
		gap: var(--gap);
	}

	.panel {
		display: flex;
		min-width: 0;
		min-height: 0;
		flex-direction: column;
		overflow: hidden;
		border-radius: 1.75rem;
		background: rgb(var(--m3-scheme-surface-container));
	}

	.missing {
		height: 100%;
	}

	button {
		position: relative;
		display: grid;
		flex: none;
		place-items: center;
		border: none;
		background: none;
		color: inherit;
		font: inherit;
		cursor: pointer;
		isolation: isolate;
		outline: none;
		-webkit-tap-highlight-color: transparent;
	}

	button::before {
		content: '';
		position: absolute;
		inset: 0;
		z-index: -1;
		border-radius: inherit;
		background: currentColor;
		opacity: 0;
		transition: opacity var(--m3-util-easing);
	}

	@media (hover: hover) {
		button:hover::before {
			opacity: 0.08;
		}

		.cover-edit:hover .cover-edit-chip {
			border-radius: 0.75rem;
		}

		.lead:hover,
		.tail:hover {
			border-radius: 1.75rem;
		}

		.tool:hover {
			border-radius: 1.375rem;
		}

		.item:hover {
			background: rgb(var(--m3-scheme-surface-container-high));
		}

		.item.current:hover,
		.item.chosen:hover {
			background: rgb(var(--m3-scheme-secondary-container));
		}

		.item:hover .thumb-over {
			opacity: 1;
		}
	}

	button:global([data-pressed])::before {
		opacity: 0.12;
	}

	button:focus-visible {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: 2px;
	}

	button:disabled {
		opacity: 0.38;
		pointer-events: none;
	}

	svg {
		flex: none;
		width: 1.25rem;
		height: 1.25rem;
	}

	.hero {
		container: hero / size;
		gap: 1.25rem;
		padding: 0.75rem;
		overflow-y: auto;
		scrollbar-width: none;
	}

	.cover {
		position: relative;
		flex: none;
		width: min(100%, max(8rem, 100cqh - 19rem));
		margin-inline: auto;
		aspect-ratio: 1;
		overflow: hidden;
		border-radius: 1rem;
		background: rgb(var(--m3-scheme-surface-container-high));
	}

	.cover :global(.cover-img) {
		width: 100%;
		height: 100%;
	}

	.cover-edit {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		border-radius: inherit;
		background: rgb(0 0 0 / 0.4);
		cursor: pointer;
	}

	.cover-edit:focus-within {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: -3px;
	}

	.cover-edit-chip {
		display: flex;
		height: 2.5rem;
		align-items: center;
		gap: 0.5rem;
		padding: 0 1rem 0 0.75rem;
		border-radius: 1.25rem;
		background: rgb(var(--m3-scheme-secondary-container));
		color: rgb(var(--m3-scheme-on-secondary-container));
		font-size: 0.875rem;
		font-weight: 600;
		transition: border-radius var(--m3-util-easing-fast-spatial);
	}

	.about {
		display: flex;
		flex: none;
		min-width: 0;
		flex-direction: column;
		gap: 0.375rem;
		padding-inline: 0.5rem;
	}

	.title {
		display: -webkit-box;
		overflow: hidden;
		margin: 0;
		padding-inline: 0.15em;
		margin-inline: -0.15em;
		color: rgb(var(--m3-scheme-primary));
		font-size: clamp(1.5rem, 8cqi, 2rem);
		line-height: 1.2;
		overflow-wrap: anywhere;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		font-weight: 1000;
		letter-spacing: 0.005em;
		font-variation-settings:
			'slnt' 0,
			'wdth' 140,
			'GRAD' 82,
			'XOPQ' 100,
			'XTRA' 468,
			'YOPQ' 79,
			'YTAS' 750,
			'YTDE' -203,
			'YTFI' 738,
			'YTLC' 514,
			'YTUC' 712;
	}

	.title.long {
		font-size: clamp(1.25rem, 6cqi, 1.625rem);
		-webkit-line-clamp: 3;
		line-clamp: 3;
	}

	.description {
		display: -webkit-box;
		overflow: hidden;
		color: rgb(var(--m3-scheme-on-surface));
		font-size: 0.9375rem;
		line-height: 1.375rem;
		overflow-wrap: anywhere;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
	}

	.meta {
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
		line-height: 1.25rem;
		font-weight: 500;
		font-variant-numeric: tabular-nums;
	}

	.field {
		display: flex;
		flex-direction: column;
		gap: 0.125rem;
		padding: 0.5rem 0.875rem;
		border-radius: 1rem;
		background: rgb(var(--m3-scheme-surface-container-highest));
	}

	.field:focus-within {
		box-shadow: inset 0 0 0 2px rgb(var(--m3-scheme-primary));
	}

	.field span {
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.75rem;
		line-height: 1rem;
		font-weight: 500;
	}

	.field textarea {
		width: 100%;
		border: none;
		outline: none;
		background: none;
		color: inherit;
		font: inherit;
		font-size: 0.9375rem;
		line-height: 1.375rem;
		resize: none;
	}

	.hero-actions {
		display: flex;
		flex: none;
		flex-direction: column;
		gap: 0.5rem;
		margin-top: auto;
	}

	.group,
	.tools {
		display: flex;
		align-items: center;
		gap: 0.25rem;
	}

	.lead,
	.tail,
	.tool,
	.pill {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.5rem;
		white-space: nowrap;
	}

	.lead,
	.tail {
		min-width: 0;
		height: 3.5rem;
		font-size: 1rem;
		font-weight: 600;
		transition:
			flex-grow var(--m3-util-easing-fast-spatial),
			border-radius var(--m3-util-easing-spatial),
			background-color var(--m3-util-easing);
	}

	.lead {
		flex: 1.35 1 0;
		border-radius: 1.75rem 0.5rem 0.5rem 1.75rem;
	}

	.tail {
		flex: 1 1 0;
		border-radius: 0.5rem 1.75rem 1.75rem 0.5rem;
	}

	.lead.playing {
		border-radius: 1rem;
	}

	.lead:global([data-pressed]),
	.tail:global([data-pressed]) {
		flex-grow: 1.7;
		border-radius: 1rem;
	}

	.primary {
		background: rgb(var(--m3-scheme-primary));
		color: rgb(var(--m3-scheme-on-primary));
	}

	.tonal {
		background: rgb(var(--m3-scheme-secondary-container));
		color: rgb(var(--m3-scheme-on-secondary-container));
	}

	.expand {
		display: none;
	}

	.play-icon {
		display: grid;
		place-items: center;
		animation: icon-pop 420ms cubic-bezier(0.34, 1.56, 0.64, 1);
	}

	.lead svg {
		width: 1.5rem;
		height: 1.5rem;
	}

	@keyframes icon-pop {
		0% {
			scale: 0.6;
			opacity: 0.4;
		}
		60% {
			scale: 1.12;
			opacity: 1;
		}
		100% {
			scale: 1;
		}
	}

	.tool {
		min-width: 0;
		flex: 1 1 0;
		height: 2.75rem;
		border-radius: 0.5rem;
		background: rgb(var(--m3-scheme-surface-container-highest));
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
		font-weight: 600;
		transition: border-radius var(--m3-util-easing-fast-spatial);
	}

	.tool svg {
		width: 1.125rem;
		height: 1.125rem;
	}

	.tool:first-child {
		border-start-start-radius: 1.375rem;
		border-end-start-radius: 1.375rem;
	}

	.tool:last-child {
		border-start-end-radius: 1.375rem;
		border-end-end-radius: 1.375rem;
	}

	.tool:global([data-pressed]) {
		border-radius: 0.75rem;
	}

	.tool.danger {
		background: rgb(var(--m3-scheme-error-container));
		color: rgb(var(--m3-scheme-on-error-container));
	}

	.tracks {
		container: tracks / inline-size;
	}

	.mode {
		position: relative;
		display: flex;
		min-height: 0;
		flex: 1;
		flex-direction: column;
	}

	.head {
		display: flex;
		flex: none;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.75rem;
		padding: 0.875rem 1rem 0.625rem 1.25rem;
	}

	.head:has(> .round) {
		padding-left: 0.75rem;
	}

	.head-text {
		display: flex;
		min-width: 0;
		flex: 1;
		align-items: baseline;
		gap: 0.625rem;
		white-space: nowrap;
	}

	.heading {
		margin: 0;
		font-size: 1.375rem;
		line-height: 1.75rem;
		font-weight: 700;
	}

	.found {
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
		font-variant-numeric: tabular-nums;
	}

	.filters {
		display: flex;
		min-width: 0;
		align-items: center;
		gap: 0.5rem;
	}

	.search {
		display: flex;
		width: 13rem;
		min-width: 0;
		height: 2.5rem;
		align-items: center;
		gap: 0.5rem;
		padding: 0 0.875rem;
		border-radius: 1.25rem;
		background: rgb(var(--m3-scheme-surface-container-highest));
		color: rgb(var(--m3-scheme-on-surface-variant));
		cursor: text;
	}

	.search.wide {
		width: min(22rem, 55%);
	}

	.search:focus-within {
		box-shadow: inset 0 0 0 2px rgb(var(--m3-scheme-primary));
	}

	.search input {
		width: 100%;
		min-width: 0;
		border: none;
		outline: none;
		background: none;
		color: rgb(var(--m3-scheme-on-surface));
		font: inherit;
		font-size: 0.875rem;
	}

	.search input::placeholder {
		color: rgb(var(--m3-scheme-on-surface-variant));
	}

	.round {
		width: 2.25rem;
		height: 2.25rem;
		border-radius: 1.125rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
		transition: border-radius var(--m3-util-easing-fast-spatial);
	}

	.head .round {
		width: 2.5rem;
		height: 2.5rem;
		border-radius: 1.25rem;
	}

	.round:global([data-pressed]),
	.head .round:global([data-pressed]) {
		border-radius: 0.625rem;
	}

	.round.filled {
		background: rgb(var(--m3-scheme-surface-container-highest));
	}

	.round.filled svg {
		transition: rotate var(--m3-util-easing-fast-spatial);
	}

	.round.flipped svg {
		rotate: 180deg;
	}

	.pill {
		height: 2.5rem;
		padding: 0 1.125rem 0 0.875rem;
		border-radius: 1.25rem;
		font-size: 0.875rem;
		font-weight: 600;
		transition: border-radius var(--m3-util-easing-fast-spatial);
	}

	.pill:global([data-pressed]) {
		border-radius: 0.625rem;
	}

	.scroll {
		min-height: 0;
		flex: 1;
		margin: 0 0.25rem 0.5rem;
		padding: 0.5rem 0.5rem 1.5rem;
		overflow-y: auto;
		overscroll-behavior: contain;
		list-style: none;
		mask-image: linear-gradient(
			to bottom,
			transparent,
			black 0.5rem,
			black calc(100% - 1.5rem),
			transparent
		);
	}

	.scroll.picking {
		padding-bottom: 5.5rem;
	}

	li {
		position: relative;
		padding-block: 1px;
		transition: opacity var(--m3-util-easing);
	}

	.picking li {
		content-visibility: auto;
		contain-intrinsic-size: auto 4.25rem;
	}

	li.dragging {
		opacity: 0.4;
	}

	li.drop-before::before,
	li.drop-after::after {
		content: '';
		position: absolute;
		right: 0.5rem;
		left: 0.5rem;
		z-index: 2;
		height: 2px;
		border-radius: 1px;
		background: rgb(var(--m3-scheme-primary));
		pointer-events: none;
	}

	li.drop-before::before {
		top: 0;
	}

	li.drop-after::after {
		bottom: 0;
	}

	.item {
		display: grid;
		width: 100%;
		grid-template-columns: 2rem 3.25rem minmax(0, 1fr) auto;
		align-items: center;
		gap: 0.875rem;
		padding: 0.4375rem 0.625rem 0.4375rem 0.375rem;
		border-radius: 1rem;
		text-align: left;
		cursor: pointer;
		outline: none;
		user-select: none;
		transition: background-color var(--m3-util-easing);
	}

	.item.pick {
		grid-template-columns: 3.25rem minmax(0, 1fr) auto;
		justify-items: stretch;
		padding-left: 0.625rem;
	}

	.item.pick::before {
		content: none;
	}

	.item:active,
	.item.menu-open,
	.item:focus-visible {
		background: rgb(var(--m3-scheme-surface-container-high));
	}

	.item:focus-visible {
		outline: 2px solid rgb(var(--m3-scheme-primary));
		outline-offset: -2px;
	}

	.item.current,
	.item.chosen {
		background: rgb(var(--m3-scheme-secondary-container) / 0.6);
	}

	.item.current:active,
	.item.current.menu-open {
		background: rgb(var(--m3-scheme-secondary-container));
	}

	.number {
		display: grid;
		place-items: center;
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
		font-weight: 500;
		font-variant-numeric: tabular-nums;
	}

	.eq {
		display: inline-flex;
		height: 0.875rem;
		align-items: flex-end;
		gap: 2px;
		color: rgb(var(--m3-scheme-primary));
	}

	.eq span {
		width: 3px;
		height: 100%;
		border-radius: 1.5px;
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

	.eq.paused span {
		animation-play-state: paused;
	}

	@keyframes eq {
		0% {
			scale: 1 0.25;
		}
		100% {
			scale: 1 1;
		}
	}

	.thumb {
		position: relative;
		width: 3.25rem;
		height: 3.25rem;
		overflow: hidden;
		border-radius: 0.625rem;
		transition: border-radius var(--m3-util-easing-fast-spatial);
	}

	.chosen .thumb {
		border-radius: 1.625rem;
	}

	.thumb :global(.thumb-img) {
		width: 100%;
		height: 100%;
	}

	.thumb-over {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		background: rgb(0 0 0 / 0.4);
		color: white;
		opacity: 0;
		transition: opacity var(--m3-util-easing);
	}

	.item:focus-visible .thumb-over,
	.chosen .thumb-over {
		opacity: 1;
	}

	.chosen .thumb-over {
		background: rgb(var(--m3-scheme-primary));
		color: rgb(var(--m3-scheme-on-primary));
	}

	.text {
		display: flex;
		min-width: 0;
		flex-direction: column;
		gap: 0.125rem;
	}

	.name,
	.sub,
	.album {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.name {
		font-size: 0.9375rem;
		line-height: 1.25rem;
		font-weight: 500;
	}

	.current .name {
		color: rgb(var(--m3-scheme-primary));
		font-weight: 700;
	}

	.sub,
	.album {
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
		line-height: 1.125rem;
	}

	.album {
		display: none;
	}

	.trail {
		display: grid;
		align-items: center;
		justify-items: end;
	}

	.trail > * {
		grid-area: 1 / 1;
	}

	.touch-trail {
		display: flex;
		align-items: center;
		justify-content: flex-end;
	}

	.touch-trail .round {
		width: 2.5rem;
		height: 2.5rem;
		border-radius: 1.25rem;
	}

	.grip {
		display: grid;
		width: 2.5rem;
		height: 3rem;
		place-items: center;
		color: rgb(var(--m3-scheme-on-surface-variant));
		cursor: grab;
		touch-action: none;
	}

	.dur {
		padding-right: 0.375rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.75rem;
		font-variant-numeric: tabular-nums;
		text-align: right;
		transition: opacity var(--m3-util-easing);
	}

	.actions {
		display: flex;
		opacity: 0;
		pointer-events: none;
		transition: opacity var(--m3-util-easing);
	}

	.item:hover .actions,
	.item:focus-within .actions,
	.item.menu-open .actions {
		opacity: 1;
		pointer-events: auto;
	}

	.item:hover .trail .dur,
	.item:focus-within .trail .dur,
	.item.menu-open .trail .dur {
		opacity: 0;
	}

	.tray {
		position: absolute;
		right: 1rem;
		bottom: 1rem;
		left: 1rem;
		z-index: 3;
		display: flex;
		max-width: 28rem;
		align-items: center;
		gap: 0.5rem;
		margin-inline: auto;
		padding: 0.5rem 0.5rem 0.5rem 1.25rem;
		border-radius: 1.75rem;
		background: rgb(var(--m3-scheme-inverse-surface));
		color: rgb(var(--m3-scheme-inverse-on-surface));
		box-shadow: 0 0.5rem 1.5rem -0.5rem rgb(0 0 0 / 0.45);
	}

	.tray p {
		min-width: 0;
		flex: 1;
		font-size: 0.875rem;
		font-weight: 600;
	}

	.tray .primary {
		background: rgb(var(--m3-scheme-inverse-primary));
		color: rgb(var(--m3-scheme-inverse-surface));
	}

	.text-btn {
		height: 2.5rem;
		padding: 0 1rem;
		border-radius: 1.25rem;
		font-size: 0.875rem;
		font-weight: 600;
	}

	.empty {
		display: flex;
		flex: 1;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 0.25rem;
		padding: 2rem;
		text-align: center;
	}

	.empty-badge {
		display: grid;
		width: 3.5rem;
		height: 3.5rem;
		margin-bottom: 0.75rem;
		place-items: center;
		border-radius: 1.75rem;
		background: rgb(var(--m3-scheme-surface-container-high));
		color: rgb(var(--m3-scheme-on-surface-variant));
	}

	.empty-badge svg {
		width: 1.5rem;
		height: 1.5rem;
	}

	.empty-title {
		font-size: 1rem;
		line-height: 1.5rem;
		font-weight: 600;
	}

	.empty-body {
		max-width: 18rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
		line-height: 1.25rem;
	}

	@container tracks (min-width: 44rem) {
		.item {
			grid-template-columns: 2rem 3.25rem minmax(0, 1.3fr) minmax(0, 1fr) 5rem;
		}

		.item.pick {
			grid-template-columns: 3.25rem minmax(0, 1.3fr) minmax(0, 1fr) 5rem;
		}

		.album {
			display: block;
		}
	}

	@container tracks (max-width: 44rem) {
		.filters {
			order: 3;
			flex-basis: 100%;
		}

		.filters .search {
			width: auto;
			flex: 1;
		}
	}

	@media (width >= 48rem) {
		@container playlist (max-width: 46rem) {
			.layout {
				grid-template-columns: minmax(0, 1fr);
				grid-template-rows: auto minmax(0, 1fr);
			}

			.hero {
				display: grid;
				container-type: inline-size;
				grid-template-columns: 11rem minmax(0, 1fr);
				grid-template-rows: 1fr auto;
				gap: 0.5rem 1rem;
			}

			.cover {
				width: 11rem;
				grid-row: 1 / 3;
				align-self: start;
			}

			.about {
				gap: 0.125rem;
				padding-top: 0.25rem;
			}

			.title,
			.title.long {
				font-size: 1.375rem;
				-webkit-line-clamp: 1;
				line-clamp: 1;
			}

			.description {
				-webkit-line-clamp: 1;
				line-clamp: 1;
			}

			.lead,
			.tail {
				height: 2.75rem;
				font-size: 0.875rem;
			}

			.tool {
				height: 2.25rem;
			}
		}
	}

	@media (width < 48rem) {
		.page:not(.adding) {
			height: auto !important;
		}

		.page:not(.adding) .layout {
			height: auto;
		}

		.layout {
			display: flex;
			flex-direction: column;
		}

		.adding .hero {
			display: none;
		}

		.adding .tracks {
			flex: 1;
		}

		.hero {
			container-type: inline-size;
			gap: 0.75rem;
			overflow: visible;
		}

		.cover {
			width: min(72%, 18rem);
			margin-top: 0.5rem;
			border-radius: 1.5rem;
		}

		.editing .cover {
			width: 10rem;
		}

		.hero:not(.editing) .about {
			align-items: center;
			gap: 0.125rem;
			text-align: center;
		}

		.description {
			font-size: 0.875rem;
			line-height: 1.25rem;
			-webkit-line-clamp: 1;
			line-clamp: 1;
		}

		.meta {
			overflow: hidden;
			max-width: 100%;
			text-overflow: ellipsis;
			white-space: nowrap;
		}

		.hero-actions {
			gap: 0;
		}

		.lead,
		.tail,
		.expand {
			height: 3rem;
		}

		.tail:not(:last-child) {
			border-radius: 0.5rem;
		}

		.expand {
			display: grid;
			width: 3rem;
			border-radius: 0.5rem 1.5rem 1.5rem 0.5rem;
			transition: border-radius var(--m3-util-easing-fast-spatial);
		}

		.expand svg {
			width: 1.5rem;
			height: 1.5rem;
			transition: rotate var(--m3-util-easing-fast-spatial);
		}

		.open .expand {
			border-radius: 1.5rem;
		}

		.open .expand svg {
			rotate: 180deg;
		}

		.tools {
			height: 0;
			overflow: clip;
			opacity: 0;
			visibility: hidden;
			transition:
				height var(--m3-util-easing-fast-spatial),
				margin-top var(--m3-util-easing-fast-spatial),
				opacity var(--m3-util-easing),
				visibility var(--m3-util-easing);
		}

		.open .tools {
			height: 2.75rem;
			margin-top: 0.5rem;
			opacity: 1;
			visibility: visible;
		}

		.field textarea,
		.search input {
			font-size: 1rem;
		}

		.tracks {
			overflow: clip;
		}

		.head {
			position: sticky;
			top: -3.5rem;
			z-index: 4;
			padding: 0.875rem 0.75rem 0.625rem 1.25rem;
			background: rgb(var(--m3-scheme-surface-container));
		}

		.filters {
			margin-left: -0.5rem;
			flex-basis: calc(100% + 0.5rem);
		}

		.search.wide {
			width: 100%;
			margin-left: 0;
		}

		.scroll:not(.picking) {
			margin: 0;
			padding: 0 0.5rem 0.75rem;
			overflow: visible;
			mask-image: none;
		}

		.item {
			grid-template-columns: 3.25rem minmax(0, 1fr) auto;
			padding: 0.4375rem 0 0.4375rem 0.5rem;
			-webkit-tap-highlight-color: transparent;
		}

		.item.pick {
			padding-inline: 0.5rem;
		}

		.number {
			display: none;
		}

		.current .thumb-over {
			opacity: 1;
		}

		.current .eq {
			color: inherit;
		}

		.empty {
			padding-block: 3rem;
		}
	}
</style>
