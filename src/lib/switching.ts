import { browser } from '$app/env';
import { get } from 'svelte/store';
import { toast } from '#lib/toast.ts';
import type { ConnectCommand, ContinueResult, ContinueSnapshot } from '#shared/types/connect.ts';
import type { ConnectTrack } from '#shared/types/connect.ts';
import type { Song } from './types';
import {
	accountDevices,
	countTracks,
	expectOfferFrom,
	isSendingTo,
	selfId,
	sendSongsTo
} from './devices';
import { setRemoteQueuer } from './remotePlayer';
import type { OwnDevice } from '#shared/types/peer.ts';
import {
	commandDevice,
	connectTarget,
	continueFromSnapshot,
	expectContext,
	isLocalPlaying,
	localSnapshot,
	matchTracks,
	positionOf,
	queryDevice,
	remoteContext,
	resync,
	setTarget,
	targetDevice,
	timedState,
	trackOf,
	supports
} from './connect';
import { OPFS } from './opfs';
import { localPlayer } from './player';
import { activeSong, audioPlayer, p2pEnabled, switchMode, switchToasts } from './store';
import UserSettings from './preferences/usersettings';
import { Settings } from './preferences/fetch';

type Place = string | null;

const KEEP_TAPS_KEY = 'maple.connect.keepTaps';
const ASKED_ALWAYS_KEY = 'maple.connect.askedAlways';
const SEND_POLL_MS = 2_000;
const SEND_WAIT_MS = 120_000;
const DECIDE_MS = 12_000;
const MAX_ENQUEUE = 300;
const QUEUE_POLL_MS = 1_000;
const QUEUE_GRACE_POLLS = 3;
const RESUMED_MS = 3_000;
const ALIVE_TIMEOUT_MS = 2_000;

const preferences = new Settings('preferences');

let lastListed: OwnDevice[] = [];
let resumedAt = 0;

if (browser) {
	const unsubscribe = accountDevices.subscribe((all) => {
		if (all.length) lastListed = all;
	});
	const onVisibility = () => {
		if (document.visibilityState === 'visible') resumedAt = Date.now();
	};
	document.addEventListener('visibilitychange', onVisibility);
	import.meta.hot?.dispose(() => {
		unsubscribe();
		document.removeEventListener('visibilitychange', onVisibility);
	});
}

async function settleSocket() {
	if (Date.now() - resumedAt < RESUMED_MS) await resync(ALIVE_TIMEOUT_MS);
}

function deviceOf(id: string) {
	const all = get(accountDevices);
	const matches = (device: OwnDevice) => device.id === id;
	const listed = all.find(matches);
	if (listed) return listed;
	const target = get(targetDevice);
	if (target?.id === id) return target;
	return all.length ? undefined : lastListed.find(matches);
}

function nameOf(place: Place) {
	if (!place) return 'this device';
	return deviceOf(place)?.name ?? 'the other device';
}

function isPlaying(place: Place) {
	return place ? !!timedState(place)?.state.playing : isLocalPlaying();
}

async function snapshotOf(place: Place) {
	return place ? remoteContext(place) : localSnapshot();
}

async function pause(place: Place) {
	if (!place) {
		if (isLocalPlaying()) localPlayer.togglePlay();
		return;
	}
	await commandDevice(place, { type: 'pause' });
}

async function resume(place: Place) {
	if (!place) {
		if (!isLocalPlaying() && get(audioPlayer).audio?.src) localPlayer.togglePlay();
		return;
	}
	await commandDevice(place, { type: 'play' });
}

async function continueOn(
	place: Place,
	snapshot: ContinueSnapshot,
	replace = false,
	exact = false
): Promise<ContinueResult | null> {
	if (!place) {
		try {
			return await continueFromSnapshot(snapshot, replace, exact);
		} catch {
			toast.error("Couldn't continue on this device");
			return null;
		}
	}
	const reply = await commandDevice(place, { type: 'continue', snapshot, replace, exact });
	if (!reply?.ok) return null;
	return reply.result ?? { matched: false, missing: 0 };
}

function savePreference(key: 'switchMode' | 'switchToasts', value: string | boolean) {
	preferences.set(key, value);
	if (key === 'switchMode') {
		UserSettings.preferences.switchMode = value as 'continue' | 'control';
		switchMode.set(value as 'continue' | 'control');
	} else {
		UserSettings.preferences.switchToasts = value as boolean;
		switchToasts.set(value as boolean);
	}
}

type Action = { label: string; onClick: () => void; quiet?: boolean };

let toastCount = 0;

function notify(
	title: string,
	options: { description?: string; actions?: Action[]; duration?: number; onClose?: () => void } = {}
) {
	return toast(title, {
		id: `connect-switch-${++toastCount}`,
		duration: options.duration ?? 6_000,
		description: options.description,
		actions: options.actions ?? [],
		onDismiss: options.onClose,
		onAutoClose: options.onClose
	});
}

const dontShowAgain: Action = {
	label: "Don't show again",
	quiet: true,
	onClick: () => savePreference('switchToasts', false)
};

function keptPlaying() {
	const taps = Number(localStorage.getItem(KEEP_TAPS_KEY) ?? 0) + 1;
	localStorage.setItem(KEEP_TAPS_KEY, String(taps));
	if (taps < 2 || localStorage.getItem(ASKED_ALWAYS_KEY)) return;
	localStorage.setItem(ASKED_ALWAYS_KEY, '1');
	notify('Always keep both playing when you switch devices?', {
		duration: DECIDE_MS,
		actions: [
			{ label: 'Not now', quiet: true, onClick: () => {} },
			{ label: 'Always', onClick: () => savePreference('switchMode', 'control') }
		]
	});
}

function playBothLabel(place: Place) {
	return place ? `Keep playing on ${nameOf(place)}` : 'Keep playing here';
}

function resumeLabel(place: Place) {
	return place ? `Resume on ${nameOf(place)}` : 'Resume here';
}

function playBoth(from: Place): Action {
	return {
		label: playBothLabel(from),
		onClick: () => {
			void resume(from);
			keptPlaying();
		}
	};
}

const COLLECTION_LIMIT = 500;
const GAP_TIMEOUT_MS = 4_000;

type Gap = {
	count: number;
	label: string;
	send: (context: ContinueSnapshot | null) => Promise<boolean>;
	remaining: () => Promise<number>;
};

const ARRIVAL_POLL_MS = 2_500;
const ARRIVAL_WAIT_MS = 5 * 60_000;

function normalized(text: string) {
	return text.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function sameSong(a: ConnectTrack, b: ConnectTrack) {
	return normalized(a.title) === normalized(b.title) && normalized(a.artist) === normalized(b.artist);
}

async function remoteCollectionTracks(deviceId: string, kind: 'album' | 'playlist', id: string) {
	const tracks: ConnectTrack[] = [];
	while (tracks.length < COLLECTION_LIMIT) {
		const page = await queryDevice(deviceId, { type: 'collection', kind, id, offset: tracks.length, limit: 200 });
		if (page.type !== 'collection') break;
		tracks.push(...page.tracks);
		if (!page.tracks.length || tracks.length >= page.total) break;
	}
	return tracks.slice(0, COLLECTION_LIMIT);
}

async function localCollectionSongs(kind: 'album' | 'playlist', id: string) {
	const collection = kind === 'album' ? await OPFS.get().album(id) : await OPFS.get().playlist(id);
	if (!collection) return [];
	const byId = new Map((await OPFS.get().tracks()).map((song) => [song.id, song]));
	return (collection.tracks ?? [])
		.map((trackId) => byId.get(trackId))
		.filter((song): song is Song => !!song)
		.slice(0, COLLECTION_LIMIT);
}

async function collectionGap(from: Place, to: Place, snapshot: ContinueSnapshot): Promise<Gap | null> {
	const { type, id, label } = snapshot.source;
	if ((type !== 'album' && type !== 'playlist') || !id || sendBlocker(from, to)) return null;
	const kind = type;
	const self = get(selfId);
	const name = label || (kind === 'album' ? 'this album' : 'this playlist');
	if (!from && to) {
		const songs = await localCollectionSongs(kind, id);
		if (!songs.length) return null;
		const reply = await queryDevice(to, { type: 'match', tracks: songs.map((song) => trackOf(song)) });
		if (reply.type !== 'match' || !reply.missing.length) return null;
		const missing = reply.missing.map((index) => songs[index]).filter(Boolean);
		const tracks = missing.map((song) => trackOf(song));
		return {
			count: missing.length,
			label: name,
			send: async (context) => {
				const expect = { type: 'expectFrom' as const, deviceId: self, ...(context ? { context } : {}) };
				if (!(await expectOn(to, expect))) return false;
				const sent = await sendSongsTo(to, missing, { kind, id });
				if (!sent.ok) toast.error(sent.error);
				return sent.ok;
			},
			remaining: async () => {
				const check = await queryDevice(to, { type: 'match', tracks });
				return check.type === 'match' ? check.missing.length : tracks.length;
			}
		};
	}
	if (from && !to) {
		const tracks = await remoteCollectionTracks(from, kind, id);
		const found = await matchTracks(tracks);
		const absent = tracks.filter((_, index) => !found[index]);
		if (!absent.length) return null;
		return {
			count: absent.length,
			label: name,
			send: async (context) => {
				expectOfferFrom(from);
				if (context) expectContext(context);
				return !!(await commandDevice(from, {
					type: 'sendTracks',
					trackIds: absent.map((track) => track.id),
					targetDeviceId: self,
					collection: { kind, id }
				}));
			},
			remaining: async () => (await matchTracks(absent)).filter((song) => !song).length
		};
	}
	return null;
}

function withTimeout<T>(work: Promise<T>, ms: number) {
	return Promise.race([work, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]).catch(
		() => null
	);
}

function nowPlayingOn(place: Place): { track: ConnectTrack; position: number; playing: boolean } | null {
	if (!place) {
		const own = localSnapshot();
		return own && { track: own.current, position: own.position, playing: own.playing };
	}
	const timed = timedState(place);
	if (!timed?.state.track) return null;
	return { track: timed.state.track, position: positionOf(timed), playing: timed.state.playing };
}

function around(context: ContinueSnapshot, now: { track: ConnectTrack; position: number; playing: boolean }) {
	const all = [...(context.before ?? []), context.current, ...context.queue];
	const index = all.findIndex((track) => sameSong(track, now.track));
	if (index < 0) return null;
	return {
		...context,
		before: all.slice(Math.max(0, index - 300), index),
		current: all[index],
		queue: all.slice(index + 1, index + 301),
		position: now.position,
		playing: now.playing
	};
}

async function contextFor(from: Place, to: Place) {
	const context = await snapshotOf(from);
	const now = nowPlayingOn(to);
	return context && now ? around(context, now) : null;
}

async function sendGap(from: Place, to: Place, gap: Gap) {
	if (!(await gap.send(await contextFor(from, to)))) return;
	const until = Date.now() + ARRIVAL_WAIT_MS;
	let left = gap.count;
	while (Date.now() < until) {
		await new Promise((resolve) => setTimeout(resolve, ARRIVAL_POLL_MS));
		if (get(connectTarget) !== to) return;
		left = await gap.remaining().catch(() => left);
		if (!left) break;
	}
	if (left && left < gap.count) {
		toast.error(`${left} ${left === 1 ? 'song' : 'songs'} from “${gap.label}” didn’t arrive`);
	}
}

async function finishMove(from: Place, to: Place, result: ContinueResult, snapshot: ContinueSnapshot) {
	const { missing } = result;
	setTarget(to);
	void pause(from);
	const showSwitch = get(switchToasts);
	const { missingOnSwitch } = UserSettings.preferences;
	const gap =
		missingOnSwitch === 'never'
			? null
			: await withTimeout(collectionGap(from, to, snapshot), GAP_TIMEOUT_MS);
	if (gap && missingOnSwitch === 'send') void sendGap(from, to, gap);
	else if (gap) {
		const songs = `${gap.count} ${gap.count === 1 ? 'song' : 'songs'}`;
		const where = `${songs} from “${gap.label}” ${gap.count === 1 ? 'isn’t' : 'aren’t'} on ${nameOf(to)} yet`;
		const send: Action = { label: `Send ${gap.count === 1 ? 'it' : 'them'}`, onClick: () => void sendGap(from, to, gap) };
		if (showSwitch) {
			notify(`Continued on ${nameOf(to)}`, {
				description: where,
				duration: DECIDE_MS,
				actions: [{ ...playBoth(from), quiet: true }, send]
			});
		} else {
			notify(where, { duration: DECIDE_MS, actions: [{ label: 'Not now', quiet: true, onClick: () => {} }, send] });
		}
		return;
	}
	if (!showSwitch) return;
	if (result.rebuilt) {
		const what = snapshot.source.type === 'artist' ? `${snapshot.source.label ?? 'this artist'}` : 'its library';
		notify(`Continued on ${nameOf(to)}`, {
			description: `Playing from ${to ? `${nameOf(to)}’s` : 'this device’s'} ${snapshot.source.type === 'artist' ? `songs by ${what}` : 'library'}`,
			actions: [
				{
					label: 'Keep the same queue',
					quiet: true,
					onClick: () => {
						void (async () => {
							const fresh = (await snapshotOf(from)) ?? snapshot;
							const now = nowPlayingOn(to);
							const target = now ? (around(fresh, now) ?? fresh) : fresh;
							await continueOn(to, target, true, true);
						})();
					}
				},
				playBoth(from)
			]
		});
		return;
	}
	const skipped = missing ? `${missing} ${missing === 1 ? 'song isn’t' : 'songs aren’t'} on ${nameOf(to)}, skipped` : undefined;
	notify(`Continued on ${nameOf(to)}`, {
		description: skipped,
		actions: [dontShowAgain, playBoth(from)]
	});
}

let justControlling: Place = null;

function controlOnly(from: Place, to: Place) {
	setTarget(to);
	void pause(from);
	if (!get(switchToasts)) return;
	const paused = from ? `Paused ${nameOf(from)}` : 'Paused here';
	const now = to ? `Now controlling ${nameOf(to)}` : 'Now controlling this device';
	notify(`${paused}. ${now}`, {
		actions: [
			dontShowAgain,
			{
				label: resumeLabel(from),
				onClick: () => {
					void resume(from);
					keptPlaying();
				}
			}
		]
	});
}

function sendBlocker(from: Place, to: Place) {
	if (!from === !to) return 'Songs can only be sent to or from this device.';
	if (!get(p2pEnabled)) return 'Turn on peer-to-peer transfers in Settings to send it.';
	if (from && !deviceOf(from)?.capabilities?.receive) return `${nameOf(from)} can’t send songs right now.`;
	if (to && !deviceOf(to)?.capabilities?.receive) return `${nameOf(to)} can’t receive songs right now.`;
	return undefined;
}

let sending: symbol | null = null;

async function sendAndContinue(from: Place, to: Place, snapshot: ContinueSnapshot) {
	const run = Symbol();
	sending = run;
	const self = get(selfId);
	if (!from && to) {
		const song = get(activeSong);
		const expected = await expectOn(to, { type: 'expectFrom', deviceId: self });
		if (!expected) return;
		const sent = await sendSongsTo(to, [song]);
		if (!sent.ok) return void toast.error(sent.error);
	} else if (from && !to) {
		expectOfferFrom(from);
		const sent = await commandDevice(from, {
			type: 'sendTracks',
			trackIds: [snapshot.current.id],
			targetDeviceId: self
		});
		if (!sent) return;
	} else return;
	const until = Date.now() + SEND_WAIT_MS;
	while (sending === run && Date.now() < until) {
		await new Promise((resolve) => setTimeout(resolve, SEND_POLL_MS));
		if (sending !== run || get(connectTarget) !== from) return;
		const fresh = (await snapshotOf(from)) ?? snapshot;
		const result = await continueOn(to, fresh);
		if (result?.matched) {
			sending = null;
			return finishMove(from, to, result, fresh);
		}
		if (!result) return;
	}
	if (sending === run) toast.error(`Couldn't continue on ${nameOf(to)}`, { description: 'The song didn’t arrive in time.' });
}

function askMissing(from: Place, to: Place, snapshot: ContinueSnapshot) {
	const blocker = sendBlocker(from, to);
	const sendable = !blocker;
	const { missingOnSwitch } = UserSettings.preferences;
	if (missingOnSwitch === 'never') return controlOnly(from, to);
	if (missingOnSwitch === 'send' && sendable) return void sendAndContinue(from, to, snapshot);
	let settled = false;
	const settle = (choice: () => void) => {
		if (settled) return;
		settled = true;
		choice();
	};
	notify(`${to ? nameOf(to) : 'This device'} doesn’t have “${snapshot.current.title}”`, {
		description: blocker,
		duration: DECIDE_MS,
		actions: [
			{
				label: 'Control only',
				quiet: sendable,
				onClick: () =>
					settle(() => {
						controlOnly(from, to);
						justControlling = to;
					})
			},
			...(sendable
				? [{ label: 'Send it', onClick: () => settle(() => void sendAndContinue(from, to, snapshot)) }]
				: [])
		]
	});
}

async function expectOn(to: string, command: Extract<ConnectCommand, { type: 'expectFrom' }>) {
	const device = deviceOf(to);
	return (device && !supports(device, 'expectFrom')) || !!(await commandDevice(to, command));
}

function canContinue(place: Place) {
	const device = place && deviceOf(place);
	return !device || supports(device, 'continue');
}

export async function switchDevice(to: Place) {
	const from = get(connectTarget);
	if (to === from) return;
	sending = null;
	justControlling = null;
	if (!canContinue(from) || !canContinue(to)) return setTarget(to);
	if (get(switchMode) === 'control' || !isPlaying(from)) return setTarget(to);
	await settleSocket();
	const snapshot = await snapshotOf(from);
	if (!snapshot) return setTarget(to);
	const result = await continueOn(to, snapshot);
	if (!result) return;
	if (result.matched) return finishMove(from, to, result, snapshot);
	askMissing(from, to, snapshot);
}

async function enqueueOn(to: string, tracks: ConnectTrack[]) {
	const reply = await commandDevice(to, { type: 'enqueue', tracks });
	return reply?.ok ? (reply.result?.missing ?? 0) : null;
}

async function absentOn(to: string, tracks: ConnectTrack[]) {
	const reply = await queryDevice(to, { type: 'match', tracks });
	return reply.type === 'match' ? reply.missing : [];
}

async function sendAndEnqueue(to: string, songs: Song[], absent: number[]) {
	let pending = songs.map((song) => trackOf(song));
	let missing = 0;
	const sent =
		(await expectOn(to, { type: 'expectFrom', deviceId: get(selfId) })) &&
		(await sendSongsTo(to, absent.map((index) => songs[index])));
	if (sent && !sent.ok) toast.error(sent.error);
	let polls = sent && sent.ok ? QUEUE_GRACE_POLLS : 0;
	const until = Date.now() + ARRIVAL_WAIT_MS;
	while (pending.length && polls > 0 && Date.now() < until) {
		if (!isSendingTo(to)) polls--;
		await new Promise((resolve) => setTimeout(resolve, QUEUE_POLL_MS));
		const [ready = pending.length] = await absentOn(to, pending).catch(() => [0]);
		if (!ready) continue;
		const left = await enqueueOn(to, pending.slice(0, ready));
		if (left === null) return null;
		missing += left;
		pending = pending.slice(ready);
	}
	if (!pending.length) return missing;
	const left = await enqueueOn(to, pending);
	return left === null ? null : missing + left;
}

function askToSend(device: OwnDevice, songs: Song[]) {
	return new Promise<boolean>((resolve) => {
		const what = songs.length === 1 ? `“${songs[0].title}”` : countTracks(songs.length);
		notify(`${device.name} doesn’t have ${what}`, {
			duration: DECIDE_MS,
			onClose: () => resolve(false),
			actions: [
				{ label: 'Skip', quiet: true, onClick: () => resolve(false) },
				{ label: songs.length === 1 ? 'Send it' : 'Send them', onClick: () => resolve(true) }
			]
		});
	});
}

async function queueOn(device: OwnDevice, songs: Song[], transfer: boolean) {
	if (!supports(device, 'enqueue')) {
		toast.error(`${device.name} can't add songs to its queue.`);
		return false;
	}
	let missing = 0;
	for (let at = 0; at < songs.length; at += MAX_ENQUEUE) {
		const part = songs.slice(at, at + MAX_ENQUEUE);
		const tracks = part.map((song) => trackOf(song));
		const absent =
			transfer && !device.app && !sendBlocker(null, device.id)
				? await absentOn(device.id, tracks).catch(() => [])
				: [];
		const send =
			absent.length > 0 &&
			(UserSettings.preferences.missingInQueue === 'send' ||
				(await askToSend(device, absent.map((index) => part[index]))));
		const left = send
			? await sendAndEnqueue(device.id, part, absent)
			: await enqueueOn(device.id, tracks);
		if (left === null) return false;
		missing += left;
	}
	if (!missing) return true;
	const skipped = `${countTracks(missing)} ${missing === 1 ? 'isn’t' : 'aren’t'} on it, skipped`;
	if (missing >= songs.length) toast.error(`${device.name} doesn’t have ${missing === 1 ? 'that song' : 'those songs'}`);
	else toast(`Added ${countTracks(songs.length - missing)} to ${device.name}`, { description: skipped });
	return false;
}

let queueing: Promise<unknown> = Promise.resolve();

setRemoteQueuer((songs) => {
	const to = get(connectTarget);
	const device = to ? deviceOf(to) : undefined;
	if (!device) {
		toast.error("The other device isn't connected.");
		return Promise.resolve(false);
	}
	const transfer =
		get(switchMode) === 'continue' &&
		justControlling !== to &&
		UserSettings.preferences.missingInQueue !== 'never';
	const added = queueing.then(settleSocket).then(() => queueOn(device, songs, transfer));
	queueing = added.catch(() => {});
	return added;
});
