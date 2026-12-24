import { randomUUID } from 'node:crypto';
import type { ArtworkLinks } from '../auth/artworkLinks.js';
import { allows, sameLogin } from '../auth/session.js';
import type { SessionUser } from '../types/auth.js';
import type {
	CurrentPlayback,
	Listening,
	PlaybackStart,
	PlaybackStop,
	PlaybackUpdate
} from '../types/playback.js';
import type { ListeningProfile, ListeningRecord } from '../types/profile.js';
import type { MapleServer, MapleSocket } from '../types/socket.js';
import type { DiscordManager, Presence } from '../user/discord.js';
import type { FriendshipManager } from '../user/friendships.js';
import type { ProfileManager } from '../user/profiles.js';
import { accountRoom, audience } from './io.js';

const LEASE_MS = 90000;
const PAGEHIDE_WINDOW_MS = 2000;
const SEEK_SECONDS = 2;
const DISCORD_TEXT_LENGTH = 128;
const DEFAULT_COVER = 'https://play.maple.music/web-app-manifest-512x512.png';

interface Playback extends CurrentPlayback {
	owner: MapleSocket;
	playbackId: string;
	discord: boolean;
	receivedAt: number;
	lease: NodeJS.Timeout;
}

function clamp(position: number, duration: number | null) {
	return duration === null ? position : Math.min(position, duration);
}

function discordText(text: string) {
	const shown = [...text].slice(0, DISCORD_TEXT_LENGTH).join('');
	return shown ? shown.padEnd(2, '\u200b') : undefined;
}

function positionNow(playback: Playback) {
	const elapsed = playback.playing ? (Date.now() - playback.receivedAt) / 1000 : 0;
	return clamp(playback.position + elapsed * playback.playbackRate, playback.duration);
}

export class PlaybackManager {
	private readonly playbacks = new Map<string, Playback>();
	private readonly recentStops = new Map<
		string,
		{ owner: MapleSocket; discord: boolean; at: number }
	>();

	constructor(
		private readonly io: MapleServer,
		private readonly profiles: ProfileManager,
		private readonly friendships: FriendshipManager,
		private readonly links: ArtworkLinks,
		private readonly discord: DiscordManager
	) {}

	start(client: MapleSocket, start: PlaybackStart) {
		const id = client.data.user.id;
		const { playbackId, discord = true, playing, position, playbackRate, ...track } = start;
		if (!this.profiles.recordPlay(id, track)) return false;
		this.recentStops.delete(id);
		clearTimeout(this.playbacks.get(id)?.lease);
		this.playbacks.set(id, {
			...track,
			owner: client,
			playbackId,
			discord,
			playing,
			position: clamp(position, track.duration),
			playbackRate,
			artwork: null,
			receivedAt: Date.now(),
			lease: this.lease(id)
		});
		this.publish(id, true);
		return true;
	}

	update(client: MapleSocket, update: PlaybackUpdate) {
		const playback = this.owned(client, update.playbackId);
		if (!playback) return false;
		const id = client.data.user.id;
		const duration = update.duration ?? playback.duration;
		const position = clamp(update.position, duration);
		const changed =
			update.playing !== playback.playing ||
			update.playbackRate !== playback.playbackRate ||
			duration !== playback.duration ||
			Math.abs(position - positionNow(playback)) > SEEK_SECONDS;
		clearTimeout(playback.lease);
		Object.assign(playback, {
			playing: update.playing,
			position,
			playbackRate: update.playbackRate,
			duration,
			discord: update.discord ?? playback.discord,
			receivedAt: Date.now(),
			lease: this.lease(id)
		});
		if (changed) this.publish(id);
		else this.discord.show(id, this.presence(id));
		return true;
	}

	stop(client: MapleSocket, { playbackId }: PlaybackStop) {
		const playback = this.owned(client, playbackId);
		if (!playback) return false;
		const id = client.data.user.id;
		this.recentStops.set(id, { owner: client, discord: playback.discord, at: Date.now() });
		this.end(id, 'stopped');
		return true;
	}

	end(id: string, reason: 'stopped' | 'disconnected' = 'stopped') {
		const playback = this.playbacks.get(id);
		if (!playback) return;
		clearTimeout(playback.lease);
		this.playbacks.delete(id);
		this.publish(id, true, playback.discord ? reason : null);
	}

	connect(client: MapleSocket) {
		const { user } = client.data;
		const { id } = user;
		const profile = this.profiles.byId(id);
		if (allows(user, 'listening:write')) {
			client.emit('playbackOwnership', { playbackId: this.playbacks.get(id)?.playbackId ?? null });
		}
		if (!allows(user, 'listening:read')) return;
		if (profile) client.emit('listening', { id, listening: this.listening(profile) });
	}

	disconnect(client: MapleSocket) {
		const id = client.data.user.id;
		if (this.playbacks.get(id)?.owner === client) {
			this.recentStops.delete(id);
			this.end(id, 'disconnected');
			return;
		}
		const stopped = this.recentStops.get(id);
		if (stopped?.owner === client) {
			this.recentStops.delete(id);
			if (stopped.discord && Date.now() - stopped.at <= PAGEHIDE_WINDOW_MS) {
				this.discord.show(id, 'disconnected');
			}
		}
	}

	storeArtwork(user: SessionUser, playbackId: string, image: Buffer) {
		const { id } = user;
		const playback = this.playbacks.get(id);
		// A late upload from another track/tab must not confirm the current track.
		if (playback?.playbackId !== playbackId || !sameLogin(playback.owner.data.user, user))
			return false;
		const artwork = randomUUID();
		if (!this.profiles.setAlbumArt(id, artwork, image)) return false;
		playback.artwork = artwork;
		this.publish(id);
		return true;
	}

	canShareArtwork(id: string, artwork: string) {
		const playback = this.playbacks.get(id);
		return (
			!!playback?.discord && playback.artwork === artwork && this.discord.accounts(id).length > 0
		);
	}

	visibilityChanged(id: string) {
		this.publishListening(id, true);
	}

	listening(profile: ListeningRecord): Listening {
		return { current: this.current(profile.id), lastPlayed: profile.lastPlayed };
	}

	show(profile: ListeningRecord, viewer: string | undefined): ListeningProfile {
		const visible = profile.visibility === 'public' || profile.id === viewer;
		return {
			id: profile.id,
			username: profile.username,
			name: profile.name,
			listening: visible ? this.listening(profile) : null
		};
	}

	private owned(client: MapleSocket, playbackId: string) {
		const playback = this.playbacks.get(client.data.user.id);
		// Fence every report, including queued claims/clears, against the current owner.
		if (playback?.owner !== client || playback.playbackId !== playbackId) return undefined;
		return playback;
	}

	private lease(id: string) {
		return setTimeout(() => this.end(id, 'disconnected'), LEASE_MS);
	}

	private current(id: string): CurrentPlayback | null {
		const playback = this.playbacks.get(id);
		if (!playback) return null;
		return {
			title: playback.title,
			artist: playback.artist,
			album: playback.album,
			duration: playback.duration,
			playing: playback.playing,
			position: positionNow(playback),
			playbackRate: playback.playbackRate,
			artwork: playback.artwork
		};
	}

	private presence(id: string): Presence {
		const playback = this.playbacks.get(id);
		if (!playback?.discord) return null;
		if (!playback.playing) return 'paused';
		const { title, artist, artwork, position, duration, playbackRate, receivedAt } = playback;
		const start = Math.round(receivedAt - (position / playbackRate) * 1000);
		const cover = artwork && this.links.url(id, artwork);
		return {
			details: discordText(title) ?? '',
			state: discordText(artist),
			assets: {
				large_image: cover?.startsWith('https:') ? cover : DEFAULT_COVER
			},
			timestamps: {
				start,
				end: duration === null ? undefined : Math.round(start + (duration / playbackRate) * 1000)
			}
		};
	}

	private publish(id: string, ownership = false, presence: Presence = this.presence(id)) {
		const playback = this.playbacks.get(id);
		if (ownership) {
			this.io
				.to(audience(id, 'listening:write'))
				.emit('playbackOwnership', { playbackId: playback?.playbackId ?? null });
		}
		this.publishListening(id);
		this.discord.show(id, presence);
	}

	private publishListening(id: string, visibilityChanged = false) {
		const profile = this.profiles.byId(id);
		if (!profile) return;
		const listening = this.listening(profile);
		this.io.to(audience(id, 'listening:read')).emit('listening', { id, listening });
		const visible = profile.visibility === 'public';
		const friends = this.friendships.friendIds(id).map(accountRoom);
		if ((visible || visibilityChanged) && friends.length > 0) {
			this.io.to(friends).emit('listening', { id, listening: visible ? listening : null });
		}
	}
}
