import type { Scope } from '../auth/scopes.js';

export type { Scope };

export interface AppIdentity {
	clientId: string;
	name: string;
	icon: string | null;
}

export interface OwnApp extends AppIdentity {
	website: string | null;
	scopes: Scope[];
	users: number;
	blocked: boolean;
	createdAt: string;
	token: { createdAt: string; lastUsedAt: string | null } | null;
}
