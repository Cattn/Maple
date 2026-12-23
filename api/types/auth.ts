import type { AppIdentity, Scope } from './app.js';

export interface WebUser {
	kind: 'web';
	id: string;
	sessionId: string;
}

export interface AppUser {
	kind: 'app';
	id: string;
	linkId: string;
	app: AppIdentity;
	scopes: ReadonlySet<Scope>;
}

export type SessionUser = WebUser | AppUser;

declare module 'express-serve-static-core' {
	interface Request {
		user?: SessionUser;
	}
}
