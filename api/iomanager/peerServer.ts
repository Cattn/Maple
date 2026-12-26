import type http from 'node:http';
import type { Express } from 'express';
import { ExpressPeerServer } from 'peer';
import { WebSocketServer } from 'ws';
import type { PeerManager } from './peers.js';

export const PEER_PATH = '/peerjs';

export function mountPeerServer(
	app: Express,
	server: http.Server,
	origins: string[],
	peers: PeerManager
) {
	let sockets: WebSocketServer | undefined;
	const peer = ExpressPeerServer(server, {
		path: '/',
		corsOptions: { origin: origins },
		createWebSocketServer: ({ path }) =>
			(sockets = new WebSocketServer({ path, noServer: true, perMessageDeflate: false }))
	});
	peer.on('error', (error) => console.error(`[PEER] Error: ${error.message}`));
	peer.on('connection', (client) => peers.peerOpened(client.getId()));
	app.use(PEER_PATH, peer);

	server.on('upgrade', (req, socket, head) => {
		const wss = sockets;
		if (!wss?.shouldHandle(req)) return;
		const origin = req.headers.origin;
		const id = new URL(req.url ?? '', 'http://peer').searchParams.get('id') ?? '';
		if ((origin && !origins.includes(origin)) || !peers.acceptsPeer(id)) {
			socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
			return;
		}
		wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
	});
}
