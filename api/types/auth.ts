import type { Scope } from '../auth/scopes.js';

export interface WebUser {
	kind: 'web';
	id: string;
	sessionId: string;
}

export interface AppUser {
	kind: 'app';
	id: string;
	linkId: string;
	clientId: string;
	scopes: ReadonlySet<Scope>;
}

export type SessionUser = WebUser | AppUser;

declare module 'express-serve-static-core' {
	interface Request {
		user?: SessionUser;
	}
}
