<script lang="ts">
	import { Button } from 'm3-svelte';
	import SelectTracks from './SelectTracks.svelte';
	import BatchTracks, { type BatchTrackRow, type BatchTrackStatus } from './BatchTracks.svelte';
	import {
		clearTransferHistory,
		transferHistory,
		type FinishedTransfer,
		type TransferOutcome
	} from '$lib/devices';

	/**
	 * The Transfers tab on the Social page: transfers that ended this session. Anything still
	 * going (offers, sending, receiving, waiting to be imported) is handled in the transfer popup
	 * (TransferDialog.svelte) and only shows up here once it's over. Select mode picks several
	 * tracks from the library to send at once.
	 */

	let selecting = $state(false);

	/**
	 * Each section lists the transfers that ended one of these ways. Declined covers every way
	 * the track was turned away without anyone stopping a transfer under way.
	 */
	const SECTIONS: { title: string; outcomes: TransferOutcome[] }[] = [
		{ title: 'Completed', outcomes: ['sent', 'imported'] },
		{ title: 'Declined', outcomes: ['declined', 'expired', 'discarded'] },
		{ title: 'Canceled', outcomes: ['cancelled'] },
		{ title: 'Failed', outcomes: ['failed'] }
	];

	/**
	 * One card: a track sent on its own, or a batch (several tracks, an album or a playlist) with
	 * its tracks oldest first, which opens to list them like the transfer popup does.
	 */
	type Item =
		| { kind: 'track'; id: string; entry: FinishedTransfer }
		| { kind: 'batch'; id: string; entries: FinishedTransfer[] };

	/** A batch track skipped because the library already had it, which counts as done. */
	const alreadyThere = (entry: FinishedTransfer) =>
		entry.outcome === 'discarded' && !!entry.detail?.startsWith('Already in your library');

	/** A batch goes in the first section any of its tracks belongs to (Completed if any made it). */
	function sectionOf(entries: FinishedTransfer[]) {
		const outcomes = entries.map((e) => (alreadyThere(e) ? 'imported' : e.outcome));
		return SECTIONS.find((s) => outcomes.some((o) => s.outcomes.includes(o)))?.title;
	}

	let items = $derived.by(() => {
		const list: Item[] = [];
		const batches: Record<string, FinishedTransfer[]> = {};
		for (const entry of $transferHistory) {
			if (!entry.batch) {
				list.push({ kind: 'track', id: entry.id, entry });
				continue;
			}
			const entries = batches[entry.batch];
			if (entries) {
				entries.unshift(entry); // the history is newest first
				continue;
			}
			const created = [entry];
			batches[entry.batch] = created;
			list.push({ kind: 'batch', id: entry.batch, entries: created });
		}
		return list;
	});

	let sections = $derived(
		SECTIONS.map((section) => ({
			...section,
			items: items.filter((item) =>
				item.kind === 'track'
					? section.outcomes.includes(item.entry.outcome)
					: sectionOf(item.entries) === section.title
			)
		})).filter((section) => section.items.length > 0)
	);

	/** How a batch's track ended, as the popup's list shows it. */
	function rowStatus(entry: FinishedTransfer): BatchTrackStatus | undefined {
		if (entry.outcome === 'sent' || entry.outcome === 'imported') return 'done';
		if (alreadyThere(entry)) return 'skipped';
		if (entry.outcome === 'failed') return 'failed';
		return undefined;
	}

	function rows(entries: FinishedTransfer[]): BatchTrackRow[] {
		return entries.map((e) => ({ title: e.title, artist: e.artist ?? '', status: rowStatus(e) }));
	}

	/** What happened, in a few words. */
	function outcomeText(entry: FinishedTransfer) {
		if (entry.detail) return entry.detail.replace(/\.$/, '');
		const incoming = entry.direction === 'in';
		switch (entry.outcome) {
			case 'sent':
				return 'Delivered & verified';
			case 'imported':
				return 'Imported to local library';
			case 'discarded':
				return 'Discarded';
			case 'declined':
				return incoming ? 'You declined it' : `${entry.peer} declined it`;
			case 'expired':
				return 'Nobody answered in time';
			default:
				return '';
		}
	}

	function timeOf(ms: number) {
		return new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
	}
</script>

{#snippet sendButton()}
	<Button variant="tonal" onclick={() => (selecting = true)}>
		<svg
			xmlns="http://www.w3.org/2000/svg"
			width="18"
			height="18"
			viewBox="0 0 24 24"
			aria-hidden="true"
		>
			<path
				fill="currentColor"
				d="m10.6 16.6l7.05-7.05l-1.4-1.4l-5.65 5.65l-2.85-2.85l-1.4 1.4zM12 22q-2.075 0-3.9-.788t-3.175-2.137T2.788 15.9T2 12t.788-3.9t2.137-3.175T8.1 2.788T12 2t3.9.788t3.175 2.137T21.213 8.1T22 12t-.788 3.9t-2.137 3.175t-3.175 2.138T12 22"
			/>
		</svg>
		Select tracks
	</Button>
{/snippet}

{#if selecting}
	<SelectTracks onclose={() => (selecting = false)} />
{:else if $transferHistory.length === 0}
	<div class="flex flex-col items-center justify-center py-16 text-center">
		<div
			class="bg-surface-container text-on-surface-variant mb-4 flex h-14 w-14 items-center justify-center rounded-full"
			aria-hidden="true"
		>
			<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 24 24">
				<path fill="currentColor" d="M3 20v-6l8-2l-8-2V4l19 8z" />
			</svg>
		</div>
		<p class="text-on-surface text-lg font-bold">No transfers</p>
		<p class="text-on-surface-variant mt-1 max-w-xs text-sm">
			Select tracks to send them to another of your devices, or open a track's menu and choose Send
			to Device.
		</p>
		<div class="mt-5">{@render sendButton()}</div>
	</div>
{:else}
	<!-- Ended this session (kept in memory until reload or Clear) -->
	<div class="mb-5 flex justify-end">{@render sendButton()}</div>
	<div class="flex flex-col gap-6">
		{#each sections as section, i (section.title)}
			<section aria-label="{section.title} transfers" class="flex flex-col gap-3">
				<div class="flex items-center justify-between">
					<h2 class="text-on-surface-variant text-sm font-semibold">{section.title}</h2>
					<!-- One Clear for the whole list, beside the first heading. -->
					{#if i === 0}
						<button
							type="button"
							onclick={clearTransferHistory}
							class="text-on-surface-variant hover:text-on-surface cursor-pointer border-none bg-transparent text-xs font-medium transition-colors"
						>
							Clear
						</button>
					{/if}
				</div>
				<div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
					{#each section.items as item (item.id)}
						{#if item.kind === 'batch'}
							{@const latest = item.entries[item.entries.length - 1]}
							{@const count = `${item.entries.length} tracks`}
							{@const where = `${latest.direction === 'in' ? 'from' : 'to'} ${latest.peer}`}
							{#snippet batchDetails()}
								{latest.batchName ? `${count} · ${where}` : where[0].toUpperCase() + where.slice(1)}
								· {timeOf(latest.endedAt)}
							{/snippet}
							<div class="min-w-0 sm:col-span-2">
								<BatchTracks
									title={latest.batchName ?? count}
									details={batchDetails}
									tracks={rows(item.entries)}
								/>
							</div>
						{:else}
							{@render single(item.entry)}
						{/if}
					{/each}
				</div>
			</section>
		{/each}
	</div>
{/if}

{#snippet single(entry: FinishedTransfer)}
	{@const text = outcomeText(entry)}
	<div class="bg-surface-container-low min-w-0 rounded-2xl px-4 py-3 opacity-80">
		<!-- Long titles are cut off; hovering shows the whole title. -->
		<p class="text-on-surface truncate text-sm font-semibold" title={entry.title}>
			{entry.title}
		</p>
		<p
			class={[
				'mt-0.5 text-xs wrap-anywhere',
				entry.outcome === 'failed' ? 'text-error' : 'text-on-surface-variant'
			]}
		>
			{entry.peer}{text ? ` · ${text}` : ''} · {timeOf(entry.endedAt)}
		</p>
	</div>
{/snippet}
