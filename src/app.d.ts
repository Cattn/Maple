// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		// interface Error {}
		interface Locals {
			user: import('#lib/types/index.ts').User | null;
		}
		// interface PageData {}
		interface PageState {
			settingsSection?: 'connections' | 'network';
		}
		// interface Platform {}
	}
}

declare module 'svelte-lazy';

export {};
