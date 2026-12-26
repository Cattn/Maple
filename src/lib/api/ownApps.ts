import { request } from '#lib/api/UserManager.ts';
import type { OwnApp } from '#shared/types/app.ts';
import type { AppInput } from '#shared/validation/app.ts';

type Result<T> = { data: T; error?: undefined } | { data?: undefined; error: string };

async function call<T>(path: string, init: RequestInit = {}): Promise<Result<T>> {
	try {
		const response = await request(`/user/apps${path}`, init);
		const body = await response.json().catch(() => ({}));
		if (response.ok) return { data: body };
		return { error: body.error || 'Something went wrong. Try again.' };
	} catch {
		return { error: 'Maple couldn’t be reached. Check your connection.' };
	}
}

function json(method: string, body: AppInput): RequestInit {
	return { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) };
}

const at = (clientId: string) => `/${encodeURIComponent(clientId)}`;

export const listOwnApps = () => call<OwnApp[]>('');

export const getOwnApp = (clientId: string) => call<OwnApp>(at(clientId));

export const createOwnApp = (input: AppInput) => call<OwnApp>('', json('POST', input));

export const updateOwnApp = (clientId: string, input: AppInput) =>
	call<OwnApp>(at(clientId), json('PUT', input));

export const deleteOwnApp = (clientId: string) => call(at(clientId), { method: 'DELETE' });

export const createToken = (clientId: string) =>
	call<{ token: string }>(`${at(clientId)}/token`, { method: 'POST' });

export const removeToken = (clientId: string) =>
	call(`${at(clientId)}/token`, { method: 'DELETE' });

export function setOwnAppIcon(clientId: string, icon: File | null) {
	if (!icon) return call(`${at(clientId)}/icon`, { method: 'DELETE' });
	const body = new FormData();
	body.append('icon', icon);
	return call(`${at(clientId)}/icon`, { method: 'PUT', body });
}
