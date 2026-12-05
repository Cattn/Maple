<script lang="ts">
	import type { Song } from '$lib/types';
	import Artwork from './Artwork.svelte';
	import TrackMenu from './TrackMenu.svelte';
	import { startPlayback } from '$lib/player';
	import type { QueueSource } from '$lib/store';

	let {
		track,
		index,
		trackNo,
		showThumbnail = false,
		onRemove,
		onDelete,
		draggable = false,
		onDragStart,
		onDragOver,
		onDrop,
		onDragEnd,
		showDropIndicator = false,
		playbackContext = [],
		playbackSource
	}: {
		track: Song;
		index: number;
		trackNo?: number;
		showThumbnail?: boolean;
		onRemove?: () => void;
		onDelete?: () => void;
		draggable?: boolean;
		onDragStart?: (e: DragEvent) => void;
		onDragOver?: (e: DragEvent) => void;
		onDrop?: (e: DragEvent) => void;
		onDragEnd?: (e: DragEvent) => void;
		showDropIndicator?: boolean;
		playbackContext?: Song[];
		playbackSource?: { type?: QueueSource; id?: string; label?: string };
	} = $props();

	let menuPosition = $state<{ top: number; left: number } | null>(null);
	let longPressTimeout: number | null = null;

	function onRowClick() {
		if (!track) return;
		const queue = playbackContext.length ? playbackContext : [track];
		startPlayback(queue.slice(), track.id, playbackSource);
	}

	function openMenuFromTarget(target: HTMLElement) {
		const rect = target.getBoundingClientRect();
		const menuMinWidth = 192;
		const horizontalPadding = 8;
		const verticalOffset = 4;
		let left = rect.right - menuMinWidth;
		left = Math.max(
			horizontalPadding,
			Math.min(left, window.innerWidth - menuMinWidth - horizontalPadding)
		);
		const top = rect.bottom + verticalOffset;
		menuPosition = { top, left };
	}

	function onOpenMenu(e: MouseEvent) {
		e.preventDefault();
		e.stopPropagation();
		openMenuFromTarget(e.currentTarget as HTMLElement);
	}

	function onTouchStart(e: TouchEvent) {
		if (longPressTimeout) {
			clearTimeout(longPressTimeout);
		}
		const target = e.currentTarget as HTMLElement;
		longPressTimeout = window.setTimeout(() => {
			openMenuFromTarget(target);
		}, 450);
	}

	function onTouchEnd() {
		if (longPressTimeout) {
			clearTimeout(longPressTimeout);
			longPressTimeout = null;
		}
	}

	function formatDuration(seconds: number): string {
		const mins = Math.floor(seconds / 60);
		const secs = Math.floor(seconds % 60);
		return `${mins}:${secs.toString().padStart(2, '0')}`;
	}
</script>

<div class="relative" oncontextmenu={(e) => e.preventDefault()} role="presentation">
	{#if showDropIndicator}
		<div class="bg-primary/70 absolute top-0 right-0 left-0 h-0.5"></div>
	{/if}
	<div
		class="group hover:bg-surface-container-high/50 flex cursor-pointer items-center justify-between px-4 py-3 transition-colors duration-150 select-none"
		class:pointer-events-none={!!menuPosition}
		onclick={onRowClick}
		role="button"
		tabindex="0"
		onkeydown={(e) => e.key === 'Enter' && onRowClick()}
		ontouchstart={onTouchStart}
		ontouchend={onTouchEnd}
		ontouchcancel={onTouchEnd}
		{draggable}
		ondragstart={onDragStart}
		ondragover={onDragOver}
		ondrop={onDrop}
		ondragend={onDragEnd}
	>
		<div class="flex min-w-0 flex-1 items-center gap-4 overflow-hidden">
			<span class="text-on-surface-variant w-8 shrink-0 text-right text-sm tabular-nums"
				>{index}</span
			>
			{#if showThumbnail}
				<Artwork
					path={track.image}
					label={track.album || track.title}
					alt="{track.title} - {track.artist}"
					class="h-10 w-10 shrink-0 rounded-md"
				/>
			{/if}
			<div class="min-w-0 flex-1 overflow-hidden">
				<p class="text-on-surface truncate" title={track.title}>{track.title}</p>
				<p class="text-on-surface-variant truncate text-sm" title={track.artist}>{track.artist}</p>
			</div>
		</div>
		<div class="flex items-center gap-2">
			{#if trackNo != null}
				<span
					class="border-outline-variant bg-surface-container-high text-on-surface-variant inline-flex items-center justify-center rounded-full border px-2 py-0.5 text-xs font-medium opacity-0 transition-opacity duration-150 group-hover:opacity-100"
					>{trackNo}</span
				>
			{/if}
			<span class="text-on-surface-variant hidden text-sm sm:inline"
				>{formatDuration(track.duration)}</span
			>
			<button
				class="text-on-surface hover:bg-surface-container-high hidden rounded-full p-1 opacity-0 transition-opacity duration-150 group-hover:opacity-100 sm:inline-flex"
				aria-label="Open menu"
				onclick={onOpenMenu}
			>
				<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24"
					><path
						fill="currentColor"
						d="M12 8q-.825 0-1.413-.588T10 6t.588-1.412T12 4t1.413.588T14 6t-.587 1.412T12 8m0 6q-.825 0-1.413-.588T10 12t.588-1.412T12 10t1.413.588T14 12t-.587 1.412T12 14m0 6q-.825 0-1.413-.588T10 18t.588-1.412T12 16t1.413.588T14 18t-.587 1.412T12 20"
					/></svg
				>
			</button>
		</div>
	</div>

	{#if menuPosition}
		<TrackMenu
			{track}
			position={menuPosition}
			onClose={() => (menuPosition = null)}
			{onRemove}
			{onDelete}
		/>
	{/if}
</div>

<style>
	.text-on-surface.truncate,
	.text-on-surface-variant.truncate {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		max-width: 100%;
		display: block;
	}
</style>
