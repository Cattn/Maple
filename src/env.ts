import { defineEnvVars } from '@sveltejs/kit/env';

export const variables = defineEnvVars({
	PUBLIC_API_URL: { public: true, schema: (value) => value },
	PUBLIC_PEER_SERVER: { public: true, schema: (value) => value }
});
