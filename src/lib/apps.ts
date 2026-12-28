import type { AppIdentity, Scope } from '#shared/types/app.ts';
import { authClient } from '#lib/api/auth.ts';

type ApiError = { code?: string; message?: string };

export interface AppDetails extends AppIdentity {
	website: string | null;
	owner: string | null;
	verified: boolean;
}

export interface LinkedApp extends AppIdentity {
	id: string;
	website: string | null;
	personal: boolean;
	scopes: Scope[];
	createdAt: string;
	lastUsedAt: string | null;
}

export interface Permission {
	title: string;
	detail?: string;
}

export const IDENTITY: Permission = {
	title: 'Know who you are on Maple',
	detail: 'Your username, display name and profile picture'
};

export const SCOPES: Record<Scope, Permission> = {
	'listening:read': { title: 'See what you’re listening to' },
	'listening:write': {
		title: 'Share what you’re listening to',
		detail:
			'The songs you play in this app show to your friends, and on Discord if you connected it'
	},
	'connect:device': { title: 'Appear in Maple Connect' },
	'connect:remote': { title: 'See and control your Maple devices' },
	'transfer:receive': {
		title: 'Receive songs from you',
		detail: 'It can also ask for songs, and you choose whether to send them'
	},
	'transfer:automatic': {
		title: 'Automatically receive songs you play',
		detail: 'Only the ones you play on this app'
	},
	'transfer:send': { title: 'Send songs to you' },
	'transfer:add': { title: 'Automatically add songs to your library' }
};

export function day(value: string) {
	const date = new Date(value);
	if (date.toDateString() === new Date().toDateString()) return 'today';
	return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function lastUsed(value: string | null) {
	return value ? `Last used ${day(value)}` : 'Not used yet';
}

export function people(count: number) {
	return count === 1 ? '1 person' : `${count} people`;
}

export function linkedBy(count: number) {
	return count ? `Linked by ${people(count)}` : 'Not linked by anyone yet';
}

export function toScopes(value: string | undefined) {
	const requested = (value ?? '').split(' ');
	return (Object.keys(SCOPES) as Scope[]).filter((scope) => requested.includes(scope));
}

export function appDetails(clientId: string) {
	return authClient.$fetch<AppDetails, ApiError>('/linked-apps/details', {
		method: 'GET',
		query: { client_id: clientId }
	});
}

export function listLinkedApps() {
	return authClient.$fetch<LinkedApp[], ApiError>('/linked-apps', { method: 'GET' });
}

export function removeLinkedApp(id: string) {
	return authClient.$fetch<{ status: boolean }, ApiError>('/linked-apps/remove', {
		method: 'POST',
		body: { id }
	});
}
