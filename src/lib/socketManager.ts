import { browser } from '$app/environment';
import {
	accountRevision,
	friends,
	isLoggedIn,
	pendingRequests,
	SavedUser,
	socket,
	socketEnabled
} from '$lib/store';
import { io } from 'socket.io-client';
import { toast } from '$lib/toast';
import { get } from 'svelte/store';
import { loadSession } from './api/auth';
import { SERVER } from './api/server';
import { UserManager } from './api/UserManager';
import {
	accountDevices,
	incomingTransfers,
	isOver,
	isReceived,
	isSendingTo,
	watchDevices
} from './devices';
import { resetConnect, restoreTarget, resync, watchConnect } from './connect';
import { watchPlayback } from './playback';
import {
	invalidateFriends,
	invalidateRequests,
	refreshFriends,
	refreshRequests
} from './refreshFriends';
import type { MapleSocket, Profile } from './types';

const SESSION_KEY = 'maple.hasSession';
const CONNECT_TIMEOUT_MS = 5_000;
const MAX_CONNECT_TIMEOUT_MS = 20_000;
const PROBE_TIMEOUT_MS = 1_800;
const TRANSFER_PROBE_TIMEOUT_MS = 6_000;
const HIDDEN_PROBE_MS = 1_500;
const RESTART_GUARD_MS = 1_000;
const WEBSOCKET_FIRST = ['websocket', 'polling'];
const POLLING_FIRST = ['polling', 'websocket'];

let openedEarly: number | undefined;
let probing = false;
let restartedAt = 0;

function hadSession() {
	try {
		return localStorage.getItem(SESSION_KEY) === '1';
	} catch {
		return false;
	}
}

function rememberSession(valid: boolean) {
	try {
		if (valid) localStorage.setItem(SESSION_KEY, '1');
		else localStorage.removeItem(SESSION_KEY);
	} catch {
		return;
	}
}

function label(profile: Profile) {
	return (profile.name || profile.username) + ' (' + profile.username + ')';
}

async function friendship(
	data: { id: string; message: string },
	message: (friend: string) => string
) {
	console.log(data);
	invalidateFriends();
	invalidateRequests();
	await Promise.all([refreshFriends(), refreshRequests()]);
	const friend = get(friends).find((friend) => friend.id === data.id);
	if (friend) toast.success(message(label(friend)));
}

function listen(client: MapleSocket) {
	let checkedSession = false;
	client.on('connect', () => {
		checkedSession = false;
		const { engine, opts } = client.io;
		const preferWebSocket = () => {
			opts.transports = WEBSOCKET_FIRST;
		};
		client.io.timeout(CONNECT_TIMEOUT_MS);
		if (engine.transport.name === 'websocket') preferWebSocket();
		else engine.once('upgrade', preferWebSocket);
		console.log('[CLIENT] Socket connected');
	});

	client.on('connect_error', async (error) => {
		if (client.active) {
			if (error.message !== 'timeout') return;
			client.io.timeout(Math.min(Number(client.io.timeout()) * 2, MAX_CONNECT_TIMEOUT_MS));
			client.io.opts.transports = POLLING_FIRST;
			return;
		}
		if (checkedSession) return;
		checkedSession = true;
		if (!get(isLoggedIn) && /invalid session/i.test(error.message)) rememberSession(false);
		if ((await loadSession()) && get(socket) === client && !client.active) client.connect();
	});

	client.on('disconnect', async (reason) => {
		if (reason !== 'io server disconnect') return;
		if ((await loadSession()) && get(socket) === client && !client.active) client.connect();
	});

	client.on('friendRequest', async ({ id }) => {
		invalidateRequests();
		await refreshRequests();
		const friend = get(pendingRequests).incoming.find((request) => request.id === id);
		if (!friend) return;
		toast.success('Friend request from: ' + label(friend), {
			action: {
				label: 'Accept',
				onClick: () => {
					UserManager.acceptRequest(id);
				}
			}
		});
	});

	client.on('requestAccepted', (data) =>
		friendship(data, (friend) => friend + ' accepted your friend request!')
	);

	client.on('acceptedRequest', (data) =>
		friendship(data, (friend) => 'You are now friends with ' + friend + '!')
	);

	client.on('listening', (data) => {
		const ownId = get(SavedUser)?.id;
		if (ownId && data.id === ownId) return;
		invalidateFriends();
		console.log('[CLIENT] Received listening event:', data);
		friends.update((current) =>
			current.some((friend) => friend.id === data.id)
				? current.map((friend) =>
						friend.id === data.id ? { ...friend, listening: data.listening } : friend
					)
				: current
		);
	});

	client.on('friendRemoved', ({ id }) => {
		invalidateFriends();
		invalidateRequests();
		friends.update((current) => current.filter((friend) => friend.id !== id));
		pendingRequests.update(({ incoming, outgoing }) => ({
			incoming: incoming.filter((request) => request.id !== id),
			outgoing: outgoing.filter((request) => request.id !== id)
		}));
	});

	watchPlayback(client);
	watchDevices(client);
	watchConnect(client);
}

// Not exported: callers change isLoggedIn or socketEnabled instead. A function imported from
// here would go stale after a hot reload, since this module accepts its own updates.
function syncSocket() {
	if (!get(socketEnabled) || (!get(isLoggedIn) && openedEarly === undefined)) return dropSocket();
	if (get(socket)) return;
	restoreTarget();
	const client: MapleSocket = io(SERVER, {
		withCredentials: true,
		transports: WEBSOCKET_FIRST,
		tryAllTransports: true,
		reconnectionDelay: 200,
		reconnectionDelayMax: 2_000,
		randomizationFactor: 0.25,
		timeout: CONNECT_TIMEOUT_MS
	});
	listen(client);
	socket.set(client);
}

function dropSocket(keepTarget = false) {
	get(socket)?.disconnect();
	socket.set(null);
	resetConnect(keepTarget);
}

function openEarly() {
	if (get(isLoggedIn) || openedEarly !== undefined || !get(socketEnabled) || !hadSession()) return;
	const revision = accountRevision;
	openedEarly = revision;
	syncSocket();
	void loadSession().then((user) => {
		if (user || openedEarly !== revision) return;
		openedEarly = undefined;
		const signedOut = accountRevision !== revision;
		if (signedOut) rememberSession(false);
		dropSocket(!signedOut);
	});
}

function restart(client: MapleSocket) {
	restartedAt = Date.now();
	if (client.connected) client.io._close();
	client.disconnect().connect();
}

function isTransferring() {
	return (
		get(incomingTransfers).some((transfer) => !isOver(transfer) && !isReceived(transfer)) ||
		get(accountDevices).some((device) => isSendingTo(device.id))
	);
}

async function probe(client: MapleSocket) {
	if (probing) return;
	probing = true;
	let drop = () => {};
	const dropped = new Promise<boolean>((resolve) => {
		drop = () => resolve(false);
	});
	client.once('disconnect', drop);
	const patience = isTransferring() ? TRANSFER_PROBE_TIMEOUT_MS : PROBE_TIMEOUT_MS;
	const alive = await Promise.race([resync(patience), dropped]);
	client.off('disconnect', drop);
	probing = false;
	if (alive || get(socket) !== client || !client.active) return;
	if (client.connected || client.io._readyState === 'closed') restart(client);
}

function resume(stale: boolean) {
	const client = get(socket);
	if (!client) return openEarly();
	if (client.connected) {
		if (stale) void probe(client);
		return;
	}
	if (!client.active) {
		client.connect();
		return;
	}
	const attempting = client.io._readyState !== 'closed';
	if (attempting && (!stale || Date.now() - restartedAt < RESTART_GUARD_MS)) return;
	restart(client);
}

function watchForeground() {
	let hiddenAt = document.visibilityState === 'hidden' ? Date.now() : 0;
	const returned = (stale = false) => {
		if (document.visibilityState === 'hidden') return;
		const away = hiddenAt ? Date.now() - hiddenAt : 0;
		hiddenAt = 0;
		resume(stale || away >= HIDDEN_PROBE_MS);
	};
	const onVisibility = () => {
		if (document.visibilityState === 'hidden') hiddenAt = Date.now();
		else returned();
	};
	const onPageShow = (event: PageTransitionEvent) => {
		if (event.persisted) returned(true);
	};
	const onFocus = () => returned();
	const onOnline = () => resume(true);
	document.addEventListener('visibilitychange', onVisibility);
	window.addEventListener('pageshow', onPageShow);
	window.addEventListener('focus', onFocus);
	window.addEventListener('online', onOnline);
	return () => {
		document.removeEventListener('visibilitychange', onVisibility);
		window.removeEventListener('pageshow', onPageShow);
		window.removeEventListener('focus', onFocus);
		window.removeEventListener('online', onOnline);
	};
}

if (browser) {
	let wasLoggedIn = false;
	openEarly();
	const unsubscribeLogin = isLoggedIn.subscribe((loggedIn) => {
		if (loggedIn) {
			const outdated = openedEarly !== undefined && openedEarly !== accountRevision;
			openedEarly = undefined;
			if (outdated) dropSocket();
			rememberSession(true);
		} else if (wasLoggedIn) rememberSession(false);
		wasLoggedIn = loggedIn;
		syncSocket();
		if (loggedIn) {
			void refreshFriends();
			void refreshRequests();
		}
	});
	const unsubscribeEnabled = socketEnabled.subscribe(syncSocket);
	const unwatchForeground = watchForeground();
	const unsubscribe = () => {
		unsubscribeLogin();
		unsubscribeEnabled();
		unwatchForeground();
	};
	// Accept updates here (including ones to devices.ts or playback.ts) so Vite runs the
	// dispose below. Otherwise the old socket survives and keeps feeding the old modules'
	// stores, while components read the new, empty ones.
	import.meta.hot?.accept();
	import.meta.hot?.dispose(() => {
		unsubscribe();
		get(socket)?.disconnect();
		socket.set(null);
	});
}
