import type { IncomingHttpHeaders } from 'node:http';
import { fromNodeHeaders } from 'better-auth/node';
import type { Database } from '../storage/sqlite.js';
import type { SessionUser, WebUser } from '../types/auth.js';
import type { Services } from '../types/services.js';
import { appUser, linkExpiry } from './links.js';
import type { Scope } from './scopes.js';

export type Identities = Pick<Services, 'auth' | 'db'>;

export async function sessionUser(
	{ auth, db }: Identities,
	headers: IncomingHttpHeaders
): Promise<SessionUser | undefined> {
	const token = headers.authorization?.match(/^Bearer +(\S+)$/i)?.[1];
	if (token) return appUser(db, token);
	const session = await auth.api.getSession({
		headers: fromNodeHeaders(headers),
		query: { disableRefresh: true }
	});
	if (!session?.user.emailVerified) return undefined;
	return { kind: 'web', id: session.user.id, sessionId: session.session.id };
}

export function allows(user: SessionUser, scope: Scope) {
	return user.kind === 'web' || user.scopes.has(scope);
}

export function sameLogin(a: SessionUser, b: SessionUser) {
	if (a.kind === 'web') return b.kind === 'web' && a.sessionId === b.sessionId;
	return b.kind === 'app' && a.linkId === b.linkId;
}

function sessionExpiry(db: Database, user: WebUser) {
	const row = db.all(
		'SELECT auth_session."expiresAt" FROM auth_session ' +
			'JOIN auth_user ON auth_user.id = auth_session."userId" ' +
			'WHERE auth_session.id = ? AND auth_session."userId" = ? AND auth_user."emailVerified" = 1',
		[user.sessionId, user.id]
	)[0];
	return Date.parse(String(row?.expiresAt));
}

export function activeSession(db: Database, user: SessionUser) {
	const expiresAt = user.kind === 'web' ? sessionExpiry(db, user) : linkExpiry(db, user);
	return expiresAt > Date.now() ? expiresAt : undefined;
}
