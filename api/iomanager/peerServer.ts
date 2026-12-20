import type http from 'node:http';
import type { Express } from 'express';
import { ExpressPeerServer } from 'peer';
import { WebSocketServer } from 'ws';

export const PEER_PATH = '/peerjs';

export function mountPeerServer(app: Express, server: http.Server, origins: string[]) {
	let sockets: WebSocketServer | undefined;
	const peer = ExpressPeerServer(server, {
		path: '/',
		corsOptions: { origin: origins },
		createWebSocketServer: ({ path }) => (sockets = new WebSocketServer({ path, noServer: true }))
	});
	peer.on('error', (error) => console.error(`[PEER] Error: ${error.message}`));
	app.use(PEER_PATH, peer);

	server.on('upgrade', (req, socket, head) => {
		const wss = sockets;
		if (!wss?.shouldHandle(req)) return;
		const origin = req.headers.origin;
		if (origin && !origins.includes(origin)) {
			socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
			return;
		}
		wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
	});
}
