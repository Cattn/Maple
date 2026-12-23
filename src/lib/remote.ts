import { get, writable } from 'svelte/store';
import type { ConnectCommand, ConnectState } from '$shared/types/connect';
import type { Song } from './types';

export const connectTarget = writable<string | null>(null);
export const remoteSnapshot = writable<ConnectState | null>(null);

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
