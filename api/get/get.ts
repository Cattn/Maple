import express from 'express';
import { allows } from '../auth/session.js';
import { accountId, requireUser } from '../middleware/session.js';
import { serverError } from '../middleware/serverError.js';
import type { Services } from '../types/services.js';

export function createGetRouter({ auth, db, profiles, playback }: Services) {
	const router = express.Router();

	router.use(requireUser({ auth, db }));

	router.get('/me', (req, res) => {
		const own = profiles.ownWithListening(
			accountId(req),
			req.query.pfp === 'hash' ? 'hash' : 'image'
		);
		if (!own) return res.status(404).json({ error: 'User not found' });
		const { profile, record } = own;
		if (!req.user || !allows(req.user, 'listening:read')) {
			const { username, name, pfp } = profile;
			return res.status(200).json({ id: profile.id, username, name, pfp });
		}
		return res.status(200).json({ ...profile, listening: playback.listening(record) });
	});

	router.use(serverError('Error fetching user'));

	return router;
}
