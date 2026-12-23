import type { Request, RequestHandler } from 'express';
import type { Scope } from '../auth/scopes.js';
import { allows, sessionUser, type Identities } from '../auth/session.js';

export function requireSession(identities: Identities): RequestHandler {
	return (req, res, next) => {
		sessionUser(identities, req.headers).then((user) => {
			if (!user) return res.sendStatus(401);
			if (user.kind !== 'web') return res.status(403).json({ error: 'not_available_to_apps' });
			req.user = user;
			next();
		}, next);
	};
}

export function requireUser(identities: Identities, scope?: Scope): RequestHandler {
	return (req, res, next) => {
		sessionUser(identities, req.headers).then((user) => {
			if (!user) return res.sendStatus(401);
			if (scope && !allows(user, scope)) {
				return res.status(403).json({ error: 'insufficient_scope', scope });
			}
			req.user = user;
			next();
		}, next);
	};
}

export function optionalViewer(identities: Identities): RequestHandler {
	return (req, res, next) => {
		sessionUser(identities, req.headers).then((user) => {
			req.user = user && allows(user, 'listening:read') ? user : undefined;
			next();
		}, next);
	};
}

export function accountId(req: Request) {
	if (!req.user) throw new Error('Route is missing requireSession.');
	return req.user.id;
}
