import { dev } from '$app/env';
import { PUBLIC_API_URL, PUBLIC_PEER_SERVER } from '$app/env/public';

export const SERVER =
	PUBLIC_API_URL || (dev ? 'http://localhost:3000' : 'https://api.maple.music');

export const PEER_SERVER = PUBLIC_PEER_SERVER || `${SERVER.replace(/\/+$/, '')}/peerjs`;
