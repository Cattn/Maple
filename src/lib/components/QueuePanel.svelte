<script lang="ts">
	import { artistText } from '#lib/artists.ts';
	import { activeSong, audioPlayer, queueState } from '#lib/store.ts';
	import { moveQueueItem, removeQueueItem } from '#lib/queue.ts';
	import { playQueueIndex } from '#lib/player.ts';
	import { describeQueueSource, formatTime, formatTotal, press } from '#lib/playerUi.ts';
	import { Reorder } from '#lib/reorder.svelte.ts';
	import { VirtualList } from '#lib/virtualList.svelte.ts';
	import Artwork from './Artwork.svelte';
	import TrackMenu from './TrackMenu.svelte';
	import RemoteArtwork from './RemoteArtwork.svelte';
	import { remote, sendCommand, supports } from '#lib/connect.ts';
	import type { ConnectTrack } from '#shared/types/connect.ts';
	import type { Song } from '#lib/types/index.ts';

	let {
		onClose,
		mobile = false,
		immersive = false
	}: { onClose: () => void; mobile?: boolean; immersive?: boolean } = $props();

	const ICONS = {
		chevronDown: 'M12 15.4l-6-6L7.4 8l4.6 4.6L16.6 8L18 9.4z',
		grip: 'M9 20q-.825 0-1.412-.587T7 18t.588-1.412T9 16t1.413.588T11 18t-.587 1.413T9 20m6 0q-.825 0-1.412-.587T13 18t.588-1.412T15 16t1.413.588T17 18t-.587 1.413T15 20m-6-6q-.825 0-1.412-.587T7 12t.588-1.412T9 10t1.413.588T11 12t-.587 1.413T9 14m6 0q-.825 0-1.412-.587T13 12t.588-1.412T15 10t1.413.588T17 12t-.587 1.413T15 14M9 8q-.825 0-1.412-.587T7 6t.588-1.412T9 4t1.413.588T11 6t-.587 1.413T9 8m6 0q-.825 0-1.412-.587T13 6t.588-1.412T15 4t1.413.588T17 6t-.587 1.413T15 8',
		close:
			'M6.4 19L5 17.6l5.6-5.6L5 6.4L6.4 5l5.6 5.6L17.6 5L19 6.4L13.4 12l5.6 5.6l-1.4 1.4l-5.6-5.6z',
		remove:
			'M14.4 21L13 19.6l2.6-2.6l-2.6-2.6l1.4-1.4l2.6 2.6l2.6-2.6l1.4 1.4l-2.6 2.6l2.6 2.6l-1.4 1.4l-2.6-2.6zM3 16v-2h7v2zm0-4v-2h11v2zm0-4V6h11v2z',
		more: 'M12 20q-.825 0-1.412-.587T10 18t.588-1.412T12 16t1.413.588T14 18t-.587 1.413T12 20m0-6q-.825 0-1.412-.587T10 12t.588-1.412T12 10t1.413.588T14 12t-.587 1.413T12 14m0-6q-.825 0-1.412-.587T10 6t.588-1.412T12 4t1.413.588T14 6t-.587 1.413T12 8',
		play: 'M8 19V5l11 7z',
		queue:
			'M16 20q-1.25 0-2.125-.875T13 17t.875-2.125T16 14q.275 0 .525.038T17 14.2V7q0-.425.288-.712T18 6h3q.425 0 .713.288T22 7t-.288.713T21 8h-2v9q0 1.25-.875 2.125T16 20M4 16q-.425 0-.712-.288T3 15t.288-.712T4 14h6q.425 0 .713.288T11 15t-.288.713T10 16zm0-4q-.425 0-.712-.288T3 11t.288-.712T4 10h10q.425 0 .713.288T15 11t-.288.713T14 12zm0-4q-.425 0-.712-.288T3 7t.288-.712T4 6h10q.425 0 .713.288T15 7t-.288.713T14 8z'
	};

	type QueueItem = Song & { remoteId?: string };

	const remoteDevice = $derived($remote?.device ?? null);
	const remoteState = $derived($remote?.timed?.state ?? null);
	const asItem = (track: ConnectTrack, i: number): QueueItem =>
		({
			id: `${track.id}#${i}`,
			remoteId: track.id,
			title: track.title,
			artist: track.artist,
			album: track.album,
			duration: track.duration,
			image: track.artwork
		}) as QueueItem;
	const items = $derived<QueueItem[]>(
		remoteDevice
			? remoteState?.track
				? [asItem(remoteState.track, 0), ...remoteState.queue.map((track, i) => asItem(track, i + 1))]
				: []
			: $queueState.items
	);
	const currentIndex = $derived(remoteDevice ? (remoteState?.track ? 0 : -1) : $queueState.currentIndex);
	const current = $derived(currentIndex >= 0 ? items[currentIndex] : undefined);
	const upcomingStart = $derived(currentIndex + 1);
	const upcoming = $derived(items.slice(upcomingStart));
	const upcomingRows = $derived.by(() => {
		const seen: Record<string, number> = {};
		return upcoming.map((item, i) => {
			const count = seen[item.id] ?? 0;
			seen[item.id] = count + 1;
			return { item, index: upcomingStart + i, key: `${item.id}:${count}` };
		});
	});
	let list = $state<HTMLUListElement>();
	const rendered = new VirtualList<(typeof upcomingRows)[number]>({
		items: () => upcomingRows,
		key: (row) => row.key,
		list: () => list,
		estimate: 4.375
	});
	const upcomingSeconds = $derived(upcoming.reduce((sum, song) => sum + (song.duration || 0), 0));
	const source = $derived(
		remoteDevice
			? { eyebrow: 'Playing from', name: remoteDevice.name }
			: describeQueueSource($queueState.source, current ?? $activeSong)
	);
	const playable = $derived(!remoteDevice || supports(remoteDevice, 'playIndex'));
	const paused = $derived(remoteDevice ? !remoteState?.playing : !$audioPlayer.playing);

	function playAt(index: number) {
		if (remoteDevice) void sendCommand({ type: 'playIndex', index: index - 1 });
		else void playQueueIndex(index);
	}

	const reorder = new Reorder(moveQueueItem);
	let menu = $state<{
		id: string;
		position: { top: number; left: number; above?: number };
	} | null>(null);
	const menuTrack = $derived(upcomingRows.find((row) => row.key === menu?.id)?.item);

	function openMenu(event: MouseEvent, id: string, toggle = false) {
		event.preventDefault();
		event.stopPropagation();
		if (toggle && menu?.id === id) {
			menu = null;
			return;
		}
		const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
		const width = 192;
		const left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8));
		menu = {
			id,
			position: { top: rect.bottom + 4, left, above: mobile ? rect.top - 4 : undefined }
		};
	}

	function removeByKey(key: string) {
		const row = upcomingRows.find((entry) => entry.key === key);
		if (row) removeQueueItem(row.index);
	}
</script>

{#snippet icon(d: string)}
	<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" {d} /></svg>
{/snippet}

<section class={['panel', mobile && 'mobile', immersive && 'immersive']} aria-label="Queue">
	{#if immersive}
		<header class="immersive-head">
			<h2 class="immersive-title">Queue</h2>
		</header>
	{:else}
		<header class="head" data-sheet-drag={mobile || undefined}>
			{#if mobile}
				<span class="sheet-handle" aria-hidden="true"></span>
			{/if}
			<div class="head-text">
				<h2 class="heading">Queue</h2>
				<p class="source">
					{#if source.name}
						{source.eyebrow} <strong>{source.name}</strong>
					{:else if items.length}
						{items.length}
						{items.length === 1 ? 'track' : 'tracks'}
					{:else}
						Nothing playing
					{/if}
				</p>
			</div>
			<button
				type="button"
				use:press
				class="close focus-none"
				aria-label="Close queue"
				title="Close queue"
				onclick={onClose}
			>
				{@render icon(mobile ? ICONS.chevronDown : ICONS.close)}
			</button>
		</header>
	{/if}

	{#if items.length === 0}
		<div class="empty">
			<span class="empty-badge" aria-hidden="true">{@render icon(ICONS.queue)}</span>
			<p class="empty-title">Your queue is empty</p>
			<p class="empty-body">
				Play an album, playlist, or song and what's coming up will show here.
			</p>
		</div>
	{:else}
		{#if current && !immersive}
			<div class="now">
				<div class="now-art">
					<Artwork
						path={current.image}
						label={current.album || current.title}
						alt="{current.title} - {artistText(current)}"
						lazy={false}
						class="now-img"
					/>
				</div>
				<div class="now-text">
					<p class="now-title with-eq" title={current.title}>
						<span class={['eq', paused && 'paused']} aria-hidden="true">
							<span></span><span></span><span></span>
						</span>
						<span class="title-text">{current.title}</span>
					</p>
					<p class="now-artist" title={artistText(current)}>{artistText(current)}</p>
				</div>
			</div>
		{/if}

		{#if !immersive}
			<div class="next-head">
				<h3 class="next-label">{current ? 'Up next' : 'In queue'}</h3>
				{#if upcoming.length}
					<span class="next-meta">
						{upcoming.length}
						{upcoming.length === 1 ? 'track' : 'tracks'} · {formatTotal(upcomingSeconds)}
					</span>
				{/if}
			</div>
		{/if}

		<div class="scroll">
			{#if upcoming.length === 0}
				<p class="nothing">
					{remoteDevice && remoteState?.loop !== 'off'
						? 'Nothing else queued.'
						: 'Nothing else queued. Playback stops after this track.'}
				</p>
			{:else}
				<ul
					class="list"
					aria-label="Up next"
					bind:this={list}
					data-total-count={rendered.count}
					ondragover={reorder.allow}
					ondrop={reorder.drop}
					ondragleave={reorder.leave}
				>
					{#each rendered.entries as { item: { item, index, key }, index: i, margin } (key)}
						<li
							data-index={index}
							aria-posinset={i + 1}
							aria-setsize={rendered.count}
							style:margin
							class={[
								reorder.from === index && 'dragging',
								reorder.to === index && 'drop-before',
								reorder.to === index + 1 && i === rendered.count - 1 && 'drop-after'
							]}
						>
							<div
								class={['item', menu?.id === key && 'menu-open', !playable && 'read-only']}
								role="button"
								tabindex={playable ? 0 : -1}
								aria-disabled={!playable}
								draggable={!mobile && !remoteDevice}
								aria-label="Play {item.title} by {artistText(item)}"
								onclick={() => playAt(index)}
								onkeydown={(e) => {
									if (e.target !== e.currentTarget) return;
									if (e.key === 'Enter' || e.key === ' ') {
										e.preventDefault();
										playAt(index);
									}
								}}
								oncontextmenu={(e) => (remoteDevice ? undefined : openMenu(e, key))}
								ondragstart={(e) => reorder.start(e, index)}
								ondragover={(e) => reorder.over(e, index)}
								ondragend={reorder.end}
							>
								<div class="thumb">
									{#if remoteDevice && item.remoteId}
										<RemoteArtwork
											deviceId={remoteDevice.id}
											kind="track"
											id={item.remoteId}
											label={item.album || item.title}
											class="thumb-img"
										/>
									{:else}
										<Artwork
											path={item.image}
											label={item.album || item.title}
											alt=""
											class="thumb-img"
										/>
									{/if}
									<span class="thumb-play" aria-hidden="true">{@render icon(ICONS.play)}</span>
								</div>
								<div class="text">
									<p class="name" title={item.title}>{item.title}</p>
									<p class="sub" title={artistText(item)}>{artistText(item)}</p>
								</div>
								{#if remoteDevice}
									<div class="trail">
										<span class="dur">{formatTime(item.duration)}</span>
									</div>
								{:else if mobile}
									<div class="touch-trail">
										<button
											type="button"
											use:press
											class="action focus-none"
											aria-label="More options for {item.title}"
											onclick={(e) => openMenu(e, key, true)}
										>
											{@render icon(ICONS.more)}
										</button>
										<span
											class="grip"
											role="presentation"
											onpointerdown={(e) => reorder.gripDown(e, index)}
											onpointermove={reorder.gripMove}
											onpointerup={reorder.gripUp}
											onpointercancel={reorder.gripUp}
											onclick={(e) => e.stopPropagation()}
										>
											{@render icon(ICONS.grip)}
										</span>
									</div>
								{:else}
									<div class="trail">
										<span class="dur">{formatTime(item.duration)}</span>
										<div class="actions">
											<button
												type="button"
												use:press
												class="action focus-none"
												aria-label="Remove {item.title} from queue"
												title="Remove from queue"
												onclick={(e) => {
													e.stopPropagation();
													removeQueueItem(index);
												}}
											>
												{@render icon(ICONS.remove)}
											</button>
											<button
												type="button"
												use:press
												class="action focus-none"
												aria-label="More options for {item.title}"
												title="More options"
												onclick={(e) => openMenu(e, key, true)}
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

{#if menu && menuTrack}
	{@const id = menu.id}
	<TrackMenu
		track={menuTrack}
		position={menu.position}
		onClose={() => (menu = null)}
		onRemove={() => removeByKey(id)}
		queueable={false}
	/>
{/if}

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
		display: grid;
		flex: none;
		place-items: center;
		border: none;
		background: none;
		color: inherit;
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

		.item:hover {
			background: rgb(var(--m3-scheme-surface-container-high));
		}

		.item:hover .thumb-play {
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

	svg {
		width: 1.25rem;
		height: 1.25rem;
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
		color: rgb(var(--m3-scheme-on-surface));
		font-weight: 600;
	}

	.close {
		width: 2.5rem;
		height: 2.5rem;
		border-radius: 1.25rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
	}

	.now {
		display: grid;
		flex: none;
		grid-template-columns: 3.5rem minmax(0, 1fr);
		align-items: center;
		gap: 0.875rem;
		margin-inline: 0.75rem;
		padding: 0.625rem;
		border-radius: 1.25rem;
		background: rgb(var(--m3-scheme-surface-container-high));
	}

	.now-art {
		width: 3.5rem;
		height: 3.5rem;
	}

	.now-art :global(.now-img) {
		width: 100%;
		height: 100%;
		overflow: hidden;
		border-radius: 0.75rem;
	}

	.now-text {
		display: flex;
		min-width: 0;
		flex-direction: column;
	}

	.eq {
		display: inline-flex;
		height: 0.625rem;
		align-items: flex-end;
		gap: 2px;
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

	.now-title,
	.now-artist,
	.name,
	.sub {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.now-title {
		font-size: 0.9375rem;
		line-height: 1.25rem;
		font-weight: 600;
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
		flex: none;
		height: 0.75rem;
		color: rgb(var(--m3-scheme-primary));
	}

	.now-artist {
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
		line-height: 1.125rem;
	}

	.next-head {
		display: flex;
		flex: none;
		align-items: baseline;
		justify-content: space-between;
		gap: 1rem;
		padding: 1.125rem 1.25rem 0;
	}

	.next-label {
		margin: 0;
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
		line-height: 1.25rem;
		font-weight: 600;
	}

	.next-meta {
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.75rem;
		line-height: 1rem;
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}

	.scroll {
		min-height: 0;
		flex: 1;
		margin: 0 0.25rem 0.5rem;
		padding: 0.5rem 0.5rem 1.5rem;
		overflow-y: auto;
		overscroll-behavior: contain;
		mask-image: linear-gradient(
			to bottom,
			transparent,
			black 0.5rem,
			black calc(100% - 1.5rem),
			transparent
		);
	}

	.list {
		display: flex;
		flex-direction: column;
		gap: 0.125rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		position: relative;
		transition: opacity var(--m3-util-easing);
	}

	li.dragging {
		opacity: 0.4;
	}

	li.drop-before::before,
	li.drop-after::after {
		content: '';
		position: absolute;
		left: 0.5rem;
		right: 0.5rem;
		z-index: 2;
		height: 2px;
		border-radius: 1px;
		background: rgb(var(--m3-scheme-primary));
		pointer-events: none;
	}

	li.drop-before::before {
		top: -1px;
	}

	li.drop-after::after {
		bottom: -1px;
	}

	.item.read-only {
		pointer-events: none;
	}

	.item {
		display: grid;
		grid-template-columns: 3.25rem minmax(0, 1fr) auto;
		align-items: center;
		gap: 0.875rem;
		padding: 0.5625rem 0.625rem;
		border-radius: 1rem;
		cursor: pointer;
		outline: none;
		user-select: none;
		transition: background-color var(--m3-util-easing);
	}

	.item.menu-open,
	.item:focus-visible {
		background: rgb(var(--m3-scheme-surface-container-high));
	}

	.item:focus-visible {
		outline: 2px solid rgb(var(--m3-scheme-primary));
		outline-offset: -2px;
	}

	.thumb {
		position: relative;
		width: 3.25rem;
		height: 3.25rem;
	}

	.thumb :global(.thumb-img) {
		width: 100%;
		height: 100%;
		overflow: hidden;
		border-radius: 0.625rem;
	}

	.thumb-play {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		border-radius: 0.625rem;
		background: rgb(0 0 0 / 0.4);
		color: white;
		opacity: 0;
		transition: opacity var(--m3-util-easing);
	}

	.text {
		display: flex;
		min-width: 0;
		flex-direction: column;
		gap: 0.125rem;
	}

	.name {
		font-size: 0.9375rem;
		line-height: 1.25rem;
		font-weight: 500;
	}

	.sub {
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
		line-height: 1.125rem;
	}

	.trail {
		display: grid;
		align-items: center;
		justify-items: end;
		padding-right: 0.25rem;
	}

	.trail > * {
		grid-area: 1 / 1;
	}

	.dur {
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.75rem;
		font-variant-numeric: tabular-nums;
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

	.item:hover .dur,
	.item:focus-within .dur,
	.item.menu-open .dur {
		opacity: 0;
	}

	.action {
		width: 2.25rem;
		height: 2.25rem;
		border-radius: 1.125rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
	}

	.nothing {
		padding: 1rem 0.5rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
		line-height: 1.25rem;
		text-align: center;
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
		transition: border-radius var(--m3-util-easing-fast-spatial);
	}

	.mobile .close svg {
		width: 1.75rem;
		height: 1.75rem;
	}

	.mobile .close:global([data-pressed]) {
		border-radius: 0.875rem;
	}

	.mobile .scroll {
		margin-bottom: 0;
		padding-bottom: calc(1.5rem + env(safe-area-inset-bottom, 0px));
	}

	.mobile .item {
		padding-right: 0;
		-webkit-tap-highlight-color: transparent;
	}

	.mobile .item:active {
		background: rgb(var(--m3-scheme-surface-container-high));
	}

	.touch-trail {
		display: flex;
		align-items: center;
	}

	.touch-trail .action {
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

	.mobile li.dragging {
		opacity: 0.5;
	}

	.mobile li.dragging .item {
		background: rgb(var(--m3-scheme-surface-container-highest));
	}
	.panel.immersive {
		border-radius: 0;
		background: none;
	}

	.immersive-head {
		flex: none;
		padding: 0 0.75rem 0.25rem;
	}

	.immersive-title {
		margin: 0;
		padding-inline: 0.15em;
		margin-inline: -0.15em;
		color: rgb(var(--m3-scheme-on-surface));
		font-size: 1.5rem;
		line-height: 1.75rem;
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

	.immersive .scroll {
		margin: 0;
		padding: 0.75rem 0 3rem;
		scrollbar-width: none;
		mask-image: linear-gradient(
			to bottom,
			transparent,
			black 1rem,
			black calc(100% - 4rem),
			transparent
		);
	}

	.immersive .scroll::-webkit-scrollbar {
		display: none;
	}

	.immersive .list {
		gap: 0.25rem;
	}

	.immersive .item {
		grid-template-columns: 3.75rem minmax(0, 1fr) auto;
		gap: 1rem;
		padding: 0.625rem 0.75rem;
		border-radius: 1.25rem;
	}

	.immersive .item.menu-open,
	.immersive .item:focus-visible {
		background: rgb(var(--m3-scheme-on-surface) / 0.1);
	}

	.immersive .thumb {
		width: 3.75rem;
		height: 3.75rem;
	}

	.immersive .thumb :global(.thumb-img),
	.immersive .thumb-play {
		border-radius: 0.875rem;
	}

	.immersive .thumb :global(.thumb-img) {
		box-shadow: 0 0.375rem 1rem -0.375rem rgb(0 0 0 / 0.5);
	}

	.immersive .name {
		font-size: 1.0625rem;
		line-height: 1.375rem;
		font-weight: 700;
	}

	.immersive .sub {
		font-size: 0.875rem;
		line-height: 1.25rem;
	}

	.immersive .dur {
		font-size: 0.8125rem;
		font-weight: 500;
	}

	.immersive .action {
		width: 2.5rem;
		height: 2.5rem;
		border-radius: 1.25rem;
		color: rgb(var(--m3-scheme-on-surface));
	}

	.immersive .nothing {
		padding: 0.5rem 0.75rem;
		font-size: 0.9375rem;
		text-align: left;
	}

	@media (hover: hover) {
		.immersive .item:hover {
			background: rgb(var(--m3-scheme-on-surface) / 0.08);
		}
	}
</style>
