import { get, writable } from 'svelte/store';
import type { ConnectCommand, ConnectState } from '#shared/types/connect.ts';
import type { OwnDevice } from '#shared/types/peer.ts';
import type { Song } from './types';

export const connectTarget = writable<string | null>(null);
export const remoteSnapshot = writable<ConnectState | null>(null);
export const knownTarget = writable<OwnDevice | null>(null);

const TARGET_KEY = 'maple.connect.target';
const TARGET_FRESH_MS = 2 * 60 * 60_000;
const INSTALLED = '(display-mode: standalone), (display-mode: minimal-ui), (display-mode: fullscreen)';

export type Timed = { state: ConnectState; at: number };
type StoredTarget = { device: OwnDevice; at: number; timed?: Timed };

function isInstalled() {
	return (
		window.matchMedia(INSTALLED).matches ||
		(navigator as Navigator & { standalone?: boolean }).standalone === true
	);
}

function withStorages(everywhere: boolean, use: (storage: Storage) => void) {
	for (const kind of ['sessionStorage', 'localStorage'] as const) {
		if (kind === 'localStorage' && !everywhere && !isInstalled()) continue;
		try {
			use(window[kind]);
		} catch {
			continue;
		}
	}
}

function parseTarget(value: string | null): StoredTarget | undefined {
	const stored = JSON.parse(value ?? 'null') as Partial<StoredTarget> | null;
	const { device, at, timed } = stored ?? {};
	if (typeof at !== 'number' || Math.abs(Date.now() - at) > TARGET_FRESH_MS) return undefined;
	if (typeof device?.id !== 'string' || typeof device.name !== 'string') return undefined;
	if (!device.capabilities?.control) return undefined;
	const usable = typeof timed?.at === 'number' && Array.isArray(timed.state?.queue) && !!timed.state.source;
	return { device, at, ...(usable ? { timed } : {}) };
}

export function readTarget(): StoredTarget | undefined {
	let found: StoredTarget | undefined;
	withStorages(false, (storage) => {
		found ??= parseTarget(storage.getItem(TARGET_KEY));
	});
	return found;
}

export function saveTarget(device: OwnDevice, timed: Timed | null) {
	const value = JSON.stringify({ device, at: Date.now(), ...(timed ? { timed } : {}) });
	withStorages(false, (storage) => storage.setItem(TARGET_KEY, value));
}

export function forgetTarget(everywhere = false) {
	withStorages(everywhere, (storage) => storage.removeItem(TARGET_KEY));
}

let sender: ((command: ConnectCommand) => void) | undefined;
let queuer: ((songs: Song[]) => Promise<boolean>) | undefined;

export function setRemoteSender(send: (command: ConnectCommand) => void) {
	sender = send;
}

export function routeRemote(command: ConnectCommand): boolean {
	if (!get(connectTarget) || !sender) return false;
	sender(command);
	return true;
}

export function setRemoteQueuer(queue: (songs: Song[]) => Promise<boolean>) {
	queuer = queue;
}

export function queueRemotely(songs: Song[]) {
	return get(connectTarget) && queuer ? queuer(songs) : undefined;
}
