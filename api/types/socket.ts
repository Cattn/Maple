import type { Server, Socket } from 'socket.io';
import type { SessionUser } from './auth.js';
import type { DiscordStatus } from './discord.js';
import type { Listening, PlaybackReply } from './playback.js';
import type { PeerClientEvents, PeerServerEvents } from './peer.js';
import type { ConnectClientEvents, ConnectServerEvents } from './connect.js';

type Reply = (result: PlaybackReply) => void;

export interface ClientEvents extends PeerClientEvents, ConnectClientEvents {
	playbackStart: (data: unknown, reply?: Reply) => void;
	playbackUpdate: (data: unknown, reply?: Reply) => void;
	playbackStop: (data: unknown, reply?: Reply) => void;
}

export interface ServerEvents extends PeerServerEvents, ConnectServerEvents {
	friendRequest: (data: { id: string }) => void;
	friendRemoved: (data: { id: string }) => void;
	listening: (data: { id: string; listening: Listening | null }) => void;
	playbackOwnership: (data: { playbackId: string | null }) => void;
	discord: (data: DiscordStatus) => void;
	requestAccepted: (data: { id: string; message: string }) => void;
	acceptedRequest: (data: { id: string; message: string }) => void;
}

export interface SocketData {
	user: SessionUser;
}

export type MapleServer = Server<ClientEvents, ServerEvents, Record<string, never>, SocketData>;
export type MapleSocket = Socket<ClientEvents, ServerEvents, Record<string, never>, SocketData>;
