import type { Scope } from '../auth/scopes.js';
import type { MapleServer } from '../types/socket.js';

export function accountRoom(id: string) {
	return `account:${id}`;
}

export function appsRoom(id: string) {
	return `apps:${id}`;
}

export function scopeRoom(id: string, scope: Scope) {
	return `apps:${id}:${scope}`;
}

export function audience(id: string, scope: Scope) {
	return [accountRoom(id), scopeRoom(id, scope)];
}

export function sessionRoom(sessionId: string) {
	return `session:${sessionId}`;
}

export function disconnectAccount(io: MapleServer, id: string) {
	io.in([accountRoom(id), appsRoom(id)]).disconnectSockets(true);
}

export function disconnectSession(io: MapleServer, sessionId: string) {
	io.in(sessionRoom(sessionId)).disconnectSockets(true);
}
