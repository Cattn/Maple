import { get, writable } from 'svelte/store';
import type { ConnectCommand, ConnectState } from '$shared/types/connect';

export const connectTarget = writable<string | null>(null);
export const remoteSnapshot = writable<ConnectState | null>(null);

let sender: ((command: ConnectCommand) => void) | undefined;

export function setRemoteSender(send: (command: ConnectCommand) => void) {
	sender = send;
}

export function routeRemote(command: ConnectCommand): boolean {
	if (!get(connectTarget) || !sender) return false;
	sender(command);
	return true;
}
