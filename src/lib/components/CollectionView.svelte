<script lang="ts">
	import { onMount, tick, untrack, type Snippet } from 'svelte';
	import { MediaQuery, SvelteSet } from 'svelte/reactivity';
	import { fly } from 'svelte/transition';
	import { easeEmphasizedDecel } from 'm3-svelte';
	import { artistText } from '#lib/artists.ts';
	import type { CollectionItem, CollectionKind } from '#lib/collections.ts';
	import type { Album, Song } from '#lib/types/index.ts';
	import { tracks } from '#lib/global.svelte.ts';
	import { queueState, shuffleEnabled, sortCache } from '#lib/store.ts';
	import { isRemote, viewPlaying, viewSong } from '#lib/nowPlaying.ts';
	import { startPlayback, togglePlay } from '#lib/player.ts';
	import { addToQueue } from '#lib/queue.ts';
	import { toast } from '#lib/toast.ts';
	import { DEFAULT_PLAYLIST_NAME } from '#lib/collections.ts';
	import { sortItems } from '#lib/sort.ts';
	import { VirtualList } from '#lib/virtualList.svelte.ts';
	import { FlipList } from '#lib/flip.svelte.ts';
	import { PLAYER_ICONS, formatTime, formatTotal, press } from '#lib/playerUi.ts';
	import { longPress } from '#lib/longPress.ts';
	import { Reorder } from '#lib/reorder.svelte.ts';
	import { fillScroller, findScroller } from '#lib/scroller.ts';
	import Artwork from './Artwork.svelte';
	import CollectionCard from './CollectionCard.svelte';
	import SearchField from './SearchField.svelte';
	import SortControls from './SortControls.svelte';
	import TrackMenu from './TrackMenu.svelte';

	type SortKey = 'position' | 'title' | 'artist' | 'album' | 'year' | 'duration';

	let {
		kind = 'playlist',
		collection = null,
		loaded,
		items = [],
		subtitle,
		details = [],
		albums = [],
		creating = false,
		mix,
		picked = new SvelteSet(),
		onSave,
		onCancel,
		onSend,
		onDelete,
		onTrackDelete,
		onAdd,
		onRemove,
		onMove
	}: {
		kind?: CollectionKind;
		collection?: {
			id: string;
			name: string;
			description?: string;
			image?: string | Blob;
			tracks?: string[];
		} | null;
		loaded: boolean;
		items?: CollectionItem[];
		subtitle?: Snippet;
		details?: string[];
		albums?: Album[];
		creating?: boolean;
		mix?: { saved: boolean; onToggle: () => void; onCopy: () => Promise<void> };
		picked?: SvelteSet<string>;
		onSave?: (name: string, description: string, image: Blob | null) => Promise<void>;
		onCancel?: () => void;
		onSend?: () => void;
		onTrackDelete?: () => void;
		onDelete?: () => Promise<void>;
		onAdd?: (ids: string[]) => Promise<void>;
		onRemove?: (index: number) => Promise<void>;
		onMove?: (from: number, to: number) => Promise<void>;
	} = $props();

	const ICONS = {
		...PLAYER_ICONS,
		grip: 'M9 20q-.825 0-1.412-.587T7 18t.588-1.412T9 16t1.413.588T11 18t-.587 1.413T9 20m6 0q-.825 0-1.412-.587T13 18t.588-1.412T15 16t1.413.588T17 18t-.587 1.413T15 20m-6-6q-.825 0-1.412-.587T7 12t.588-1.412T9 10t1.413.588T11 12t-.587 1.413T9 14m6 0q-.825 0-1.412-.587T13 12t.588-1.412T15 10t1.413.588T17 12t-.587 1.413T15 14M9 8q-.825 0-1.412-.587T7 6t.588-1.412T9 4t1.413.588T11 6t-.587 1.413T9 8m6 0q-.825 0-1.412-.587T13 6t.588-1.412T15 4t1.413.588T17 6t-.587 1.413T15 8',
		remove:
			'M14.4 21L13 19.6l2.6-2.6l-2.6-2.6l1.4-1.4l2.6 2.6l2.6-2.6l1.4 1.4l-2.6 2.6l2.6 2.6l-1.4 1.4l-2.6-2.6zM3 16v-2h7v2zm0-4v-2h11v2zm0-4V6h11v2z',
		edit: 'M5 19h1.425L16.2 9.225L14.775 7.8L5 17.575zm-2 2v-4.25L16.2 3.575q.3-.275.663-.425t.762-.15t.775.15t.65.45L20.425 5q.3.275.438.65T21 6.4q0 .4-.137.763t-.438.662L7.25 21zM19 6.4L17.6 5zm-3.525 2.125l-.7-.725L16.2 9.225z',
		send: 'M7 23q-.825 0-1.412-.587T5 21V3q0-.825.588-1.412T7 1h10q.825 0 1.413.588T19 3v3.1q.45.175.725.55T20 7.5v2q0 .475-.275.85T19 10.9V21q0 .825-.587 1.413T17 23zm0-2h10V3H7zm1-10v2h4.15l-1.55 1.6L12 16l4-4l-4-4l-1.4 1.4l1.55 1.6z',
		trash:
			'M7 21q-.825 0-1.412-.587T5 19V6H4V4h5V3h6v1h5v2h-1v13q0 .825-.587 1.413T17 21zM17 6H7v13h10zM9 17h2V8H9zm4 0h2V8h-2z',
		bookmark:
			'M5 21V5q0-.825.588-1.412T7 3h10q.825 0 1.413.588T19 5v16l-7-3zm2-3.05l5-2.15l5 2.15V5H7z',
		bookmarked: 'M5 21V5q0-.825.588-1.412T7 3h10q.825 0 1.413.588T19 5v16l-7-3z',
		copy: 'M9 18q-.825 0-1.412-.587T7 16V4q0-.825.588-1.412T9 2h9q.825 0 1.413.588T20 4v12q0 .825-.587 1.413T18 18zm0-2h9V4H9zm-4 6q-.825 0-1.412-.587T3 20V6h2v14h11v2z',
		photo:
			'M5 21q-.825 0-1.412-.587T3 19V5q0-.825.588-1.412T5 3h8v2H5v14h14v-8h2v8q0 .825-.587 1.413T19 21zm1-4h12l-3.75-5l-3 4L9 13zm11-8V7h-2V5h2V3h2v2h2v2h-2v2z'
	};

	const SORTS: Record<CollectionKind, { id: SortKey; name: string }[]> = {
		playlist: [
			{ id: 'position', name: 'Playlist order' },
			{ id: 'title', name: 'Title' },
			{ id: 'artist', name: 'Artist' },
			{ id: 'album', name: 'Album' },
			{ id: 'year', name: 'Year' },
			{ id: 'duration', name: 'Duration' }
		],
		album: [
			{ id: 'position', name: 'Album order' },
			{ id: 'title', name: 'Title' },
			{ id: 'duration', name: 'Duration' }
		],
		artist: [
			{ id: 'title', name: 'Title' },
			{ id: 'album', name: 'Album' },
			{ id: 'year', name: 'Year' },
			{ id: 'duration', name: 'Duration' }
		]
	};
	const ALBUM_SORTS = [
		{ id: 'year', name: 'Year' },
		{ id: 'name', name: 'Name' }
	];
	const ALBUM_CACHE = 'artist-albums';
	const KIND_NAMES = { playlist: 'Playlist', album: 'Album', artist: 'Artist' };
	const SORT_CACHE = untrack(() => `${mix ? 'mix' : kind}-tracks`);
	const isAlbum = $derived(kind === 'album');
	const isArtist = $derived(kind === 'artist');
	const kindName = $derived(mix ? 'Mix' : KIND_NAMES[kind]);
	const sourceType = $derived(mix ? 'custom' : kind);
	const sortOptions = $derived(
		mix ? [{ ...SORTS[kind][0], name: 'Mix order' }, ...SORTS[kind].slice(1)] : SORTS[kind]
	);
	const hasTools = $derived(!!onSend || !!onSave || !!mix);

	const touch = new MediaQuery('(max-width: 767.98px), (pointer: coarse)');

	let sortKey = $state<string>(sortCache[SORT_CACHE]?.sortKey ?? untrack(() => SORTS[kind][0].id));
	let descending = $state(sortCache[SORT_CACHE]?.descending ?? false);
	let editing = $state(untrack(() => creating));
	let query = $state('');
	let searchField = $state<SearchField>();
	let trackList = $state<HTMLUListElement>();
	let pickList = $state<HTMLUListElement>();
	let shelf = $state<HTMLUListElement>();

	const matches = (song: Song, text: string) =>
		[song.title, artistText(song), song.album].some((field) => field?.toLowerCase().includes(text));

	const sorted = $derived(sortItems(items, sortKey as SortKey, descending));
	const needle = $derived(query.trim().toLowerCase());
	const shown = $derived(needle ? sorted.filter((song) => matches(song, needle)) : sorted);
	const canReorder = $derived(
		!!onMove && sortKey === 'position' && !descending && !needle && (editing || !touch.current)
	);
	const showDiscs = $derived(sortKey === 'position' && items.some((song) => song.disc));
	const totalSeconds = $derived(items.reduce((sum, song) => sum + (song.duration || 0), 0));

	$effect(() => {
		sortCache[SORT_CACHE] = { items, sortKey, descending, sorted };
	});

	let albumSortKey = $state<string>(sortCache[ALBUM_CACHE]?.sortKey ?? 'year');
	let albumsDescending = $state(sortCache[ALBUM_CACHE]?.descending ?? true);
	const sortedAlbums = $derived(sortItems(albums, albumSortKey as keyof Album, albumsDescending));

	$effect(() => {
		if (!isArtist) return;
		sortCache[ALBUM_CACHE] = {
			items: albums,
			sortKey: albumSortKey,
			descending: albumsDescending,
			sorted: sortedAlbums
		};
	});

	const startsDisc = (list: CollectionItem[], index: number) =>
		showDiscs && list[index].disc !== list[index - 1]?.disc;

	const renderedTracks = new VirtualList<CollectionItem>({
		items: () => shown,
		key: (song) => song.id,
		list: () => trackList,
		estimate: 4.25,
		heading: (list, index) => (startsDisc(list, index) ? (index ? 2.875 : 1.875) : 0)
	});
	const renderedAlbums = new FlipList(
		() => sortedAlbums,
		() => shelf
	);

	const plural = (count: number) => `${count.toLocaleString()} ${count === 1 ? 'track' : 'tracks'}`;

	const isSource = $derived(
		!!collection &&
			!$isRemote &&
			$queueState.source.type === sourceType &&
			$queueState.source.id === collection.id
	);
	const playing = $derived(isSource && $viewPlaying);

	function playFrom(list: Song[], start: Song) {
		void startPlayback([...list], start, {
			type: sourceType,
			id: collection?.id,
			label: collection?.name ?? kindName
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
		if (!(await addToQueue(sorted, collection?.name ?? kindName))) return;
		toast.success(`Added ${plural(sorted.length)} to the queue`);
	}

	let expanded = $state(false);
	let saving = $state(false);
	let draftName = $state('');
	let draftDescription = $state('');
	let draftImage = $state<Blob | null>(null);
	let nameField = $state<HTMLTextAreaElement>();

	async function startEditing() {
		if (!collection) return;
		draftName = collection.name;
		draftDescription = collection.description ?? '';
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
			await onSave?.(draftName, draftDescription, draftImage);
			if (!creating) editing = false;
		} catch (error) {
			console.error('Unable to save playlist:', error);
			toast.error('Could not save the playlist.');
		} finally {
			saving = false;
		}
	}

	function cancel() {
		if (creating) onCancel?.();
		else editing = false;
	}

	function onEditKeydown(event: KeyboardEvent) {
		if (event.key === 'Escape') {
			event.stopPropagation();
			if (!creating) cancel();
		} else if (event.key === 'Enter' && !event.isComposing) {
			event.preventDefault();
			if (!creating) void save();
		}
	}

	onMount(() => {
		if (creating && !touch.current) nameField?.focus();
	});

	let adding = $state(untrack(() => creating));
	let root = $state<HTMLDivElement>();
	let returnTo = 0;
	let addQuery = $state('');
	let addField = $state<SearchField>();
	const candidates = $derived.by(() => {
		if (!adding) return [];
		const existing = new Set(collection?.tracks ?? []);
		return tracks()
			.filter((song) => !existing.has(song.id))
			.sort((a, b) => a.title.localeCompare(b.title));
	});
	const addNeedle = $derived(addQuery.trim().toLowerCase());
	const addable = $derived(
		addNeedle ? candidates.filter((song) => matches(song, addNeedle)) : candidates
	);

	const renderedPicks = new VirtualList<Song>({
		items: () => addable,
		key: (song) => song.id,
		list: () => pickList,
		estimate: 4.25
	});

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
		await onAdd?.(ids);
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

	function openMenuAt(id: string, x: number, y: number) {
		menu = { id, position: { top: y, left: clampLeft(x), above: y } };
	}

	function openContextMenu(event: MouseEvent, id: string) {
		event.preventDefault();
		openMenuAt(id, event.clientX, event.clientY);
	}

	const reorder = new Reorder((from, to) => void onMove?.(from, to));

	function onWindowKeydown(event: KeyboardEvent) {
		if (
			(event.metaKey || event.ctrlKey) &&
			!event.altKey &&
			!event.shiftKey &&
			event.key.toLowerCase() === 'f'
		) {
			const field = adding ? addField : searchField;
			if (!field) return;
			event.preventDefault();
			field.focus();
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

<div
	class={['page', creating ? 'creating' : adding && 'adding', isArtist && 'banner']}
	bind:this={root}
	use:fillScroller
>
	{#if loaded && !collection && !creating}
		<section class="panel missing">
			{@render blank(
				ICONS.note,
				`${kindName} not found`,
				isArtist
					? 'They may have been removed from your artists.'
					: 'It may have been deleted from this device.'
			)}
		</section>
	{:else}
		<div class="layout">
			<section class={['panel hero', editing && 'editing']} aria-label="{kindName} details">
				<div class="cover">
					{#if collection || creating}
						{@const name = collection?.name ?? (draftName.trim() || DEFAULT_PLAYLIST_NAME)}
						<Artwork
							path={(editing && draftImage) || collection?.image}
							label={name}
							alt={name}
							{kind}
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
							<span class="cover-edit-chip"
								>{@render icon(ICONS.photo)}
								{creating && !draftImage ? 'Add cover' : 'Change cover'}</span
							>
						</label>
					{/if}
				</div>

				<div class="about">
					{#if editing}
						{#if creating}
							<h1 class="sr-only">Create playlist</h1>
						{/if}
						<label class="field">
							<span>Name</span>
							<textarea
								class="focus-none"
								bind:this={nameField}
								bind:value={draftName}
								placeholder={creating ? DEFAULT_PLAYLIST_NAME : undefined}
								rows="1"
								onkeydown={onEditKeydown}
							></textarea>
						</label>
						<label class="field">
							<span>Description</span>
							<textarea
								class="focus-none"
								bind:value={draftDescription}
								placeholder={creating ? 'Optional' : undefined}
								rows="2"
								onkeydown={onEditKeydown}
							></textarea>
						</label>
					{:else if collection}
						<h1 class={['title', collection.name.length > 22 && 'long']} title={collection.name}>
							{collection.name}
						</h1>
						{#if subtitle}
							<p class="byline">{@render subtitle()}</p>
						{/if}
						{#if collection.description}
							<p class="description" title={collection.description}>{collection.description}</p>
						{/if}
						<p class="meta">
							{[
								...details,
								plural(items.length),
								...(totalSeconds ? [formatTotal(totalSeconds)] : [])
							].join(' · ')}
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
								{@render icon(ICONS.check)}
								{creating ? 'Create' : 'Save'}
							</button>
							<button type="button" use:press class="tail tonal focus-none" onclick={cancel}>
								Cancel
							</button>
						</div>
						{#if !creating}
							<div class="tools">
								<button type="button" use:press class="tool danger focus-none" onclick={onDelete}>
									{@render icon(ICONS.trash)} Delete playlist
								</button>
							</div>
						{/if}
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
								class={['tail tonal focus-none', !hasTools && 'middle']}
								disabled={!items.length}
								onclick={shuffleAll}
							>
								{@render icon(ICONS.shuffle)} Shuffle
							</button>
							{#if hasTools}
								<button
									type="button"
									use:press
									class="expand tonal focus-none"
									aria-label={expanded ? 'Fewer options' : 'More options'}
									aria-expanded={expanded}
									aria-controls="collection-tools"
									onclick={() => (expanded = !expanded)}
								>
									{@render icon(ICONS.chevronDown)}
								</button>
							{:else}
								<button
									type="button"
									use:press
									class="tail tonal focus-none"
									disabled={!items.length}
									title="Add all to queue"
									onclick={queueAll}
								>
									{@render icon(ICONS.queue)} Queue
								</button>
							{/if}
						</div>
						{#if hasTools}
							<div class="tools" id="collection-tools">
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
								{#if onSend}
									<button
										type="button"
										use:press
										class="tool focus-none"
										disabled={!items.length}
										title="Send to a device"
										onclick={onSend}
									>
										{@render icon(ICONS.send)} Send
									</button>
								{/if}
								{#if mix}
									<button
										type="button"
										use:press
										class={['tool focus-none', mix.saved && 'on']}
										disabled={!collection}
										aria-pressed={mix.saved}
										title={mix.saved
											? 'Remove from Playlists'
											: 'Keep in Playlists and let it update'}
										onclick={mix.onToggle}
									>
										{@render icon(mix.saved ? ICONS.bookmarked : ICONS.bookmark)}
										{mix.saved ? 'Saved' : 'Save'}
									</button>
									<button
										type="button"
										use:press
										class="tool focus-none"
										disabled={!items.length}
										title="Duplicate as a playlist that won't update"
										onclick={mix.onCopy}
									>
										{@render icon(ICONS.copy)} Duplicate
									</button>
								{/if}
								{#if onSave}
									<button
										type="button"
										use:press
										class="tool focus-none"
										disabled={!collection}
										title="Edit details"
										onclick={startEditing}
									>
										{@render icon(ICONS.edit)} Edit
									</button>
								{/if}
							</div>
						{/if}
					{/if}
				</div>
			</section>

			{#if albums.length}
				<section class="panel aside" aria-label="Albums">
					<header class="head">
						<div class="head-text">
							<h2 class="heading">Albums</h2>
						</div>
						<SortControls
							options={ALBUM_SORTS}
							bind:sortKey={albumSortKey}
							bind:descending={albumsDescending}
						/>
					</header>
					<ul class="scroll shelf" bind:this={shelf}>
						{#each renderedAlbums.items as album (album.id)}
							<li>
								<CollectionCard kind="album" item={album} caption={String(album.year || '')} />
							</li>
						{/each}
					</ul>
				</section>
			{/if}

			<section class="panel tracks" aria-label={adding ? 'Add tracks' : 'Tracks'}>
				{#if adding}
					<div
						class="mode"
						in:fly={{ x: 24, duration: 320, easing: easeEmphasizedDecel }}
						role="presentation"
						onkeydown={(e) => e.key === 'Escape' && !creating && closeAdd()}
					>
						<header class={['head', creating && 'short']}>
							{#if !creating}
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
							{/if}
							<div class="head-text">
								<h2 class="heading">Add tracks</h2>
							</div>
							<SearchField
								bind:this={addField}
								bind:value={addQuery}
								placeholder="Search your library"
								class="wide"
							/>
						</header>

						{#if loaded && !addable.length}
							{#if addNeedle}
								{@render blank(
									ICONS.search,
									'No matches',
									`Nothing in your library matches “${addQuery.trim()}”.`
								)}
							{:else if !tracks().length}
								{@render blank(
									ICONS.note,
									'Your library is empty',
									'Upload some music and it will show up here.'
								)}
							{:else}
								{@render blank(
									ICONS.check,
									'Nothing left to add',
									'Every track in your library is already here.'
								)}
							{/if}
						{:else}
							<ul
								class="scroll picking"
								bind:this={pickList}
								data-total-count={renderedPicks.count}
							>
								{#each renderedPicks.entries as { item: song, index, margin } (song.id)}
									{@const chosen = picked.has(song.id)}
									<li
										aria-posinset={index + 1}
										aria-setsize={renderedPicks.count}
										style:margin
									>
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
												<span class="sub">{artistText(song)}</span>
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
								{#if creating}
									<button
										type="button"
										use:press
										class="pill primary create focus-none"
										disabled={saving}
										onclick={save}
									>
										{@render icon(ICONS.check)} Create
									</button>
								{:else}
									<button
										type="button"
										use:press
										class="pill primary focus-none"
										onclick={addPicked}
									>
										{@render icon(ICONS.add)} Add
									</button>
								{/if}
							</div>
						{/if}
					</div>
				{:else}
					<div class="mode">
						<header class={['head', !onAdd && 'short']}>
							<div class="head-text">
								<h2 class="heading">Tracks</h2>
								{#if needle}
									<p class="found" aria-live="polite">{shown.length} of {items.length}</p>
								{/if}
							</div>
							{#if items.length}
								<div class="filters">
									<SearchField
										bind:this={searchField}
										bind:value={query}
										label="Search this {kindName.toLowerCase()}"
									/>
									<SortControls options={sortOptions} bind:sortKey bind:descending />
								</div>
							{/if}
							{#if onAdd}
								<button
									type="button"
									use:press
									class="pill tonal add focus-none"
									disabled={!collection}
									onclick={openAdd}
								>
									{@render icon(ICONS.add)} Add tracks
								</button>
							{/if}
						</header>

						{#if loaded && !items.length}
							{@render blank(
								ICONS.note,
								`This ${kindName.toLowerCase()} is empty`,
								onAdd
									? 'Add tracks from your library to get it going.'
									: mix
										? 'Nothing in your library fits it right now.'
										: 'Its tracks may have been deleted from this device.'
							)}
						{:else if needle && !shown.length}
							{@render blank(
								ICONS.search,
								'No matches',
								`Nothing in this ${kindName.toLowerCase()} matches “${query.trim()}”.`
							)}
						{:else}
							<ul
								class="scroll"
								bind:this={trackList}
								data-total-count={renderedTracks.count}
								ondragover={reorder.allow}
								ondrop={reorder.drop}
								ondragleave={reorder.leave}
							>
								{#each renderedTracks.entries as { item: song, index: i, margin } (song.id)}
									{@const index = song.position - 1}
									{@const current = $viewSong.id === song.id}
									{@const active = current && $viewPlaying}
									<li
										data-index={index}
										aria-posinset={i + 1}
										aria-setsize={renderedTracks.count}
										style:margin
										class={[
											reorder.from === index && 'dragging',
											reorder.to === index && 'drop-before',
											reorder.to === index + 1 && i === renderedTracks.count - 1 && 'drop-after'
										]}
									>
										{#if startsDisc(renderedTracks.items, i)}
											<h3 class={['disc', !i && 'first']}>Disc {song.disc}</h3>
										{/if}
										<div
											class={[
												'item',
												isAlbum && 'plain',
												isArtist && 'unnumbered',
												current && 'current',
												menu?.id === song.id && 'menu-open'
											]}
											role="button"
											tabindex="0"
											draggable={canReorder && !touch.current}
											aria-label="{active && isSource
												? 'Pause'
												: 'Play'} {song.title} by {artistText(song)}"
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
											use:longPress={(x, y) => openMenuAt(song.id, x, y)}
											ondragstart={(e) => reorder.start(e, index)}
											ondragover={(e) => reorder.over(e, index)}
											ondragend={reorder.end}
										>
											{#if !isArtist}
												<span class="number">
													{#if current}
														{@render equalizer(active)}
													{:else}
														<span>{song.number ?? song.position}</span>
													{/if}
													{#if isAlbum}
														<span class="number-play" aria-hidden="true">
															{@render icon(active && isSource ? ICONS.pause : ICONS.play)}
														</span>
													{/if}
												</span>
											{/if}
											{#if !isAlbum}
												<span class="thumb">
													<Artwork
														path={song.image}
														label={song.album || song.title}
														alt=""
														class="thumb-img"
													/>
													<span class="thumb-over" aria-hidden="true">
														{#if current && (touch.current || isArtist)}
															{@render equalizer(active)}
														{:else}
															{@render icon(active && isSource ? ICONS.pause : ICONS.play)}
														{/if}
													</span>
												</span>
											{/if}
											<span class="text">
												<span class="name" title={song.title}>{song.title}</span>
												<span class="sub">{isArtist ? song.album : artistText(song)}</span>
											</span>
											{#if kind === 'playlist'}
												<span class="album" title={song.album}>{song.album}</span>
											{/if}
											{#if touch.current}
												<div class="touch-trail">
													<span class="dur">{formatTime(song.duration)}</span>
													{#if canReorder}
														<span
															class="grip"
															data-no-long-press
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
														{#if onRemove}
															<button
																type="button"
																use:press
																class="round focus-none"
																aria-label="Remove {song.title} from playlist"
																title="Remove from playlist"
																onclick={(e) => {
																	e.stopPropagation();
																	void onRemove?.(index);
																}}
															>
																{@render icon(ICONS.remove)}
															</button>
														{/if}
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
			onRemove={onRemove && (() => void onRemove(target.position - 1))}
			onDelete={onTrackDelete}
		/>
	{/key}
{/if}

<style>
	.page {
		container: collection / inline-size;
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

		.item:hover .thumb-over,
		.item:hover .number-play {
			opacity: 1;
		}

		.plain:hover .number > :not(.number-play) {
			opacity: 0;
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

	.byline {
		overflow: hidden;
		padding-inline: 0.15em;
		margin-inline: -0.15em;
		color: rgb(var(--m3-scheme-on-surface));
		font-size: 1.125rem;
		line-height: 1.5rem;
		font-weight: 650;
		font-variation-settings:
			'slnt' -7,
			'wdth' 60,
			'GRAD' 100,
			'XOPQ' 96,
			'XTRA' 468,
			'YOPQ' 79,
			'YTAS' 750,
			'YTDE' -203,
			'YTFI' 738,
			'YTLC' 514,
			'YTUC' 712;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.byline :global(a) {
		color: inherit;
		text-decoration: none;
	}

	.byline :global(a:hover),
	.byline :global(a:focus-visible) {
		text-decoration: underline;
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

	.field textarea::placeholder {
		color: rgb(var(--m3-scheme-on-surface-variant) / 0.7);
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

	.tail.middle {
		border-radius: 0.5rem;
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

	.tool.on {
		background: rgb(var(--m3-scheme-secondary-container));
		color: rgb(var(--m3-scheme-on-secondary-container));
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

	.head :global(.wide) {
		width: min(22rem, 55%);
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
		contain: content;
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
		-webkit-touch-callout: none;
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

	.number > * {
		grid-area: 1 / 1;
	}

	.number-play {
		display: grid;
		color: rgb(var(--m3-scheme-on-surface));
		opacity: 0;
	}

	.item.unnumbered {
		grid-template-columns: 3.25rem minmax(0, 1fr) auto;
		padding-left: 0.625rem;
	}

	.unnumbered.current .thumb-over {
		opacity: 1;
	}

	.unnumbered .eq {
		color: inherit;
	}

	.shelf {
		display: grid;
		align-content: start;
		grid-template-columns: repeat(auto-fill, minmax(9.5rem, 1fr));
		gap: 0.25rem;
	}

	.item.plain {
		grid-template-columns: 2rem minmax(0, 1fr) auto;
		padding-block: 0.625rem;
	}

	.disc {
		margin: 0;
		padding: 1.25rem 0.875rem 0.375rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
		line-height: 1.25rem;
		font-weight: 600;
	}

	.disc.first {
		padding-top: 0.25rem;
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

	.plain .name,
	.plain .sub {
		min-height: 1lh;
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

		.filters :global(.search) {
			width: auto;
			flex: 1;
		}
	}

	@media (width >= 48rem) {
		.tray .create {
			display: none;
		}

		.banner .layout {
			grid-template-columns: minmax(0, 1fr) clamp(19rem, 34cqw, 36rem);
			grid-template-rows: auto minmax(0, 1fr);
		}

		.banner .hero {
			display: grid;
			container-type: inline-size;
			grid-column: 1 / -1;
			grid-template-columns: 12rem minmax(0, 1fr);
			grid-template-rows: 1fr auto;
			gap: 1rem 1.25rem;
		}

		.banner .cover {
			width: 12rem;
			grid-row: 1 / 3;
		}

		.banner .about {
			align-self: end;
			padding-inline: 0.25rem;
		}

		.banner .title,
		.banner .title.long {
			font-size: clamp(1.75rem, 5.5cqi, 4rem);
			line-height: 1.1;
			-webkit-line-clamp: 2;
			line-clamp: 2;
		}

		.banner .title.long {
			font-size: clamp(1.5rem, 4cqi, 2.75rem);
		}

		.banner .group {
			max-width: 30rem;
		}

		.banner .tracks {
			grid-row: 2;
			grid-column: 1 / -1;
		}

		.banner .aside {
			grid-row: 2;
			grid-column: 2;
		}

		.banner .aside ~ .tracks {
			grid-column: 1;
		}

		@container collection (max-width: 46rem) {
			.banner .layout {
				display: flex;
				flex-direction: column;
				overflow-y: auto;
				border-radius: 1.75rem;
				scrollbar-width: none;
			}

			.banner .panel {
				flex: none;
			}

			.banner .tracks .scroll {
				overflow: visible;
				mask-image: none;
			}

			.banner .aside .shelf {
				display: flex;
				overflow-x: auto;
				padding-bottom: 0.5rem;
				mask-image: none;
			}

			.banner .shelf li {
				width: 11rem;
				flex: none;
			}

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
		.page {
			padding-inline: 0;
		}

		.page:not(.adding) {
			height: auto !important;
		}

		.page:not(.adding) .layout {
			height: auto;
		}

		.panel {
			border-radius: 0;
			background: none;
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
			padding-block: 0.25rem 0;
			overflow: visible;
		}

		.cover {
			width: min(72%, 18rem);
			border-radius: 1.5rem;
		}

		.about {
			padding-inline: 0;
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

		.field textarea {
			font-size: 1rem;
		}

		.page:not(.adding) .tracks {
			overflow: visible;
		}

		.head {
			position: sticky;
			top: -3.5rem;
			z-index: 4;
			padding: 0.875rem 0.75rem 0.625rem;
			background: rgb(var(--m3-scheme-background));
		}

		.head.short {
			top: -2.75rem;
		}

		.head > .round {
			margin-left: -0.5rem;
		}

		.head :global(.wide) {
			width: 100%;
		}

		.scroll {
			margin: 0;
			padding-inline: 0.25rem;
		}

		.page:not(.adding) .scroll {
			padding-block: 0 0.75rem;
			overflow: visible;
			mask-image: none;
		}

		.item {
			padding: 0.4375rem 0.5rem;
			-webkit-tap-highlight-color: transparent;
		}

		.item:not(.pick) {
			grid-auto-columns: auto;
			grid-auto-flow: column;
			grid-template-columns: 3.25rem minmax(0, 1fr);
		}

		.item.plain {
			grid-template-columns: 2rem minmax(0, 1fr);
		}

		.item:has(.grip) {
			padding-right: 0;
		}

		.touch-trail .dur,
		.touch-trail:not(:has(.grip)) {
			display: none;
		}

		.item.pick {
			padding-inline: 0.5rem;
		}

		.tray {
			right: 0.5rem;
			bottom: 0.5rem;
			left: 0.5rem;
		}

		.creating .tray {
			position: sticky;
			width: calc(100% - 1rem);
		}

		.banner .aside .head {
			position: static;
			padding-bottom: 0.25rem;
		}

		.page.banner .aside .shelf {
			display: flex;
			gap: 0;
			overflow-x: auto;
			padding-block: 0;
			scroll-padding-inline: 0.25rem;
			scroll-snap-type: x proximity;
			scrollbar-width: none;
		}

		.banner .shelf li {
			width: 10.5rem;
			flex: none;
			scroll-snap-align: start;
		}

		.item.unnumbered {
			padding-left: 0.5rem;
		}

		.item:not(.plain) .number {
			display: none;
		}

		.item.plain {
			padding-left: 0.125rem;
		}

		.byline {
			max-width: 100%;
		}

		.current .thumb-over {
			opacity: 1;
		}

		.thumb-over .eq {
			color: inherit;
		}

		.empty {
			padding-block: 3rem;
		}
	}
</style>
