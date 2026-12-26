import http from 'node:http';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';
import express, { type RequestHandler } from 'express';
import rateLimit from 'express-rate-limit';
import cors from 'cors';
import { Server } from 'socket.io';
import { toNodeHandler } from 'better-auth/node';
import { clientIPHeader, type Config } from './config.js';
import type { Database } from './storage/sqlite.js';
import type { MapleServer } from './types/socket.js';
import { createAuth } from './auth/auth.js';
import { seedApps } from './auth/apps.js';
import { pruneTokens } from './auth/links.js';
import { createArtworkLinks } from './auth/artworkLinks.js';
import { createEmailSender, type SendEmail } from './auth/email.js';
import { disconnectRemovedApps } from './iomanager/apps.js';
import { disconnectSession } from './iomanager/io.js';
import { PlaybackManager } from './iomanager/playback.js';
import { setupSocket } from './iomanager/socket.js';
import { createGetRouter } from './get/get.js';
import { createManageUserRouter } from './user/manageUser.js';
import { createArtworkRouter } from './publicGet/artwork.js';
import { createPublicGetRouter } from './publicGet/get.js';
import { createAppsRouter } from './user/apps.js';
import { DiscordManager } from './user/discord.js';
import { createFriendsRouter } from './user/friends.js';
import { FriendshipManager } from './user/friendships.js';
import { OwnAppManager } from './user/ownApps.js';
import { ProfileManager } from './user/profiles.js';
import { PeerManager } from './iomanager/peers.js';
import { ConnectManager } from './iomanager/connect.js';
import { mountPeerServer } from './iomanager/peerServer.js';

const PRUNE_INTERVAL_MS = 24 * 60 * 60 * 1000;
const BLOCK_CHECK_INTERVAL_MS = 60 * 1000;
const PING_INTERVAL_MS = 10 * 1000;
const PING_TIMEOUT_MS = 5 * 1000;
const MIN_COMPRESS_BYTES = 1024;
const BROTLI_QUALITY = 4;
const COMPRESSIBLE_TYPE = /^(?:text\/(?!event-stream)|application\/(?:[\w.-]+\+)?json\b)/i;

const compressBrotli = promisify(brotliCompress);
const compressGzip = promisify(gzip);

const compressResponses: RequestHandler = (req, res, next) => {
	if (req.method === 'HEAD') return next();

	const end = res.end;
	const compressedEnd = (...args: unknown[]) => {
		res.end = end;
		const finish = () => Reflect.apply(end, res, args) as typeof res;
		const [body, charset] = args;
		if (
			res.headersSent ||
			(typeof body !== 'string' && !Buffer.isBuffer(body)) ||
			[204, 206, 304].includes(res.statusCode) ||
			res.hasHeader('Content-Encoding') ||
			!COMPRESSIBLE_TYPE.test(String(res.getHeader('Content-Type') ?? ''))
		) {
			return finish();
		}
		res.vary('Accept-Encoding');
		const encoding = req.acceptsEncodings('br') || req.acceptsEncodings('gzip');
		if (!encoding || Buffer.byteLength(body) < MIN_COMPRESS_BYTES) return finish();

		const source =
			typeof body === 'string'
				? Buffer.from(body, typeof charset === 'string' ? (charset as BufferEncoding) : 'utf8')
				: body;
		const compressing =
			encoding === 'br'
				? compressBrotli(source, {
						params: {
							[constants.BROTLI_PARAM_QUALITY]: BROTLI_QUALITY,
							[constants.BROTLI_PARAM_SIZE_HINT]: source.length
						}
					})
				: compressGzip(source);
		compressing.then(
			(compressed) => {
				if (res.headersSent) return;
				res.setHeader('Content-Encoding', encoding);
				res.setHeader('Content-Length', compressed.length);
				args[0] = compressed;
				finish();
			},
			() => finish()
		);
		return res;
	};
	res.end = compressedEnd as typeof res.end;
	next();
};

export function createMaple(
	config: Config,
	db: Database,
	sendEmail: SendEmail = createEmailSender(config.email)
) {
	const app = express();
	app.disable('x-powered-by');
	const server = http.createServer({ noDelay: true }, app);
	const corsOptions = { origin: config.corsOrigins, credentials: true };
	const io: MapleServer = new Server(server, {
		cors: corsOptions,
		pingInterval: PING_INTERVAL_MS,
		pingTimeout: PING_TIMEOUT_MS,
		perMessageDeflate: false,
		httpCompression: { threshold: 0 }
	});
	seedApps(db);
	pruneTokens(db);
	const pruning = setInterval(() => pruneTokens(db), PRUNE_INTERVAL_MS).unref();
	const blocking = setInterval(() => {
		disconnectRemovedApps(io, db);
		playback.endRevoked(db);
	}, BLOCK_CHECK_INTERVAL_MS).unref();
	server.on('close', () => {
		clearInterval(pruning);
		clearInterval(blocking);
	});
	const auth = createAuth({
		config,
		db,
		sendEmail,
		onSessionRevoked: (sessionId) => {
			disconnectSession(io, sessionId);
			playback.endRevoked(db);
			setImmediate(() => {
				disconnectSession(io, sessionId);
				playback.endRevoked(db);
			});
		},
		onLinksChanged: () => {
			disconnectRemovedApps(io, db);
			playback.endRevoked(db);
		}
	});
	const links = createArtworkLinks(config.authSecret, config.apiURL);
	const profiles = new ProfileManager(db);
	const friendships = new FriendshipManager(db, io);
	const discord = new DiscordManager(db, io, config.authSecret);
	server.once('listening', () => discord.resume());
	server.on('close', () => discord.close());
	const playback = new PlaybackManager(io, profiles, friendships, links, discord);
	const peers = new PeerManager(io, db, friendships, profiles, config.turn);
	const connect = new ConnectManager(io, db, peers);
	const ownApps = new OwnAppManager(db);
	const services = {
		db,
		io,
		auth,
		links,
		profiles,
		friendships,
		discord,
		playback,
		peers,
		connect,
		ownApps
	};
	app.set('trust proxy', config.trustedProxies);
	app.use((req, res, next) => {
		res.set('Cache-Control', 'private, no-store');
		const ip = req.ip ?? req.socket.remoteAddress;
		if (ip) req.headers[clientIPHeader] = ip;
		else delete req.headers[clientIPHeader];
		if (config.trustedProxies.length === 0) delete req.headers['x-forwarded-for'];
		next();
	});

	if (config.rateLimit) {
		app.use(rateLimit({ windowMs: 2 * 60 * 1000, limit: 5000 }));
	}
	app.use(cors(corsOptions));
	app.all('/api/auth/*', toNodeHandler(auth));
	app.use(['/get', '/user/manage', '/user/friends', '/user/apps'], (req, res, next) => {
		const origin = req.get('origin');
		if (
			!['GET', 'HEAD', 'OPTIONS'].includes(req.method) &&
			origin &&
			!config.corsOrigins.includes(origin)
		) {
			return res.status(403).json({ error: 'Untrusted origin' });
		}
		next();
	});

	app.get('/', (req, res) => {
		res.status(200).send('Hello! I is alive!');
	});

	app.use(
		['/get', '/user/manage', '/user/friends', '/user/apps', '/public/get'],
		compressResponses
	);
	app.use('/get', createGetRouter(services));
	app.use('/user/manage', createManageUserRouter(services));
	app.use('/public/get', createPublicGetRouter(services));
	app.use('/public/artwork', createArtworkRouter(services));
	app.use('/user/friends', createFriendsRouter(services));
	app.use('/user/apps', createAppsRouter(services));
	mountPeerServer(app, server, config.corsOrigins, peers);

	setupSocket(services, config.corsOrigins);

	return { app, server, io, auth, discord };
}
