import { DEVICE_CODE_GRANT_TYPE } from '@better-auth/oauth-provider';
import { refreshScope, type Scope } from './scopes.js';

export function clientColumns({
	clientId,
	name,
	scopes
}: {
	clientId: string;
	name: string;
	scopes: Scope[];
}) {
	return [
		clientId,
		clientId,
		name,
		JSON.stringify([refreshScope, ...scopes]),
		JSON.stringify([DEVICE_CODE_GRANT_TYPE, 'refresh_token']),
		'[]',
		'none',
		'native'
	];
}
