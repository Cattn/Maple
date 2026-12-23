export type { Scope } from '../auth/scopes.js';

export interface AppIdentity {
	clientId: string;
	name: string;
	icon: string | null;
}
