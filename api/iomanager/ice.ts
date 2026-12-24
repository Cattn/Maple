import { createHmac } from 'node:crypto';
import type { TurnConfig } from '../config.js';
import type { IceServer } from '../types/peer.js';

const STUN_SERVER: IceServer = {
	urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478']
};

/**
 * The ICE servers for one side of an accepted transfer, with TURN credentials that expire.
 *
 * These follow the TURN REST API scheme (draft-uberti-behave-turn-rest), which coturn calls
 * `use-auth-secret`: the username starts with its expiry and the credential signs the username.
 * The scheme requires HMAC-SHA1. The shared secret itself never leaves the server.
 */
export function createIceServers(turn: TurnConfig, accountId: string, now = Date.now()) {
	// Stable for an account, so the TURN server can apply quotas, without telling it who that is.
	const user = createHmac('sha256', turn.secret)
		.update(`maple-turn-user:${accountId}`)
		.digest('hex')
		.slice(0, 32);
	const username = `${Math.floor(now / 1000) + turn.ttlSeconds}:${user}`;
	const credential = createHmac('sha1', turn.secret).update(username).digest('base64');
	return [STUN_SERVER, { urls: turn.urls, username, credential }];
}
