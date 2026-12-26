import type { ArtworkLinks } from '../auth/artworkLinks.js';
import type { Auth } from '../auth/auth.js';
import type { PeerManager } from '../iomanager/peers.js';
import type { ConnectManager } from '../iomanager/connect.js';
import type { PlaybackManager } from '../iomanager/playback.js';
import type { Database } from '../storage/sqlite.js';
import type { DiscordManager } from '../user/discord.js';
import type { FriendshipManager } from '../user/friendships.js';
import type { OwnAppManager } from '../user/ownApps.js';
import type { ProfileManager } from '../user/profiles.js';
import type { MapleServer } from './socket.js';

export interface Services {
	db: Database;
	io: MapleServer;
	auth: Auth;
	links: ArtworkLinks;
	profiles: ProfileManager;
	friendships: FriendshipManager;
	discord: DiscordManager;
	playback: PlaybackManager;
	peers: PeerManager;
	connect: ConnectManager;
	ownApps: OwnAppManager;
}
