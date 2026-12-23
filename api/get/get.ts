import express from 'express';
import { allows } from '../auth/session.js';
import { accountId, requireUser } from '../middleware/session.js';
import { serverError } from '../middleware/serverError.js';
import type { Services } from '../types/services.js';

export function createGetRouter({ auth, db, profiles, playback }: Services) {
	const router = express.Router();

	router.use(requireUser({ auth, db }));

	router.get('/me', (req, res) => {
		const id = accountId(req);
		const profile = profiles.own(id);
		const record = profiles.byId(id);
		if (!profile || !record) return res.status(404).json({ error: 'User not found' });
		if (!req.user || !allows(req.user, 'listening:read')) {
			const { username, name, pfp } = profile;
			return res.status(200).json({ id: profile.id, username, name, pfp });
		}
		return res.status(200).json({ ...profile, listening: playback.listening(record) });
	});

	router.use(serverError('Error fetching user'));

	return router;
}
