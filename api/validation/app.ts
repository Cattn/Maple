import * as z from 'zod';
import { appScopes } from '../auth/scopes.js';

export const MAX_APPS = 10;
export const MAX_ICON_BYTES = 1024 * 1024;

function isReserved(name: string) {
	const plain = name.normalize('NFKD').toLowerCase();
	return plain.replace(/[^\p{L}\p{N}]/gu, '').startsWith('maple');
}

export const appNameSchema = z
	.string('Name your app.')
	.trim()
	.min(1, 'Name your app.')
	.max(40, 'The name must be at most 40 characters.')
	.refine((name) => !/\p{C}/u.test(name), 'The name has characters that can’t be used.')
	.refine((name) => !isReserved(name), 'Names can’t start with “Maple”.');

export const appWebsiteSchema = z
	.url({ protocol: /^https$/, hostname: z.regexes.domain, error: 'Enter a full https:// address.' })
	.max(200, 'The address must be at most 200 characters.');

export const appSchema = z.object({
	name: appNameSchema,
	website: appWebsiteSchema.nullable(),
	scopes: z.array(z.enum(appScopes)).max(appScopes.length)
});

export type AppInput = z.infer<typeof appSchema>;
