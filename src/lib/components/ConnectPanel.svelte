<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { untrack } from 'svelte';
	import { fade, fly, slide } from 'svelte/transition';
	import { cubicOut } from 'svelte/easing';
	import type { ConnectCollection, ConnectQueryResult, ConnectTrack } from '#shared/types/connect.ts';
	import { formatArtists } from '#lib/artists.ts';
	import { activeSong, audioPlayer, connectEnabled, isLoggedIn, socketEnabled } from '#lib/store.ts';
	import { accountDevices, selfId } from '#lib/devices.ts';
	import {
		connectDevices,
		connectTarget,
		deviceUsage,
		loadLibrary,
		loadMoreAlbums,
		queryDevice,
		remote,
		remoteLibraries,
		sendCommand,
		type ConnectDevice
	} from '#lib/connect.ts';
	import { PLAYER_ICONS as ICONS, deviceIcon, formatTime, press } from '#lib/playerUi.ts';
	import { canControl } from '#lib/nowPlaying.ts';
	import AppIcon from './AppIcon.svelte';
	import RemoteArtwork from './RemoteArtwork.svelte';
	import { switchDevice } from '#lib/switching.ts';

	let { onClose, mobile = false }: { onClose: () => void; mobile?: boolean } = $props();

	type Tab = 'queue' | 'playlists' | 'albums';
	type Page = Extract<ConnectQueryResult, { type: 'collection' }>;

	const TRACK_PAGE = 100;
	const TOP_APPS = 3;

	const uid = $props.id();

	let tab = $state<Tab>('queue');
	let opened = $state<{
		deviceId: string;
		item: ConnectCollection;
		tracks: ConnectTrack[];
		total: number;
		loading: boolean;
		error?: string;
	} | null>(null);
	let scroller = $state<HTMLDivElement>();
	let expanded = $state(false);
	let usage = $state.raw(rankedUsage());

	const self = $derived($accountDevices.find((device) => device.id === $selfId));
	const target = $derived($remote?.device ?? null);
	const ownDevices = $derived($connectDevices.filter(({ device }) => !device.app));
	const appDevices = $derived(
		$connectDevices
			.filter(({ device }) => device.app)
			.sort(
				(a, b) =>
					(usage[b.device.id] ?? 0) - (usage[a.device.id] ?? 0) ||
					a.device.name.localeCompare(b.device.name, undefined, { numeric: true })
			)
	);
	const hiddenApps = $derived(appDevices.length > TOP_APPS + 1 ? appDevices.slice(TOP_APPS) : []);
	const shownApps = $derived(
		expanded || !hiddenApps.length ? appDevices : appDevices.slice(0, TOP_APPS)
	);
	const hiddenPlaying = $derived(hiddenApps.filter(({ state }) => state?.playing));
	const remoteState = $derived($remote?.timed?.state ?? null);
	const queue = $derived(remoteState?.queue ?? []);
	const signedOut = $derived(!$isLoggedIn);
	const offline = $derived($isLoggedIn && !$socketEnabled);
	const library = $derived($connectTarget ? $remoteLibraries[$connectTarget] : undefined);
	const browsable = $derived(target?.capabilities.library !== false);
	const stations = $derived(!!target?.app && remoteState?.source.type === 'radio');
	const hasAlbums = $derived(!target?.app || !!library?.data?.albumsTotal);
	const tabs = $derived<[Tab, string][]>([
		['queue', 'Up next'],
		...(browsable ? ([['playlists', stations ? 'Stations' : 'Playlists']] as [Tab, string][]) : []),
		...(browsable && hasAlbums ? ([['albums', 'Albums']] as [Tab, string][]) : [])
	]);

	$effect(() => {
		const id = $connectTarget;
		if (opened && opened.deviceId !== id) opened = null;
		if (!id || !tabs.some(([name]) => name === tab)) tab = 'queue';
	});

	$effect(() => {
		const id = $connectTarget;
		if (id && target && browsable) void loadLibrary(id);
	});

	$effect(() => {
		const id = $connectTarget;
		if (!id) return;
		untrack(() => {
			const buried = hiddenApps.some(({ device }) => device.id === id);
			if (!expanded && !buried) return;
			if (buried) usage = rankedUsage();
			expanded = false;
			scroller?.scrollTo({ top: 0, behavior: 'smooth' });
		});
	});

	function rankedUsage() {
		const used = deviceUsage();
		return $connectTarget ? { ...used, [$connectTarget]: Infinity } : used;
	}

	function sentinel(node: HTMLElement, load: () => void) {
		let current = load;
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries.some((entry) => entry.isIntersecting)) current();
			},
			{ root: scroller, rootMargin: '600px' }
		);
		observer.observe(node);
		return {
			update(next: () => void) {
				current = next;
			},
			destroy() {
				observer.disconnect();
			}
		};
	}

	async function loadTracks() {
		const view = opened;
		if (!view || view.loading || (view.total && view.tracks.length >= view.total)) return;
		opened = { ...view, loading: true };
		try {
			const page = (await queryDevice(view.deviceId, {
				type: 'collection',
				kind: view.item.kind,
				id: view.item.id,
				offset: view.tracks.length,
				limit: TRACK_PAGE
			})) as Page;
			if (opened?.item !== view.item) return;
			opened = { ...opened, tracks: [...opened.tracks, ...page.tracks], total: page.total, loading: false };
		} catch (error) {
			if (opened?.item !== view.item) return;
			opened = { ...opened, loading: false, error: (error as Error).message };
		}
	}

	function open(item: ConnectCollection) {
		const id = $connectTarget;
		if (!id) return;
		opened = { deviceId: id, item, tracks: [], total: 0, loading: false };
		scroller?.scrollTo({ top: 0 });
		void loadTracks();
	}

	function play(item: ConnectCollection, track?: ConnectTrack) {
		void sendCommand({ type: 'playCollection', kind: item.kind, id: item.id, trackId: track?.id });
	}

	function nowLine(track: ConnectTrack | null | undefined) {
		return track ? [track.title, formatArtists(track.artist)].filter(Boolean).join(' · ') : '';
	}

	function goToSettings() {
		onClose();
		void goto(resolve('/settings'), { state: { settingsSection: 'network' } });
	}
</script>

{#snippet icon(d: string)}
	<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" {d} /></svg>
{/snippet}

{#snippet eq(paused: boolean)}
	<span class={['eq', paused && 'paused']} aria-hidden="true"><span></span><span></span><span></span></span>
{/snippet}

{#snippet trackRow(track: ConnectTrack, onplay: (() => void) | undefined, index?: number)}
	<li>
		<button type="button" class="row focus-none" disabled={!onplay} onclick={onplay} aria-label="{onplay ? 'Play ' : ''}{track.title} by {formatArtists(track.artist)}">
			{#if index !== undefined}
				<span class="index">{index}</span>
			{:else if $connectTarget}
				<span class="thumb">
					<RemoteArtwork deviceId={$connectTarget} kind="track" id={track.id} label={track.album || track.title} class="thumb-img" />
				</span>
			{/if}
			<span class="text">
				<span class="name" title={track.title}>{track.title}</span>
				<span class="sub" title={formatArtists(track.artist)}>{formatArtists(track.artist)}</span>
			</span>
			<span class="dur">{formatTime(track.duration)}</span>
		</button>
	</li>
{/snippet}

{#snippet deviceRow({ device, state: deviceState }: ConnectDevice)}
	{@const selected = target?.id === device.id}
	<button
		type="button"
		use:press
		class={['device focus-none', selected && 'selected']}
		aria-pressed={selected}
		onclick={() => switchDevice(selected ? null : device.id)}
	>
		<span class={['device-icon', device.app?.icon && 'image']}>
			{#if device.app}
				<AppIcon app={device.app} />
			{:else}
				{@render icon(deviceIcon(device.deviceType))}
			{/if}
		</span>
		<span class="text">
			<span class="device-name">{device.name}</span>
			<span class="status">
				{#if deviceState?.track}
					{@render eq(!deviceState.playing)}
					<span class="status-text">{nowLine(deviceState.track)}</span>
				{:else}
					<span class="status-text">Idle</span>
				{/if}
			</span>
		</span>
		{#if selected}
			<span class="trail-check" in:fade={{ duration: 150 }}>{@render icon(ICONS.check)}</span>
		{/if}
	</button>
{/snippet}

<section class={['panel', mobile && 'mobile']} aria-label="Connect">
	<header class="head" data-sheet-drag={mobile || undefined}>
		{#if mobile}
			<span class="sheet-handle" aria-hidden="true"></span>
		{/if}
		<div class="head-text">
			<h2 class="heading">Connect</h2>
			<p class="source">
				{#if target}
					Controlling <strong>{target.name}</strong>
				{:else}
					Play and control music on your devices
				{/if}
			</p>
		</div>
		<button
			type="button"
			use:press
			class="close focus-none"
			aria-label="Close Connect"
			title="Close"
			onclick={onClose}
		>
			{@render icon(mobile ? ICONS.chevronDown : ICONS.close)}
		</button>
	</header>

	<div class="scroll" bind:this={scroller}>
		{#if signedOut || offline}
			<div class="empty">
				<span class="empty-badge" aria-hidden="true">{@render icon(ICONS.devices)}</span>
				<p class="empty-title">{signedOut ? 'Sign in to use Connect' : 'Live updates are off'}</p>
				<p class="empty-body">
					{signedOut
						? 'Connect lets your phone control Maple on your computer, and the other way round.'
						: 'Connect needs live updates to reach your other devices.'}
				</p>
				<button type="button" use:press class="tonal focus-none" onclick={() => (signedOut ? goto(resolve('/login')) : goToSettings())}>
					{signedOut ? 'Sign in' : 'Open settings'}
				</button>
			</div>
		{:else}
			<div class="group">
				{#if appDevices.length}
					<h3 class="group-label" id="{uid}-own">Your devices</h3>
				{/if}
				<ul class="devices" aria-label={appDevices.length ? undefined : 'Devices'} aria-labelledby={appDevices.length ? `${uid}-own` : undefined}>
					<li>
						<button
							type="button"
							use:press
							class={['device focus-none', !target && 'selected']}
							aria-pressed={!target}
							onclick={() => switchDevice(null)}
						>
							<span class="device-icon">{@render icon(deviceIcon(self?.deviceType))}</span>
							<span class="text">
								<span class="device-name">{self?.name ?? 'This browser'}</span>
								<span class="status">
									{#if $activeSong?.id}
										{@render eq(!$audioPlayer.playing)}
										<span class="status-text">{nowLine($activeSong)}</span>
									{:else}
										<span class="status-text">Idle</span>
									{/if}
								</span>
							</span>
							{#if !target}
								<span class="trail-check" in:fade={{ duration: 150 }}>{@render icon(ICONS.check)}</span>
							{/if}
						</button>
					</li>
					{#each ownDevices as entry (entry.device.id)}
						<li in:fly={{ y: 8, duration: 220, easing: cubicOut }}>{@render deviceRow(entry)}</li>
					{/each}
				</ul>
			</div>

			{#if appDevices.length}
				<div class="group">
					<h3 class="group-label" id="{uid}-apps">Apps</h3>
					<ul class="devices" id="{uid}-app-list" aria-labelledby="{uid}-apps">
						{#each shownApps as entry (entry.device.id)}
							<li transition:slide={{ duration: 260, easing: cubicOut }}>{@render deviceRow(entry)}</li>
						{/each}
					</ul>
					{#if hiddenApps.length}
						<button
							type="button"
							use:press
							class="device more focus-none"
							aria-expanded={expanded}
							aria-controls="{uid}-app-list"
							onclick={() => (expanded = !expanded)}
						>
							<span class={['device-icon more-icon', expanded && 'open']}>{@render icon(ICONS.chevronDown)}</span>
							<span class="text">
								<span class="device-name">{expanded ? 'Show less' : `${hiddenApps.length} more`}</span>
								{#if !expanded}
									<span class="status">
										{#if hiddenPlaying.length}
											{@render eq(false)}
											<span class="status-text">
												{hiddenPlaying.length === 1 ? `Playing on ${hiddenPlaying[0].device.name}` : `${hiddenPlaying.length} playing`}
											</span>
										{:else}
											<span class="status-text">{hiddenApps.map(({ device }) => device.name).join(', ')}</span>
										{/if}
									</span>
								{/if}
							</span>
						</button>
					{/if}
				</div>
			{/if}

			{#if !$connectDevices.length}
				<div class="hint">
					<p class="hint-title">No other devices yet</p>
					<p class="hint-body">
						Open Maple on another phone or computer signed in to this account, and turn on
						<strong>Remote control</strong> in its settings.
					</p>
				</div>
			{/if}


			{#if target}
				<div class={['remote', tabs.length === 1 && 'no-tabs']} in:fade={{ duration: 200 }}>
					{#if tabs.length > 1}
					<div class="tabs" role="tablist" aria-label="On {target.name}">
						{#each tabs as [id, label] (id)}
							<button
								type="button"
								role="tab"
								use:press
								aria-selected={tab === id}
								class={['tab focus-none', tab === id && 'on']}
								onclick={() => {
									tab = id;
									opened = null;
								}}
							>
								{label}
							</button>
						{/each}
					</div>
					{/if}

					{#if tab === 'queue'}
						{@const songCount = library?.data?.trackCount ?? target.trackCount}
						{#if browsable && $canControl('playCollection')}
						<button
							type="button"
							use:press
							class="shuffle-all focus-none"
							onclick={() => void sendCommand({ type: 'playCollection', kind: 'library' })}
						>
							<span class="shuffle-icon">{@render icon(ICONS.shuffle)}</span>
							<span class="text">
								<span class="name">Shuffle library</span>
								<span class="sub">
									{songCount !== undefined ? `${songCount} ${songCount === 1 ? 'song' : 'songs'} on` : 'Everything on'}
									{target.name}
								</span>
							</span>
						</button>
						{/if}
						{#if remoteState?.track}
							<div class="now">
								<div class="now-art">
									<RemoteArtwork
										deviceId={target.id}
										kind="track"
										id={remoteState.track.id}
										inline={remoteState.track.artwork}
										label={remoteState.track.album || remoteState.track.title}
										class="now-img"
									/>
								</div>
								<div class="now-text">
									<p class="now-title with-eq" title={remoteState.track.title}>
										{@render eq(!remoteState.playing)}
										<span class="title-text">{remoteState.track.title}</span>
									</p>
									<p class="now-artist" title={formatArtists(remoteState.track.artist)}>{formatArtists(remoteState.track.artist)}</p>
								</div>
							</div>
						{/if}
						{#if queue.length}
							<ul class="list" aria-label="Up next">
								{#each queue as track, i (`${track.id}:${i}`)}
									{@render trackRow(track, $canControl('playIndex') ? () => void sendCommand({ type: 'playIndex', index: i }) : undefined)}
								{/each}
							</ul>
						{:else}
							<p class="nothing">
								{#if remoteState?.track}
									Nothing else queued.
								{:else if browsable && $canControl('playCollection')}
									Nothing is playing on {target.name}. Pick a playlist or album to start.
								{:else}
									Nothing is playing on {target.name}.
								{/if}
							</p>
						{/if}
					{:else if opened}
						<div class="opened" in:fly={{ x: 16, duration: 220, easing: cubicOut }}>
							<div class="opened-head">
								<button type="button" use:press class="icon-btn focus-none" aria-label="Back" onclick={() => (opened = null)}>
									{@render icon(ICONS.back)}
								</button>
								<div class="opened-art">
									<RemoteArtwork deviceId={opened.deviceId} kind={opened.item.kind === 'album' ? 'album' : 'playlist'} id={opened.item.id} label={opened.item.name} class="opened-img" />
								</div>
								<div class="text">
									<span class="name">{opened.item.name}</span>
									<span class="sub">{opened.item.count} {opened.item.count === 1 ? 'song' : 'songs'}</span>
								</div>
								{#if $canControl('playCollection')}
									<button type="button" use:press class="play-fab focus-none" aria-label="Play {opened.item.name}" onclick={() => opened && play(opened.item)}>
										{@render icon(ICONS.play)}
									</button>
								{/if}
							</div>
							{#if opened.tracks.length}
								<ul class="list">
									{#each opened.tracks as track, i (`${track.id}:${i}`)}
										{@render trackRow(track, $canControl('playCollection') ? () => opened && play(opened.item, track) : undefined, opened.item.kind === 'album' ? i + 1 : undefined)}
									{/each}
								</ul>
							{/if}
							{#if opened.error}
								<p class="nothing">{opened.error}</p>
							{:else if opened.loading || !opened.total || opened.tracks.length < opened.total}
								<div class="skeleton" aria-hidden="true" use:sentinel={loadTracks}><span></span><span></span><span></span></div>
							{/if}
						</div>
					{:else if library?.error}
						<div class="error">
							<p>{library.error}</p>
							<button type="button" use:press class="tonal focus-none" onclick={() => $connectTarget && loadLibrary($connectTarget, true)}>Try again</button>
						</div>
					{:else if !library?.data}
						<div class="grid skeleton-grid" aria-hidden="true">
							{#each Array(6) as _, i (i)}<span></span>{/each}
						</div>
					{:else}
						{@const items = tab === 'playlists' ? library.data.playlists : library.data.albums}
						{@const deviceId = $connectTarget ?? ''}
						{#if items.length}
							<ul class="grid">
								{#each items as item (item.id)}
									<li>
										<button type="button" class="card focus-none" onclick={() => open(item)}>
											<span class="card-art">
												<RemoteArtwork {deviceId} kind={item.kind === 'album' ? 'album' : 'playlist'} id={item.id} label={item.name} class="card-img" />
												{#if $canControl('playCollection')}
													<span
														class="card-play"
														role="presentation"
														onclick={(e) => {
															e.stopPropagation();
															play(item);
														}}
													>
														{@render icon(ICONS.play)}
													</span>
												{/if}
											</span>
											<span class="card-name" title={item.name}>{item.name}</span>
											<span class="card-sub" title={item.subtitle}>{item.kind === 'album' ? formatArtists(item.subtitle) : `${item.count} ${item.count === 1 ? 'song' : 'songs'}`}</span>
										</button>
									</li>
								{/each}
							</ul>
							{#if tab === 'albums' && library.data.albums.length < library.data.albumsTotal}
								<div class="grid skeleton-grid" aria-hidden="true" use:sentinel={() => loadMoreAlbums(deviceId)}>
									{#each Array(4) as _, i (i)}<span></span>{/each}
								</div>
							{/if}
						{:else}
							<p class="nothing">No {tab === 'playlists' && stations ? 'stations' : tab} on {target.name} yet.</p>
						{/if}
					{/if}
				</div>
			{/if}
			{#if !$connectEnabled}
				<button type="button" class="footnote focus-none" onclick={goToSettings}>
					{@render icon(ICONS.devices)}
					<span>Want to control this device too? <strong>Turn on Remote control</strong></span>
				</button>
			{/if}
		{/if}
	</div>
</section>

<style>
	.panel {
		display: flex;
		min-width: 0;
		min-height: 0;
		flex-direction: column;
		overflow: hidden;
		border-radius: 1.75rem;
		background: rgb(var(--m3-scheme-surface-container));
		color: rgb(var(--m3-scheme-on-surface));
	}

	button {
		position: relative;
		border: none;
		background: none;
		color: inherit;
		font: inherit;
		text-align: left;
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
	}

	button:global([data-pressed])::before {
		opacity: 0.12;
	}

	button:focus-visible {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: 2px;
	}

	svg {
		width: 1.25rem;
		height: 1.25rem;
		flex: none;
	}

	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.head {
		display: flex;
		flex: none;
		align-items: center;
		gap: 1rem;
		padding: 1.125rem 0.75rem 0.875rem 1.25rem;
	}

	.head-text {
		display: flex;
		min-width: 0;
		flex: 1;
		flex-direction: column;
	}

	.heading {
		margin: 0;
		font-size: 1.375rem;
		line-height: 1.75rem;
		font-weight: 700;
	}

	.source {
		overflow: hidden;
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
		line-height: 1.125rem;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.source strong {
		color: rgb(var(--m3-scheme-primary));
		font-weight: 600;
	}

	.close,
	.icon-btn {
		display: grid;
		flex: none;
		width: 2.5rem;
		height: 2.5rem;
		place-items: center;
		border-radius: 1.25rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
	}

	.scroll {
		display: flex;
		min-height: 0;
		flex: 1;
		flex-direction: column;
		gap: 1rem;
		margin: 0 0.25rem 0.5rem;
		padding: 0.25rem 0.5rem 1.5rem;
		overflow-y: auto;
		overscroll-behavior: contain;
	}

	.group {
		display: flex;
		flex-direction: column;
	}

	.group-label {
		margin: 0;
		padding: 0 0.625rem 0.375rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
		line-height: 1.25rem;
		font-weight: 600;
	}

	.devices {
		display: flex;
		flex-direction: column;
	}

	.devices > li + li,
	.more {
		margin-top: 0.25rem;
	}

	.device {
		display: grid;
		width: 100%;
		grid-template-columns: 3rem minmax(0, 1fr) auto;
		align-items: center;
		gap: 0.875rem;
		padding: 0.625rem 0.875rem 0.625rem 0.625rem;
		border-radius: 1.25rem;
		transition:
			border-radius var(--m3-util-easing-fast-spatial),
			background-color var(--m3-util-easing),
			color var(--m3-util-easing);
	}

	.device:global([data-pressed]) {
		border-radius: 0.75rem;
	}

	.device.selected {
		border-radius: 1.75rem;
		background: rgb(var(--m3-scheme-primary-container));
		color: rgb(var(--m3-scheme-on-primary-container));
	}

	.device-icon {
		display: grid;
		width: 3rem;
		height: 3rem;
		place-items: center;
		border-radius: 1rem;
		background: rgb(var(--m3-scheme-surface-container-highest));
		color: rgb(var(--m3-scheme-on-surface-variant));
		transition:
			border-radius var(--m3-util-easing-spatial),
			background-color var(--m3-util-easing),
			color var(--m3-util-easing);
	}

	.device-icon.image {
		overflow: hidden;
		background: none;
	}

	.device-icon svg {
		width: 1.5rem;
		height: 1.5rem;
	}

	.selected .device-icon {
		border-radius: 1.5rem;
		background: rgb(var(--m3-scheme-primary));
		color: rgb(var(--m3-scheme-on-primary));
	}

	.more-icon {
		border-radius: 1.5rem;
	}

	.more-icon svg {
		transition: rotate var(--m3-util-easing-fast-spatial);
	}

	.more-icon.open svg {
		rotate: 180deg;
	}

	.text {
		display: flex;
		min-width: 0;
		flex-direction: column;
		gap: 0.0625rem;
	}

	.device-name {
		overflow: hidden;
		font-size: 0.9375rem;
		line-height: 1.25rem;
		font-weight: 600;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.status {
		display: flex;
		min-width: 0;
		align-items: center;
		gap: 0.375rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
		line-height: 1.125rem;
	}

	.selected .status {
		color: inherit;
		opacity: 0.85;
	}

	.status-text {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.trail-check {
		display: grid;
		width: 2rem;
		height: 2rem;
		place-items: center;
		border-radius: 1rem;
		background: rgb(var(--m3-scheme-primary));
		color: rgb(var(--m3-scheme-on-primary));
	}

	.eq {
		display: inline-flex;
		height: 0.625rem;
		flex: none;
		align-items: flex-end;
		gap: 2px;
		color: rgb(var(--m3-scheme-primary));
	}

	.selected .eq {
		color: inherit;
	}

	.eq span {
		width: 2px;
		height: 100%;
		border-radius: 1px;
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

	.hint {
		padding: 0.25rem 0.875rem;
	}

	.hint-title {
		font-size: 0.875rem;
		line-height: 1.25rem;
		font-weight: 600;
	}

	.hint-body,
	.empty-body {
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
		line-height: 1.25rem;
	}

	.hint-body strong {
		color: rgb(var(--m3-scheme-on-surface));
		font-weight: 600;
	}

	.footnote {
		display: flex;
		align-items: center;
		gap: 0.625rem;
		margin-top: auto;
		padding: 0.625rem 0.875rem;
		border-radius: 1rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.75rem;
		line-height: 1rem;
	}

	.footnote svg {
		width: 1rem;
		height: 1rem;
	}

	.footnote strong {
		color: rgb(var(--m3-scheme-primary));
		font-weight: 600;
	}

	.empty {
		display: flex;
		flex: 1;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 0.5rem;
		padding: 2rem 1.5rem;
		text-align: center;
	}

	.empty-badge {
		display: grid;
		width: 4rem;
		height: 4rem;
		place-items: center;
		margin-bottom: 0.5rem;
		border-radius: 1.5rem;
		background: rgb(var(--m3-scheme-secondary-container));
		color: rgb(var(--m3-scheme-on-secondary-container));
	}

	.empty-badge svg {
		width: 1.75rem;
		height: 1.75rem;
	}

	.empty-title {
		font-size: 1rem;
		line-height: 1.5rem;
		font-weight: 600;
	}

	.tonal {
		margin-top: 0.5rem;
		padding: 0.625rem 1.25rem;
		border-radius: 1.25rem;
		background: rgb(var(--m3-scheme-secondary-container));
		color: rgb(var(--m3-scheme-on-secondary-container));
		font-size: 0.875rem;
		font-weight: 600;
		transition: border-radius var(--m3-util-easing-fast-spatial);
	}

	.tonal:global([data-pressed]) {
		border-radius: 0.75rem;
	}

	.remote {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		padding-top: 0.25rem;
		border-top: 1px solid rgb(var(--m3-scheme-outline-variant) / 0.5);
	}

	.remote.no-tabs {
		padding-top: 1rem;
	}

	.tabs {
		display: flex;
		gap: 0.25rem;
		padding: 0.75rem 0.25rem 0;
	}

	.tab {
		flex: 1;
		height: 2.5rem;
		padding-inline: 0.75rem;
		border-radius: 1.25rem;
		background: rgb(var(--m3-scheme-surface-container-high));
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.875rem;
		font-weight: 600;
		text-align: center;
		transition:
			border-radius var(--m3-util-easing-fast-spatial),
			background-color var(--m3-util-easing),
			color var(--m3-util-easing);
	}

	.tab:first-child {
		border-radius: 1.25rem 0.5rem 0.5rem 1.25rem;
	}

	.tab:last-child {
		border-radius: 0.5rem 1.25rem 1.25rem 0.5rem;
	}

	.tab:not(:first-child):not(:last-child) {
		border-radius: 0.5rem;
	}

	.tab.on {
		border-radius: 1.25rem !important;
		background: rgb(var(--m3-scheme-secondary-container));
		color: rgb(var(--m3-scheme-on-secondary-container));
	}

	.now {
		display: grid;
		grid-template-columns: 4rem minmax(0, 1fr);
		align-items: center;
		gap: 0.875rem;
		margin-inline: 0.25rem;
		padding: 0.625rem;
		border-radius: 1.25rem;
		background: rgb(var(--m3-scheme-surface-container-high));
	}

	.now-art {
		width: 4rem;
		height: 4rem;
	}

	.now-art :global(.now-img),
	.opened-art :global(.opened-img) {
		width: 100%;
		height: 100%;
		overflow: hidden;
		border-radius: 0.875rem;
	}

	.now-text {
		display: flex;
		min-width: 0;
		flex-direction: column;
	}

	.now-title,
	.now-artist,
	.name,
	.sub,
	.card-name,
	.card-sub {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.now-title.with-eq {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}

	.now-title .title-text {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.now-title .eq {
		height: 0.75rem;
	}

	.now-title {
		font-size: 0.9375rem;
		line-height: 1.25rem;
		font-weight: 600;
	}

	.now-artist,
	.sub {
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
		line-height: 1.125rem;
	}

	.name {
		font-size: 0.9375rem;
		line-height: 1.25rem;
		font-weight: 500;
	}

	.list {
		display: flex;
		flex-direction: column;
		gap: 0.125rem;
	}

	.row {
		display: grid;
		width: 100%;
		grid-template-columns: 2.75rem minmax(0, 1fr) auto;
		align-items: center;
		gap: 0.75rem;
		padding: 0.4375rem 0.625rem;
		border-radius: 1rem;
	}

	.row:disabled {
		cursor: default;
	}

	.row:disabled::before {
		display: none;
	}

	.thumb {
		width: 2.75rem;
		height: 2.75rem;
	}

	.thumb :global(.thumb-img) {
		width: 100%;
		height: 100%;
		overflow: hidden;
		border-radius: 0.625rem;
	}

	.index {
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
		font-variant-numeric: tabular-nums;
		text-align: center;
	}

	.dur {
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.75rem;
		font-variant-numeric: tabular-nums;
	}

	.nothing {
		padding: 0.5rem 0.875rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
		line-height: 1.25rem;
	}

	.shuffle-all {
		display: grid;
		grid-template-columns: 3rem minmax(0, 1fr);
		align-items: center;
		gap: 0.875rem;
		margin-inline: 0.25rem;
		padding: 0.625rem;
		border-radius: 1.25rem;
		background: rgb(var(--m3-scheme-tertiary-container));
		color: rgb(var(--m3-scheme-on-tertiary-container));
		transition: border-radius var(--m3-util-easing-fast-spatial);
	}

	.shuffle-all:global([data-pressed]) {
		border-radius: 0.75rem;
	}

	.shuffle-all .sub {
		color: inherit;
		opacity: 0.8;
	}

	.shuffle-icon {
		display: grid;
		width: 3rem;
		height: 3rem;
		place-items: center;
		border-radius: 1.5rem;
		background: rgb(var(--m3-scheme-tertiary));
		color: rgb(var(--m3-scheme-on-tertiary));
	}

	.grid > li {
		content-visibility: auto;
		contain-intrinsic-size: auto 12rem;
	}

	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(7.5rem, 1fr));
		gap: 0.75rem 0.5rem;
		padding-inline: 0.25rem;
	}

	.card {
		display: flex;
		width: 100%;
		flex-direction: column;
		gap: 0.125rem;
		padding: 0.375rem;
		border-radius: 1.25rem;
	}

	.card-art {
		position: relative;
		display: block;
		aspect-ratio: 1;
		margin-bottom: 0.375rem;
	}

	.card-art :global(.card-img) {
		width: 100%;
		height: 100%;
		overflow: hidden;
		border-radius: 1rem;
	}

	.card-play {
		position: absolute;
		right: 0.375rem;
		bottom: 0.375rem;
		display: grid;
		width: 2.5rem;
		height: 2.5rem;
		place-items: center;
		border-radius: 1.25rem;
		background: rgb(var(--m3-scheme-primary));
		color: rgb(var(--m3-scheme-on-primary));
		box-shadow: 0 2px 8px rgb(0 0 0 / 0.25);
		opacity: 0;
		scale: 0.85;
		transition:
			opacity var(--m3-util-easing),
			scale var(--m3-util-easing-fast-spatial),
			border-radius var(--m3-util-easing-fast-spatial);
	}

	.card:hover .card-play,
	.card:focus-visible .card-play,
	.mobile .card-play {
		opacity: 1;
		scale: 1;
	}

	.card-play:hover {
		border-radius: 0.875rem;
	}

	.card-name {
		font-size: 0.875rem;
		line-height: 1.25rem;
		font-weight: 600;
	}

	.card-sub {
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.75rem;
		line-height: 1rem;
	}

	.opened {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}

	.opened-head {
		display: grid;
		grid-template-columns: auto 3.5rem minmax(0, 1fr) auto;
		align-items: center;
		gap: 0.75rem;
		padding-inline: 0.25rem;
	}

	.opened-art {
		width: 3.5rem;
		height: 3.5rem;
	}

	.play-fab {
		display: grid;
		width: 3.5rem;
		height: 3.5rem;
		place-items: center;
		border-radius: 1.25rem;
		background: rgb(var(--m3-scheme-primary));
		color: rgb(var(--m3-scheme-on-primary));
		transition: border-radius var(--m3-util-easing-fast-spatial);
	}

	.play-fab:global([data-pressed]) {
		border-radius: 1.75rem;
	}

	.play-fab svg {
		width: 1.5rem;
		height: 1.5rem;
	}

	.error {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 0.25rem;
		padding: 0.5rem 0.875rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
	}

	.skeleton {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		padding-inline: 0.625rem;
	}

	.skeleton span,
	.skeleton-grid span {
		display: block;
		border-radius: 1rem;
		background: rgb(var(--m3-scheme-surface-container-high));
		animation: pulse 1.2s ease-in-out infinite alternate;
	}

	.skeleton span {
		height: 3rem;
	}

	.skeleton-grid span {
		aspect-ratio: 0.8;
	}

	@keyframes pulse {
		from {
			opacity: 0.55;
		}
		to {
			opacity: 1;
		}
	}

	.panel.mobile {
		height: 100%;
		border-radius: 1.75rem 1.75rem 0 0;
	}

	.mobile .head {
		position: relative;
		padding: 1.5rem 0.5rem 0.75rem 1.25rem;
		cursor: grab;
		touch-action: none;
	}

	.sheet-handle {
		position: absolute;
		top: 0.5rem;
		left: 50%;
		width: 2rem;
		height: 0.25rem;
		margin-left: -1rem;
		border-radius: 0.125rem;
		background: rgb(var(--m3-scheme-on-surface-variant) / 0.4);
	}

	.mobile .close {
		width: 3rem;
		height: 3rem;
		border-radius: 1.5rem;
	}

	.mobile .close svg {
		width: 1.75rem;
		height: 1.75rem;
	}

	.mobile .scroll {
		margin-bottom: 0;
		padding-bottom: calc(1.5rem + env(safe-area-inset-bottom, 0px));
	}

	@media (prefers-reduced-motion: reduce) {
		.skeleton span,
		.skeleton-grid span {
			animation: none;
		}
	}
</style>
