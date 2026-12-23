import express, { type ErrorRequestHandler } from 'express';
import multer from 'multer';
import { disconnectApp, disconnectRemovedApps } from '../iomanager/apps.js';
import { accountId, requireSession } from '../middleware/session.js';
import { serverError } from '../middleware/serverError.js';
import type { Services } from '../types/services.js';
import { firstIssue } from '../validation/account.js';
import { appSchema, MAX_APPS, MAX_ICON_BYTES } from '../validation/app.js';
import { imageFormat } from '../validation/image.js';

const upload = multer({
	storage: multer.memoryStorage(),
	limits: { fileSize: MAX_ICON_BYTES, files: 1 }
});

const uploadError: ErrorRequestHandler = (error: unknown, req, res, next) => {
	if (!(error instanceof multer.MulterError)) return next(error);
	if (error.code === 'LIMIT_FILE_SIZE') {
		return res.status(413).json({ error: 'The icon must be at most 1 MB.' });
	}
	return res.status(400).json({ error: error.message });
};

export function createAppsRouter({ io, auth, db, ownApps }: Services) {
	const router = express.Router();
	const missing = { error: 'App not found.' };

	router.use(requireSession({ auth, db }));
	router.use(express.json());

	router.get('/', (req, res) => res.status(200).json(ownApps.list(accountId(req))));

	router.post('/', (req, res) => {
		const input = appSchema.safeParse(req.body);
		if (!input.success) return res.status(400).json({ error: firstIssue(input) });
		const app = ownApps.create(accountId(req), input.data);
		if (!app) return res.status(409).json({ error: `You can have up to ${MAX_APPS} apps.` });
		return res.status(201).json(app);
	});

	router.get('/:clientId', (req, res) => {
		const app = ownApps.get(accountId(req), req.params.clientId);
		return app ? res.status(200).json(app) : res.status(404).json(missing);
	});

	router.put('/:clientId', (req, res) => {
		const input = appSchema.safeParse(req.body);
		if (!input.success) return res.status(400).json({ error: firstIssue(input) });
		const updated = ownApps.update(accountId(req), req.params.clientId, input.data);
		if (!updated) return res.status(404).json(missing);
		if (updated.narrowed) disconnectApp(io, req.params.clientId);
		return res.status(200).json(updated.app);
	});

	router.delete('/:clientId', (req, res) => {
		if (!ownApps.remove(accountId(req), req.params.clientId)) return res.status(404).json(missing);
		disconnectRemovedApps(io, db);
		return res.status(200).json({ message: 'App deleted.' });
	});

	router.post('/:clientId/token', (req, res) => {
		const token = ownApps.createToken(accountId(req), req.params.clientId);
		if (!token) return res.status(404).json(missing);
		disconnectRemovedApps(io, db);
		return res.status(201).json({ token });
	});

	router.delete('/:clientId/token', (req, res) => {
		if (!ownApps.removeToken(accountId(req), req.params.clientId)) {
			return res.status(404).json({ error: 'That token no longer exists.' });
		}
		disconnectRemovedApps(io, db);
		return res.status(200).json({ message: 'Token removed.' });
	});

	router.put('/:clientId/icon', upload.single('icon'), (req, res) => {
		const format = req.file && imageFormat(req.file.buffer);
		if (!req.file || !format || format.type === 'image/gif') {
			return res.status(400).json({ error: 'Upload a JPG or PNG image.' });
		}
		if (!ownApps.setIcon(accountId(req), req.params.clientId ?? '', req.file.buffer)) {
			return res.status(404).json(missing);
		}
		return res.status(200).json({ message: 'Icon updated.' });
	});

	router.delete('/:clientId/icon', (req, res) => {
		if (!ownApps.setIcon(accountId(req), req.params.clientId, null)) {
			return res.status(404).json(missing);
		}
		return res.status(200).json({ message: 'Icon removed.' });
	});

	router.use(uploadError);
	router.use(serverError('Error updating app'));

	return router;
}
