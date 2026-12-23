// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		// interface Error {}
		interface Locals {
			user: import('$lib/types').User | null;
		}
		// interface PageData {}
		interface PageState {
			settingsSection?: 'app' | 'connections';
		}
		// interface Platform {}
	}
}

declare module 'svelte-lazy';

export {};
