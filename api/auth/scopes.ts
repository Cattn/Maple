export const refreshScope = 'offline_access';

export const appScopes = [
	'listening:read',
	'listening:write',
	'connect:device',
	'connect:remote',
	'transfer:receive',
	'transfer:automatic',
	'transfer:send',
	'transfer:add'
] as const;

export type Scope = (typeof appScopes)[number];

export function toScopes(value: unknown): ReadonlySet<Scope> {
	const granted: unknown = typeof value === 'string' ? JSON.parse(value) : [];
	return new Set(appScopes.filter((scope) => Array.isArray(granted) && granted.includes(scope)));
}
