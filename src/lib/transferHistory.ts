import { writable } from 'svelte/store';
import { browser } from '$app/env';

// Transfers that ended, newest first, for the Transfers tab. Each device keeps its own history in
// localStorage, so it is still there after a reload. It holds only what the tab shows: the
// newest MAX_PER_SECTION cards of each section.

export type TransferOutcome =
	| 'sent'
	| 'imported'
	| 'discarded'
	| 'declined'
	| 'expired'
	| 'cancelled'
	| 'failed';
type FinishedBase = { id: string; direction: 'in' | 'out'; title: string; artist?: string };
type FinishedInfo = { size: number; peer: string; outcome: TransferOutcome; detail?: string };
type FinishedResend = { trackId?: string; targetId?: string; tracksGone?: boolean };
// A batch's files share `batch` (its ID); `batchName` is the album's or playlist's name, if it's
// one, and `batchKind` says which. One entry of a sent batch holds `batchTrackIds`, every track it
// was to send, since the tracks after one that ended the batch are never recorded.
type FinishedBatch = {
	batch?: string;
	batchName?: string;
	batchKind?: 'album' | 'playlist';
	batchTrackIds?: string[];
};
export type FinishedTransfer = FinishedBase &
	FinishedInfo &
	FinishedResend &
	FinishedBatch & { endedAt: number };

/**
 * One card: a track sent on its own, or a batch (several tracks, an album or a playlist) with
 * its tracks oldest first.
 */
export type HistoryItem =
	| { kind: 'track'; id: string; entry: FinishedTransfer }
	| { kind: 'batch'; id: string; entries: FinishedTransfer[] };
export type HistorySection = { title: string; items: HistoryItem[] };

const STORAGE_KEY = 'maple-transfer-history';
const MAX_PER_SECTION = 6;

/**
 * Each section lists the transfers that ended one of these ways. Declined covers every way the
 * track was turned away without anyone stopping a transfer under way.
 */
const SECTIONS: { title: string; outcomes: TransferOutcome[] }[] = [
	{ title: 'Completed', outcomes: ['sent', 'imported'] },
	{ title: 'Declined', outcomes: ['declined', 'expired', 'discarded'] },
	{ title: 'Canceled', outcomes: ['cancelled'] },
	{ title: 'Failed', outcomes: ['failed'] }
];

/** A batch track skipped because the library already had it, which counts as done. */
export const alreadyThere = (entry: FinishedTransfer) =>
	entry.outcome === 'discarded' && !!entry.detail?.startsWith('Already in your library');

/** A batch goes in the first section any of its tracks belongs to (Completed if any made it). */
function sectionOf(entries: FinishedTransfer[]) {
	const outcomes = entries.map((e) => (alreadyThere(e) ? 'imported' : e.outcome));
	return SECTIONS.find((s) => outcomes.some((o) => s.outcomes.includes(o)))?.title;
}

/**
 * Returns the cards newest first, and places a batch by its newest track. historySections keeps
 * the first MAX_PER_SECTION cards of each section, so this order decides which cards are dropped.
 */
function itemsOf(history: FinishedTransfer[]) {
	const list: HistoryItem[] = [];
	const batches: Record<string, FinishedTransfer[]> = {};
	for (const entry of history) {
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
}

export const entriesOf = (item: HistoryItem) =>
	item.kind === 'batch' ? item.entries : [item.entry];

export const canResend = (item: HistoryItem) => !entriesOf(item).some((e) => e.tracksGone);

export function historySections(history: FinishedTransfer[]): HistorySection[] {
	const items = itemsOf(history);
	return SECTIONS.map(({ title, outcomes }) => ({
		title,
		items: items
			.filter((item) =>
				item.kind === 'track'
					? outcomes.includes(item.entry.outcome)
					: sectionOf(item.entries) === title
			)
			.slice(0, MAX_PER_SECTION)
	})).filter((section) => section.items.length > 0);
}

/**
 * Keeps only the entries of cards that the tab shows, so that localStorage does not grow with
 * every transfer. An entry is matched by its batch ID when it has one, so a batch card keeps all
 * of its tracks or loses all of them.
 */
function prune(history: FinishedTransfer[]) {
	const shown = new Set(historySections(history).flatMap((s) => s.items.map((item) => item.id)));
	return history.filter((entry) => shown.has(entry.batch ?? entry.id));
}

function load(): FinishedTransfer[] {
	if (!browser) return [];
	try {
		const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
		return Array.isArray(stored) ? stored : [];
	} catch {
		return [];
	}
}

function save(history: FinishedTransfer[]) {
	if (!browser) return;
	try {
		if (history.length === 0) localStorage.removeItem(STORAGE_KEY);
		else localStorage.setItem(STORAGE_KEY, JSON.stringify(history));
	} catch {
		// The storage is full or blocked. The history then lasts until the page closes.
	}
}

export const transferHistory = writable<FinishedTransfer[]>(load());

if (browser) {
	// Another tab of this app changed the history. Take its copy, so that this tab's next save
	// does not overwrite that change. `key` is null when the other tab called localStorage.clear().
	window.addEventListener('storage', (event) => {
		if (event.key === STORAGE_KEY || event.key === null) transferHistory.set(load());
	});
}

export function recordTransfer(entry: FinishedTransfer) {
	transferHistory.update((list) => {
		const updated = prune([entry, ...list]);
		save(updated);
		return updated;
	});
}

export function markTracksGone(itemId: string) {
	transferHistory.update((list) => {
		const updated = list.map((entry) =>
			(entry.batch ?? entry.id) === itemId ? { ...entry, tracksGone: true } : entry
		);
		save(updated);
		return updated;
	});
}

export function clearTransferHistory() {
	save([]);
	transferHistory.set([]);
}
