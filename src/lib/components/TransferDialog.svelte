<script lang="ts">
	import type { Snippet } from 'svelte';
	import { get } from 'svelte/store';
	import { SvelteSet } from 'svelte/reactivity';
	import { Button, Dialog, LinearProgress } from 'm3-svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import type { TransferFile } from '#shared/types/peer.ts';
	import { DEVICE_PROTOCOL } from '#shared/types/peer.ts';
	import { artistText, formatArtists } from '#lib/artists.ts';
	import { OPFS } from '#lib/opfs.ts';
	import { IFS } from '#lib/ifs.ts';
	import UserSettings, { INTERNAL_LOCATION } from '#lib/preferences/usersettings.ts';
	import { openTrackFile } from '#lib/library.ts';
	import { friends, isLoggedIn, onlineFriends, p2pEnabled, socketEnabled } from '#lib/store.ts';
	import { SERVER } from '#lib/api/urls.ts';
	import type { Friend } from '#lib/types/index.ts';
	import AppIcon from './AppIcon.svelte';
	import DeviceMessage from './DeviceMessage.svelte';
	import SelectMenu from './SelectMenu.svelte';
	import BatchTracks, { type BatchTrackRow } from './BatchTracks.svelte';
	import {
		acceptBatch,
		acceptIncoming,
		albumToSend,
		answerOffer,
		cancelIncoming,
		cancelIncomingBatch,
		closeIncoming,
		closeIncomingBatch,
		confirmIncoming,
		countTracks,
		declineBatch,
		devices,
		formatSize,
		groupOf,
		incomingBatches,
		incomingTransfers,
		isBatchOver,
		isOver,
		isReceived,
		MAX_NAME,
		openPlaylist,
		playlistToSend,
		renameSelf,
		selfId,
		sendSync,
		tracksToSend,
		transferDevices,
		type BatchDuplicateChoice,
		type IncomingBatch,
		type SendTarget
	} from '#lib/devices.ts';

	/**
	 * One track another device is sending to this one. This device's own sends are toasts (see
	 * showProgress in devices.ts), so they never block the page.
	 */
	interface Shown {
		id: string;
		status: 'pending' | 'answering' | 'accepted' | 'cancelled' | 'failed';
		file: TransferFile;
		/** The file name, since the track's own title only comes with the file. */
		title: string;
		/** The sending device's name. */
		peer: string;
		/** Bytes received so far. */
		bytes: number;
		/** Every byte has arrived. */
		done: boolean;
		/** Waiting for the server to confirm a cancel. */
		cancelling: boolean;
		/** The library already has this track (see IncomingTransfer). */
		duplicate?: { title: string; artist: string; linkedFolderId?: string };
		error?: string;
	}

	let batchIn: IncomingBatch | undefined = $derived(
		$incomingBatches.filter((b) => !b.automatic)[0]
	);
	let singleIn = $derived($incomingTransfers.find((t) => !t.batchId && !t.automatic));

	let current: Shown | undefined = $derived.by(() => {
		if (batchIn || !singleIn) return undefined;
		return {
			id: singleIn.offer.id,
			status: singleIn.status,
			file: singleIn.offer.file,
			title: singleIn.offer.file.name,
			peer: singleIn.offer.sender.name,
			bytes: singleIn.received,
			done: isReceived(singleIn),
			cancelling: !!singleIn.cancelling,
			duplicate: singleIn.duplicate,
			error: singleIn.error
		};
	});

	let picking = $derived(!current && !batchIn && !!$tracksToSend);
	let songs = $derived($tracksToSend?.songs ?? []);
	let pickedAlbum = $derived($tracksToSend?.album);
	let pickedPlaylist = $derived($tracksToSend?.playlist);
	let turnedOff = $derived(
		[!$p2pEnabled && 'peer-to-peer transfers', !$socketEnabled && 'live updates']
			.filter(Boolean)
			.join(' and ')
	);

	let open = $derived(!!current || picking || !!batchIn);

	let over = $derived(!!current && isOver(current));
	let answered = $derived(current?.status === 'accepted' || over);

	let batchInBytes = $derived(
		batchIn
			? batchIn.doneBytes +
					($incomingTransfers.find((t) => t.offer.id === batchIn.transferId)?.received ?? 0)
			: 0
	);

	function batchHeadline(status: string, count: number) {
		const one = count === 1;
		switch (status) {
			case 'pending':
			case 'answering':
				return one ? 'Incoming track' : 'Incoming tracks';
			case 'receiving':
				return one ? 'Receiving track' : 'Receiving tracks';
			case 'done':
				return one ? 'Track received' : 'Tracks received';
			case 'cancelled':
				return 'Transfer canceled';
			default:
				return 'Transfer ended';
		}
	}

	function describeArtists(tracks: { artist?: string }[]) {
		const artists = new Set(tracks.map((t) => formatArtists(t.artist) || 'Unknown artist'));
		return artists.size === 1 ? [...artists][0] : `${artists.size} artists`;
	}

	function incomingSummary(batch: IncomingBatch) {
		return [
			batch.imported &&
				`${batch.imported} added to your library${batch.folderName ? ` in “${batch.folderName}”` : ''}`,
			batch.skipped && `${batch.skipped} already there`,
			batch.failed && `${batch.failed} failed`
		]
			.filter(Boolean)
			.join(' · ');
	}

	function duplicateOptions(count: number): { id: BatchDuplicateChoice; name: string }[] {
		const them = count === 1 ? 'it' : 'them';
		return [
			{ id: 'skip', name: `Skip ${them}` },
			{ id: 'keep-both', name: 'Keep both' },
			{ id: 'replace', name: `Replace ${them}` }
		];
	}
	let batchDuplicates = $state<BatchDuplicateChoice>('skip');

	let headline = $derived(
		batchIn
			? batchHeadline(batchIn.status, batchIn.count)
			: picking
				? pickedAlbum
					? 'Send album'
					: pickedPlaylist
						? 'Send playlist'
						: songs.length > 1
							? 'Send tracks'
							: 'Send track'
				: !current
					? ''
					: current.status === 'accepted'
						? current.done
							? 'Track received'
							: 'Receiving track'
						: current.status === 'cancelled'
							? 'Transfer canceled'
							: current.status === 'failed'
								? 'Transfer ended'
								: 'Incoming track'
	);

	let progressText: [string, string] = $derived(
		!current
			? ['', '']
			: current.done
				? ['Received from ', '.']
				: current.bytes === 0
					? ['Waiting for ', ' to start sending…']
					: ['Receiving from ', '…']
	);

	let percent = $derived(
		current && current.file.size > 0 ? (current.bytes / current.file.size) * 100 : 0
	);


	const linkedFolders = IFS.linkedFolders;
	let saveOptions = $derived([
		{ id: INTERNAL_LOCATION, name: 'Internal storage' },
		...[...$linkedFolders]
			.sort((a, b) => a.handle.name.localeCompare(b.handle.name))
			.map((f) => ({ id: f.id, name: f.handle.name }))
	]);
	let pickedLocation = $state<string>(INTERNAL_LOCATION);
	
		let incomingId = $derived(
		batchIn ? (batchIn.status === 'pending' ? batchIn.id : undefined) : current?.id
	);
	$effect(() => {
		if (!incomingId) return;
		pickedLocation = UserSettings.preferences.transferLocation;
		batchDuplicates = 'skip';
		IFS.loadFolders().catch(() => {});
	});

	let saveLocation = $derived(
		saveOptions.some((o) => o.id === pickedLocation) ? pickedLocation : INTERNAL_LOCATION
	);

	/** This account's other online devices, which the picker offers to send to. */
	let targets = $derived($transferDevices.filter((d) => d.id !== $selfId));
	let self = $derived($devices.find((d) => d.id === $selfId));
	let pickedId = $state<string | null>(null);
	const friendName = (friend: Friend) => friend.name?.trim() || friend.username;
	let friendTargets = $derived(
		$friends
			.filter((f) => $onlineFriends.has(f.id))
			.sort((a, b) => friendName(a).localeCompare(friendName(b), undefined, { sensitivity: 'base' }))
	);
	let friendTarget = $derived(
		friendTargets.find((f) => f.id === pickedId) ?? (targets.length ? undefined : friendTargets[0])
	);
	const pfpErrors = new SvelteSet<string>();
	// The first device is picked until the user picks another, or if theirs goes offline.
	let target = $derived(
		friendTarget ? undefined : (targets.find((d) => groupOf(d) === pickedId) ?? targets[0])
	);
	let targetName = $derived(friendTarget ? friendName(friendTarget) : target?.name);

	/** One file per track being picked for, once loaded (null if it couldn't be read). */
	let songFiles = $state<(File | null)[]>();
	
	/** The single track's file: undefined while it loads, null if it couldn't be read. */
	let songFile = $derived(songFiles?.[0]);
	let readableCount = $derived(songFiles?.filter(Boolean).length ?? 0);
	let unreadableCount = $derived(songFiles ? songFiles.length - readableCount : 0);
	let pickedSize = $derived(songFiles?.reduce((sum, f) => sum + (f?.size ?? 0), 0) ?? 0);

	// Each batch's tracks for its card's list, and how far along each one is.
	let pickedRows: BatchTrackRow[] = $derived(
		songs.map((s, i) => ({
			title: s.title,
			artist: artistText(s),
			size: songFiles?.[i]?.size,
			status: songFiles?.[i] === null ? 'unreadable' : undefined
		}))
	);
	// The file arriving now in the batch being received, if any.
	let batchInCurrent = $derived(
		batchIn?.transferId
			? $incomingTransfers.find((t) => t.offer.id === batchIn.transferId)
			: undefined
	);
	// The sender lists every track with its first offer. If that list didn't come (e.g. this tab
	// only heard of the batch partway through), each track is filled in as its file starts
	// arriving.
	let batchInTracks: BatchTrackRow[] | undefined = $derived(
		batchIn &&
			(batchIn.tracks?.map(({ title, artist, file }) => ({ title, artist, size: file.size })) ??
				Array.from(
					{ length: batchIn.count },
					(_, i): BatchTrackRow =>
						batchIn.known[i] ??
						(i === batchIn.position && batchInCurrent
							? { title: batchInCurrent.offer.file.name }
							: { title: `Track ${i + 1}` })
				))
	);
	let batchInRows: BatchTrackRow[] | undefined = $derived(
		batchInTracks?.map((track, i) => {
			const result = batchIn.results[i];
			const status =
				result === 'imported'
					? 'done'
					: result
						? result
						: batchIn.status === 'pending' || batchIn.status === 'answering'
							? undefined
							: i < batchIn.settled || (i === batchIn.position && batchIn.transferId)
								? 'active'
								: 'waiting';
			return { ...track, status };
		})
	);
	let artwork = $state<string>();
	let sending = $state(false);
	let sendError = $state<string>();
	let renaming = $state(false);
	let draftName = $state('');

	// Start each pick fresh, and load the tracks' files (their size is shown, and they're what
	// gets sent) and, for one track, an album or a playlist, its artwork.
	$effect(() => {
		const picked = $tracksToSend?.songs ?? [];
		const pickedAlbumNow = $tracksToSend?.album;
		const pickedPlaylistNow = $tracksToSend?.playlist;
		const wanted = $tracksToSend?.targetId ?? null;
		const wantedDevice = get(devices).find((d) => d.id === wanted);
		pickedId = wantedDevice ? groupOf(wantedDevice) : wanted;
		songFiles = undefined;
		artwork = undefined;
		sendError = undefined;
		renaming = false;
		if (!picked.length) return;

		let stale = false;
		Promise.all(
			picked.map((s) =>
				openTrackFile(s).then(
					(file) => file ?? null,
					() => null
				)
			)
		).then((files) => {
			if (!stale) songFiles = files;
		});
		const collection = pickedAlbumNow ?? pickedPlaylistNow;
		const image = collection ? collection.image : picked[0].image;
		if (picked.length > 1 && !collection) {
			return () => {
				stale = true;
			};
		}
		let ownUrl: string | undefined;
		if (image instanceof Blob) {
			artwork = ownUrl = URL.createObjectURL(image);
		} else if (image) {
			OPFS.getImageUrl(image).then(
				(url) => {
					if (!stale) artwork = url;
				},
				() => {}
			);
		}
		return () => {
			stale = true;
			if (ownUrl) URL.revokeObjectURL(ownUrl);
		};
	});

	async function sendPicked() {
		const picked = $tracksToSend;
		const to: SendTarget | undefined = friendTarget
			? {
					id: friendTarget.id,
					name: friendName(friendTarget),
					deviceType: 'desktop',
					capabilities: { receive: true, control: false },
					protocol: DEVICE_PROTOCOL,
					friend: true
				}
			: target;
		if (!picked || !to || !readableCount || sending) return;
		sending = true;
		sendError = undefined;
		// An album's metadata and cover go with each of its tracks; so do a playlist's, for the
		// other device to make the playlist from them.
		const collection = {
			album: picked.album ? await albumToSend(picked.album) : undefined,
			playlist: picked.playlist ? await playlistToSend(picked.playlist) : undefined
		};
		// The files go with the offer; devices.ts sends them once the other device accepts.
		const reply = await sendSync(to, picked.songs, collection);
		sending = false;
		// From here a "waiting" notice takes over until the other device answers.
		if (reply.ok) {
			if ($tracksToSend === picked) tracksToSend.set(null);
			picked.onSent?.();
		} else {
			sendError = reply.error;
		}
	}

	function signIn() {
		tracksToSend.set(null);
		goto(resolve('/login'));
	}

	function openSettings() {
		tracksToSend.set(null);
		goto(resolve('/settings'), { state: { settingsSection: 'network' } });
	}

	function startRename() {
		if (!self) return;
		draftName = self.name;
		renaming = true;
	}

	function saveRename() {
		if (!renaming) return;
		renaming = false;
		renameSelf(draftName);
	}

	function onRenameKeydown(e: KeyboardEvent) {
		if (e.key === 'Enter') {
			e.preventDefault();
			saveRename();
		} else if (e.key === 'Escape') {
			e.preventDefault();
			renaming = false;
		}
	}

	function focusAndSelect(node: HTMLInputElement) {
		node.focus();
		node.select();
	}

	let dismissable = $derived(
		batchIn ? isBatchOver(batchIn) : current ? over : !renaming
	);

	function close() {
		if (batchIn) {
			closeIncomingBatch(batchIn.id);
			return;
		}
		if (!current) {
			tracksToSend.set(null);
			return;
		}
		if (over) closeIncoming(current.id);
	}

	/**
	 * Close a received playlist's batch and go to the playlist. Takes the ID as an argument: a
	 * {@const} in the markup is read lazily, and close() takes away the batch it comes from.
	 */
	function openReceivedPlaylist(playlistId: string) {
		close();
		void openPlaylist(playlistId);
	}

	// Esc does nothing until the transfer has ended. closeOnEsc alone isn't enough: the popup
	// opens without a click from the user, and then the browser closes it on Esc anyway.
	// Stopping the key itself means the dialog never starts to close. The rename field still
	// sees the key, and cancels the rename.
	function blockEsc(e: KeyboardEvent) {
		if (e.key === 'Escape' && open && !dismissable) e.preventDefault();
	}

	// Closing an ended transfer can leave the next one hidden, and the browser may still close
	// the popup some other way. Show it again while anything is waiting.
	function reopen(e: Event) {
		if (!current && !picking && !batchIn) return;
		const dialog = e.currentTarget as HTMLDialogElement;
		if (!open)
			open = true; // the Dialog's own effect calls showModal
		else if (!dialog.open) dialog.showModal();
	}
</script>

<svelte:document onkeydowncapture={blockEsc} />

<Dialog
	bind:open
	{headline}
	closeOnEsc={dismissable}
	closeOnClick={dismissable}
	onEsc={close}
	onClick={close}
	onclose={reopen}
	style="width: min(31rem, calc(100vw - 2rem));"
>
	{#if batchIn}
		{@const batch = batchIn}
		{@const answering = batch.status === 'pending' || batch.status === 'answering'}
		{@const summary = incomingSummary(batch)}
		{@const one = batch.count === 1}
		{@const artist =
			batch.album !== undefined && batch.albumArtist !== undefined
				? formatArtists(batch.albumArtist) || 'Unknown artist'
				: batch.tracks && describeArtists(batch.tracks)}
		<div class="flex flex-col gap-4">
			{#if answering}
				<p>
					<DeviceMessage
						device={batch.sender.name}
						after={batch.album
							? ` wants to send you the album “${batch.album}” (${countTracks(batch.count)}).`
							: batch.playlist
								? ` wants to send you the playlist “${batch.playlist}” (${countTracks(batch.count)}).`
								: ` wants to send you ${countTracks(batch.count)}.`}
					/>
				</p>
			{/if}

			{#snippet batchInDetails()}
				{[
					artist,
					(batch.album || batch.playlist) && countTracks(batch.count),
					formatSize(batch.size)
				]
					.filter(Boolean)
					.join(' · ')}{#if !answering}<DeviceMessage
						before=" from "
						device={batch.sender.name}
					/>{/if}
			{/snippet}
			<BatchTracks
				title={batch.album ?? batch.playlist ?? countTracks(batch.count)}
				details={batchInDetails}
				tracks={batchInRows}
				icon={batch.album !== undefined
					? 'album'
					: batch.playlist !== undefined
						? 'playlist'
						: 'tracks'}
			/>

			{#if answering}
				{#if saveOptions.length > 1}
					<div class="text-on-surface-variant flex items-center justify-between gap-3 text-xs">
						<label for="transfer-save-to" class="font-semibold">Save to</label>
						<SelectMenu
							id="transfer-save-to"
							size="sm"
							options={saveOptions}
							bind:value={() => saveLocation, (v) => (pickedLocation = v)}
							disabled={batch.status === 'answering'}
							class="max-w-52"
						/>
					</div>
				{/if}
				<div class="text-on-surface-variant flex items-center justify-between gap-3 text-xs">
					<label for="transfer-duplicates" class="font-semibold"
						>{one ? 'If you already have it' : 'Tracks you already have'}</label
					>
					<SelectMenu
						id="transfer-duplicates"
						size="sm"
						options={duplicateOptions(batch.count)}
						bind:value={() => batchDuplicates, (v) => (batchDuplicates = v as BatchDuplicateChoice)}
						disabled={batch.status === 'answering'}
						class="max-w-52"
					/>
				</div>
			{:else if batch.status === 'receiving'}
				{@const arriving = batch.settled < batch.count}
				{@const file = batchInCurrent}
				<div class="flex flex-col gap-2" role="group" aria-label="Overall progress">
					<div class="text-on-surface-variant flex justify-between gap-3 text-xs">
						<span class="min-w-0 truncate"
							>{#if arriving}<DeviceMessage
									before={one ? 'Receiving from ' : `Receiving ${batch.settled + 1} of ${batch.count} from `}
									device={batch.sender.name}
									after="…"
								/>{:else}Adding to your library…{/if}</span
						>
						<span class="flex-shrink-0">{formatSize(batchInBytes)} of {formatSize(batch.size)}</span
						>
					</div>
					<LinearProgress percent={batch.size > 0 ? (batchInBytes / batch.size) * 100 : 0} />
				</div>
				<div class="flex flex-col gap-2" role="group" aria-label="Current track">
					<div class="text-on-surface-variant flex justify-between gap-3 text-xs">
						{#if file}
							{@const title = batchInTracks?.[batch.position]?.title ?? file.offer.file.name}
							<span class="text-on-surface min-w-0 truncate font-semibold" {title}>{title}</span>
							<span class="flex-shrink-0"
								>{formatSize(file.received)} of {formatSize(file.offer.file.size)}</span
							>
						{:else}
							<span
								>{arriving
									? one
										? 'Waiting for the track…'
										: 'Waiting for the next track…'
									: one
										? 'Track received.'
										: 'All tracks received.'}</span
							>
						{/if}
					</div>
					<LinearProgress
						height={3}
						percent={file
							? file.offer.file.size > 0
								? (file.received / file.offer.file.size) * 100
								: 0
							: arriving
								? 0
								: 100}
					/>
				</div>
			{/if}

			{#if !answering && summary}
				<p class="text-on-surface-variant text-sm">{summary}.</p>
			{/if}
			{#if batch.playlistId}
				<p class="text-on-surface-variant text-sm">
					{one ? "It's" : "They're"} in the playlist <span class="text-on-surface font-semibold"
						>{batch.playlist}</span
					>.
				</p>
			{/if}
			{#if batch.status === 'receiving' && !one}
				<p class="text-on-surface-variant text-xs">
					{batch.playlist
						? 'Canceling stops the rest. Tracks already added stay in your library, and go in the playlist.'
						: 'Canceling stops the rest. Tracks already added stay in your library.'}
				</p>
			{:else if batch.status === 'cancelled'}
				<p class="text-on-surface-variant">{batch.error}</p>
			{:else if batch.status === 'failed'}
				<p class="text-error">{batch.error}</p>
			{/if}
		</div>
	{:else if current}
		{@const shown = current}
		<div class="flex flex-col gap-4">
			{#if shown.status === 'pending' || shown.status === 'answering'}
				<p><DeviceMessage device={shown.peer} after=" wants to send you a track." /></p>
			{/if}

			{#snippet transferDetails()}
				{formatSize(shown.file.size)}{#if answered}<DeviceMessage
						before=" from "
						device={shown.peer}
					/>{/if}
			{/snippet}
			{@render trackCard(shown.title, undefined, transferDetails)}

			{#if !answered && saveOptions.length > 1}
				<div class="text-on-surface-variant flex items-center justify-between gap-3 text-xs">
					<label for="transfer-save-to" class="font-semibold">Save to</label>
					<SelectMenu
						id="transfer-save-to"
						size="sm"
						options={saveOptions}
						bind:value={() => saveLocation, (v) => (pickedLocation = v)}
						disabled={shown.status === 'answering'}
						class="max-w-52"
					/>
				</div>
			{/if}

			{#if shown.status === 'accepted'}
				<div class="flex flex-col gap-2">
					<LinearProgress {percent} />
					<div class="text-on-surface-variant flex justify-between gap-3 text-xs">
						<span
							><DeviceMessage
								before={progressText[0]}
								device={shown.peer}
								after={progressText[1]}
							/></span
						>
						<span class="flex-shrink-0"
							>{formatSize(shown.bytes)} of {formatSize(shown.file.size)}</span
						>
					</div>
				</div>
				{#if shown.done && shown.duplicate}
					<p class="text-on-surface-variant text-sm">
						You already have <span class="text-on-surface font-semibold"
							>{shown.duplicate.title}</span
						>{shown.duplicate.artist ? ` by ${formatArtists(shown.duplicate.artist)}` : ''}. Keep both, or replace
						the one you have? Replacing keeps its place in your playlists{shown.duplicate.linkedFolderId
							? ', and deletes the old file from its linked folder'
							: ''}.
					</p>
				{/if}
			{:else if shown.status === 'cancelled'}
				<p class="text-on-surface-variant">{shown.error}</p>
			{:else if shown.status === 'failed'}
				<p class="text-error">{shown.error}</p>
			{/if}
		</div>
	{:else if picking && songs.length}
		{@const song = songs[0]}
		{@const multi = songs.length > 1}
		<div class="flex flex-col gap-4">
			{#if pickedAlbum}
				{@const albumArtist = artistText(pickedAlbum) || 'Unknown artist'}
				{#snippet albumDetails()}
					{albumArtist} · {songs.length}
					{songs.length === 1 ? 'track' : 'tracks'}{songFiles ? ` · ${formatSize(pickedSize)}` : ''}
				{/snippet}
				<BatchTracks
					title={pickedAlbum.name || 'Untitled album'}
					details={albumDetails}
					tracks={pickedRows}
					{artwork}
					icon="album"
				/>
			{:else if pickedPlaylist}
				{#snippet playlistDetails()}
					{describeArtists(songs)} · {songs.length}
					{songs.length === 1 ? 'track' : 'tracks'}{songFiles ? ` · ${formatSize(pickedSize)}` : ''}
				{/snippet}
				<BatchTracks
					title={pickedPlaylist.name || 'Untitled playlist'}
					details={playlistDetails}
					tracks={pickedRows}
					{artwork}
					icon="playlist"
				/>
			{:else if multi}
				{#snippet tracksDetails()}
					{describeArtists(songs)}{songFiles
						? ` · ${formatSize(pickedSize)}`
						: ''}
				{/snippet}
				<BatchTracks title="{songs.length} tracks" details={tracksDetails} tracks={pickedRows} />
			{:else}
				{#snippet songDetails()}
					{artistText(song) || 'Unknown artist'}{songFile ? ` · ${formatSize(songFile.size)}` : ''}
				{/snippet}
				{@render trackCard(song.title || 'Untitled', artwork, songDetails)}
			{/if}

			{#if !$isLoggedIn}
				<p class="text-on-surface-variant text-sm">Sign in to send tracks to your other devices.</p>
			{:else if turnedOff}
				<p class="text-on-surface-variant text-sm">
					Turn on {turnedOff} in Settings to send tracks to your other devices.
				</p>
			{:else}
				<div class="flex flex-col gap-2" role="group" aria-label="Your devices">
					<div
						class="text-on-surface-variant flex min-h-7 items-center justify-between gap-2 text-xs"
					>
						<span class="font-semibold">Your devices</span>
						{#if self && renaming}
							<input
								use:focusAndSelect
								bind:value={draftName}
								onkeydown={onRenameKeydown}
								onblur={saveRename}
								maxlength={MAX_NAME}
								aria-label="This device's name"
								class="text-on-surface border-outline focus:border-primary bg-surface-container-highest w-44 min-w-0 rounded-lg border px-2 py-1 text-xs outline-none"
							/>
						{:else if self}
							<button
								type="button"
								onclick={startRename}
								title="Rename this device"
								class="hover:text-on-surface inline-flex min-w-0 cursor-pointer items-center gap-1 rounded-full px-1 py-0.5 transition-colors"
							>
								<span class="min-w-0 text-left [overflow-wrap:anywhere]"
									><DeviceMessage before="Sending from " device={self.name} /></span
								>
								<svg class="shrink-0" width="12" height="12" viewBox="0 0 24 24" aria-hidden="true">
									<path
										fill="currentColor"
										d="M5 19h1.425L16.2 9.225L14.775 7.8L5 17.575zm-2 2v-4.25L16.2 3.575q.3-.275.663-.425t.762-.15t.775.15t.65.45L20.425 5q.3.275.438.65T21 6.4q0 .4-.137.763t-.438.662L7.25 21z"
									/>
								</svg>
							</button>
						{/if}
					</div>

					{#if targets.length}
						<div class="flex flex-wrap gap-1.5">
							{#each targets as device (groupOf(device))}
								{@const active = target?.id === device.id}
								<button
									type="button"
									aria-pressed={active}
									onclick={() => (pickedId = groupOf(device))}
									class={[
										'inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-2xl border px-3 py-1.5 text-xs font-semibold transition-colors',
										active
											? 'bg-secondary-container text-on-secondary-container border-primary/40'
											: 'bg-surface-container text-on-surface-variant hover:text-on-surface border-transparent'
									]}
								>
									{#if device.app}
										<span
											class="grid size-4 shrink-0 place-items-center rounded-sm [--app-glyph:0.875rem]"
											aria-hidden="true"
										>
											<AppIcon app={device.app} />
										</span>
									{:else}
										<svg
											class="shrink-0"
											width="13"
											height="13"
											viewBox="0 0 24 24"
											aria-hidden="true"
										>
											<!-- Material-style icons: a phone (camera and side button) or a laptop. -->
											<path
												fill="currentColor"
												d={device.deviceType === 'mobile'
													? 'M6 23q-.425 0-.712-.288T5 22V2q0-.425.288-.712T6 1h12q.425 0 .713.288T19 2v20q0 .425-.288.713T18 23zm1-2h10V3H7zm5-15q.425 0 .713-.288T13 5t-.288-.712T12 4t-.712.288T11 5t.288.713T12 6m7 5V6h1v5z'
													: 'M2 21q-.425 0-.712-.288T1 20t.288-.712T2 19h20q.425 0 .713.288T23 20t-.288.713T22 21zm3-3q-.825 0-1.412-.587T3 16V5q0-.825.588-1.412T5 3h14q.825 0 1.413.588T21 5v11q0 .825-.587 1.413T19 18zm0-2h14V5H5z'}
											/>
										</svg>
									{/if}
									<span class="min-w-0 text-left [overflow-wrap:anywhere]">{device.name}</span>
								</button>
							{/each}
						</div>
					{:else}
						<p class="text-on-surface-variant text-xs">
							No other devices are online. Open Maple on another device signed in to this account.
						</p>
					{/if}
				</div>

				{#if $friends.length}
					<div class="flex flex-col gap-2" role="group" aria-label="Friends">
						<div class="text-on-surface-variant flex min-h-7 items-center text-xs">
							<span class="font-semibold">Friends</span>
						</div>

						{#if friendTargets.length}
							<div class="flex flex-wrap gap-1.5">
								{#each friendTargets as friend (friend.id)}
									{@const active = friendTarget?.id === friend.id}
									<button
										type="button"
										aria-pressed={active}
										onclick={() => (pickedId = friend.id)}
										class={[
											'inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-2xl border px-3 py-1.5 text-xs font-semibold transition-colors',
											active
												? 'bg-secondary-container text-on-secondary-container border-primary/40'
												: 'bg-surface-container text-on-surface-variant hover:text-on-surface border-transparent'
										]}
									>
										{#if !pfpErrors.has(friend.id)}
											<img
												src={`${SERVER}/public/get/pfp/${encodeURIComponent(friend.id)}`}
												alt=""
												class="-my-0.5 -ml-1 h-4 w-4 shrink-0 rounded-full object-cover"
												onerror={() => pfpErrors.add(friend.id)}
											/>
										{:else}
											<span
												class="bg-primary-container text-on-primary-container -my-0.5 -ml-1 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-bold select-none"
												aria-hidden="true"
											>
												{friendName(friend)[0].toUpperCase()}
											</span>
										{/if}
										<span class="min-w-0 text-left [overflow-wrap:anywhere]">{friendName(friend)}</span>
									</button>
								{/each}
							</div>
						{:else}
							<p class="text-on-surface-variant text-xs">
								None of your friends are online. They need Maple open to receive tracks.
							</p>
						{/if}
					</div>
				{/if}
			{/if}

			{#if multi && unreadableCount}
				<p class="text-error text-xs">
					{unreadableCount === songs.length
						? "Couldn't read these tracks from this device."
						: `${unreadableCount} of these tracks can't be read from this device and won't be sent.`}
				</p>
			{:else if !multi && songFile === null}
				<p class="text-error text-xs">Couldn't read "{song.title}" from this device.</p>
			{:else if sendError}
				<p class="text-error text-xs">{sendError}</p>
			{/if}
		</div>
	{/if}

	{#snippet buttons()}
		{#if batchIn}
			{@const id = batchIn.id}
			{#if batchIn.status === 'pending' || batchIn.status === 'answering'}
				{@const busy = batchIn.status === 'answering'}
				<Button variant="text" disabled={busy} onclick={() => declineBatch(id)}>Decline</Button>
				<Button
					variant="filled"
					disabled={busy}
					onclick={() => acceptBatch(id, { location: saveLocation, onDuplicate: batchDuplicates })}
					>{batchIn.count === 1 ? 'Accept' : 'Accept all'}</Button
				>
			{:else if batchIn.status === 'receiving'}
				<Button variant="text" disabled={batchIn.cancelling} onclick={() => cancelIncomingBatch(id)}
					>{batchIn.cancelling ? 'Canceling…' : 'Cancel'}</Button
				>
			{:else}
				{@const playlistId = batchIn.playlistId}
				{#if playlistId}
					<Button
						variant="tonal"
						onclick={() => openReceivedPlaylist(playlistId)}>Open playlist</Button
					>
				{/if}
				<Button variant={batchIn.status === 'done' ? 'filled' : 'text'} onclick={close}
					>{batchIn.status === 'done' ? 'Done' : 'Close'}</Button
				>
			{/if}
		{:else if current && !answered}
			{@const id = current.id}
			{@const busy = current.status === 'answering'}
			<Button variant="text" disabled={busy} onclick={() => answerOffer(id, false)}>Decline</Button>
			<Button variant="filled" disabled={busy} onclick={() => acceptIncoming(id, saveLocation)}
				>Accept</Button
			>
		{:else if current?.status === 'accepted'}
			{@const id = current.id}

			{#if current.done && current.duplicate}
				{@const busy = current.cancelling}
				<Button variant="text" disabled={busy} onclick={() => cancelIncoming(id)}
					>{busy ? 'Discarding…' : 'Discard'}</Button
				>
				<Button
					variant="tonal"
					disabled={busy}
					onclick={() => confirmIncoming(id, { onDuplicate: 'keep-both' })}>Keep both</Button
				>
				<Button
					variant="filled"
					disabled={busy}
					onclick={() => confirmIncoming(id, { onDuplicate: 'replace' })}>Replace</Button
				>
			{:else}
				<Button variant="text" disabled={current.cancelling} onclick={() => cancelIncoming(id)}
					>{current.cancelling ? 'Canceling…' : 'Cancel'}</Button
				>

				{#if current.done}
					<Button variant="filled" disabled={current.cancelling} onclick={() => confirmIncoming(id)}
						>Save</Button
					>
				{/if}
			{/if}
		{:else if current}
			<Button variant="text" onclick={close}>Close</Button>
		{:else if picking}
			<Button variant="text" onclick={close}>Cancel</Button>
			{#if !$isLoggedIn}
				<Button variant="filled" onclick={signIn}>Sign in</Button>
			{:else if turnedOff}
				<Button variant="filled" onclick={openSettings}>Open settings</Button>
			{:else}
				<Button
					variant="filled"
					onclick={sendPicked}
					disabled={!targetName || !readableCount || sending}
				>
					{sending ? 'Sending…' : targetName ? `Send to ${targetName}` : 'Send'}
				</Button>
			{/if}
		{/if}
	{/snippet}
</Dialog>

{#snippet trackCard(title: string, artwork: string | undefined, details: Snippet)}
	<div class="bg-surface-container-highest flex items-center gap-3 rounded-2xl p-3">
		{#if artwork}
			<img src={artwork} alt="" class="h-11 w-11 shrink-0 rounded-xl object-cover" />
		{:else}
			<div
				class="bg-primary-container text-on-primary-container flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
				aria-hidden="true"
			>
				<svg width="20" height="20" viewBox="0 0 24 24">
					<path
						fill="currentColor"
						d="M12 5v8.55c-.94-.54-2.1-.75-3.33-.32c-1.34.48-2.37 1.67-2.61 3.07a4.007 4.007 0 0 0 4.59 4.65c1.96-.31 3.35-2.11 3.35-4.1V7h2c1.1 0 2-.9 2-2s-.9-2-2-2h-2c-1.1 0-2 .9-2 2"
					/>
				</svg>
			</div>
		{/if}
		<div class="min-w-0 flex-1">
			<p class="text-on-surface text-sm font-semibold [overflow-wrap:anywhere]">{title}</p>
			<p class="text-on-surface-variant text-xs [overflow-wrap:anywhere]">{@render details()}</p>
		</div>
	</div>
{/snippet}
