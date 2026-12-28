<script lang="ts">
	import { Button } from 'm3-svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { p2pEnabled } from '#lib/store.ts';
	import SelectTracks from './SelectTracks.svelte';
	import BatchTracks, { type BatchTrackRow, type BatchTrackStatus } from './BatchTracks.svelte';
	import {
		alreadyThere,
		canResend,
		clearTransferHistory,
		historySections,
		transferHistory,
		type FinishedTransfer,
		type HistoryItem
	} from '#lib/transferHistory.ts';
	import { countTracks, resendTransfer } from '#lib/devices.ts';

	/**
	 * The Transfers tab on the Social page: the latest transfers that ended on this device, kept
	 * across reloads (see transferHistory.ts). Anything still going (offers, sending, receiving,
	 * waiting to be imported) is handled in the transfer popup (TransferDialog.svelte) and only
	 * shows up here once it's over. Select mode picks several tracks from the library to send at
	 * once.
	 */

	let selecting = $state(false);

	let sections = $derived(historySections($transferHistory));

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

	/** "to <device>" or "from <device>", in lower case so that it can follow other text. */
	function where(entry: FinishedTransfer) {
		return `${entry.direction === 'in' ? 'from' : 'to'} ${entry.peer}`;
	}

	const capitalize = (text: string) => text[0].toUpperCase() + text.slice(1);

	/**
	 * The history is kept across reloads, so an entry can be from an earlier day. The time alone
	 * is then ambiguous, so the date is added for any day but today.
	 */
	function timeOf(ms: number) {
		const ended = new Date(ms);
		const time = { hour: 'numeric', minute: '2-digit' } as const;
		if (ended.toDateString() === new Date().toDateString()) {
			return ended.toLocaleTimeString(undefined, time);
		}
		return ended.toLocaleString(undefined, { month: 'short', day: 'numeric', ...time });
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

{#snippet resendButton(item: HistoryItem)}
	{@const label = item.kind === 'batch' ? 'Send these tracks again' : 'Send this track again'}
	<button
		type="button"
		title={label}
		aria-label={label}
		onclick={() => resendTransfer(item)}
		class="text-on-surface-variant hover:bg-on-surface/10 hover:text-on-surface flex h-9 w-9 cursor-pointer items-center justify-center rounded-full border-none bg-transparent transition-colors"
	>
		<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
			<path
				fill="currentColor"
				d="M12 20q-3.35 0-5.675-2.325T4 12t2.325-5.675T12 4q1.725 0 3.3.712T18 6.75V4h2v7h-7V9h4.2q-.8-1.4-2.187-2.2T12 6Q9.5 6 7.75 7.75T6 12t1.75 4.25T12 18q1.925 0 3.475-1.1T17.65 14h2.1q-.7 2.65-2.85 4.325T12 20"
			/>
		</svg>
	</button>
{/snippet}

{#if selecting}
	<SelectTracks onclose={() => (selecting = false)} />
{:else if !$p2pEnabled}
	<div class="mt-19 flex flex-col items-center justify-center py-16 text-center">
		<div
			class="bg-surface-container text-on-surface-variant mb-4 flex h-14 w-14 items-center justify-center rounded-full"
			aria-hidden="true"
		>
			<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 24 24">
				<path fill="currentColor" d="M3 20v-6l8-2l-8-2V4l19 8z" />
			</svg>
		</div>
		<p class="text-on-surface text-lg font-bold">Transfers are off</p>
		<p class="text-on-surface-variant mt-1 max-w-xs text-sm">
			Turn on peer-to-peer transfers to send tracks to your other devices and friends.
		</p>
		<div class="mt-5">
			<Button
				variant="filled"
				onclick={() => goto(resolve('/settings'), { state: { settingsSection: 'network' } })}
			>
				Open settings
			</Button>
		</div>
	</div>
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
			Select tracks to send them to another of your devices or a friend, or open a track's menu and
			choose Send.
		</p>
		<div class="mt-5">{@render sendButton()}</div>
	</div>
{:else}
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
						{#snippet resend()}
							{@render resendButton(item)}
						{/snippet}
						{@const action = canResend(item) ? resend : undefined}
						{#if item.kind === 'batch'}
							{@const latest = item.entries[item.entries.length - 1]}
							{@const count = countTracks(item.entries.length)}
							{#snippet batchDetails()}
								{latest.batchName ? `${count} · ${where(latest)}` : capitalize(where(latest))}
								· {timeOf(latest.endedAt)}
							{/snippet}
							<div class="min-w-0 sm:col-span-2">
								<BatchTracks
									title={latest.batchName ?? count}
									details={batchDetails}
									tracks={rows(item.entries)}
									icon={latest.batchKind ?? 'tracks'}
									{action}
								/>
							</div>
						{:else}
							{@const entry = item.entry}
							<!-- No tracks are passed, so the card has no Show toggle and does not open. -->
							{#snippet trackDetails()}
								{capitalize(where(entry))} · {timeOf(entry.endedAt)}
							{/snippet}
							<div class="min-w-0">
								<BatchTracks
									title={entry.title || 'Untitled'}
									details={trackDetails}
									icon="track"
									{action}
								/>
							</div>
						{/if}
					{/each}
				</div>
			</section>
		{/each}
	</div>
{/if}
