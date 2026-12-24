import type { ConnectCommand } from './connect.js';
import type { AppIdentity } from './app.js';

export type DeviceType = 'desktop' | 'mobile' | 'app';

export const DEVICE_PROTOCOL = 1;

export function senderPeerId(transferId: string) {
	return `${transferId}-sender`;
}

export interface DeviceCapabilities {
	receive: boolean;
	control: boolean;
	commands?: ConnectCommand['type'][];
	library?: boolean;
}

export interface OwnDevice {
    id: string;
    name: string;
    deviceType: DeviceType;
    trackCount?: number;
    capabilities: DeviceCapabilities;
    protocol: number;
    app?: AppIdentity;
    group?: string;
    host?: string;
}

export interface TransferFile {
    name: string
    size: number
    type: string
}

export interface TransferBatch {
    id: string
    index: number
    count: number
    remainingBytes: number
    tracks?: (TransferBatchTrack & { file: TransferFile })[];
    album?: string
    albumArtist?: string
    playlist?: string
}

export interface TransferBatchTrack {
    title: string
    artist: string
}

export interface TransferRequest {
    targetDeviceId?: string
    friendId?: string
    file: TransferFile
    batch?: TransferBatch
}

export interface TransferOffer {
    id: string
    sender: OwnDevice
    targetDeviceId?: string
    friendId?: string
    file: TransferFile
    batch?: TransferBatch
    automatic?: boolean
}

export interface IceServer {
    urls: string[]
    username?: string
    credential?: string
}

export interface TransferDecision {
    transferId: string
    accepted: boolean
}

/** Sent to the sender. `iceServers` is only set for an accepted offer, when the server has TURN. */
export interface TransferDecided extends TransferDecision {
    iceServers?: IceServer[]
}

export interface TransferFinish {
    transferId: string
    outcome: 'completed' | 'failed'
}

export interface TransferConnect {
    transferId: string
}

export interface TransferCancel {
	transferId: string;
}

export interface TransferEnded {
	transferId: string;
	reason: 'cancelled' | 'disconnected' | 'unauthorized' | 'expired' | 'completed' | 'failed';
}

export interface DeviceRegistration {
	id: string;
	host?: string;
	name: string;
	deviceType: DeviceType;
    trackCount?: number;
    capabilities?: DeviceCapabilities;
    protocol?: number;
}

export type RegisterReply = { ok: true; id: string } | { ok: false; error: string };

export interface ManifestTrack {
    id: string;
    title: string;
    artist: string;
}

export interface ManifestRequest {
    targetDeviceId: string;
}

export type ManifestReply = | { ok: true; tracks: ManifestTrack[] } | { ok: false; error: string};

export interface TrackRequest {
    trackIds: string[];
}

export interface AppTrackRequest extends TrackRequest {
    targetDeviceId: string;
    automatic: boolean;
}

export type TrackRequestReply = { ok: true } | { ok: false; error: string; missing?: boolean };

export type TransferReply = | { ok: true; transferId: string } | { ok: false; error: string};

/** `iceServers` is only set when accepting an offer, and only when the server has TURN. */
export type RespondReply = | { ok: true; transferId: string; iceServers?: IceServer[] } | { ok: false; error: string};

export interface PeerClientEvents {
	'peer:register': (device: DeviceRegistration, reply?: (result: RegisterReply) => void) => void;
    'peer:offer': (
        request: TransferRequest,
        reply: (result: TransferReply) => void
    ) => void
    'peer:respond': (
        decision: TransferDecision,
        reply: (result: RespondReply) => void
    ) => void
    'peer:cancel': (
        request: TransferCancel,
        reply: (result: TransferReply) => void
    ) => void;
    'peer:finish': (
        request: TransferFinish,
        reply: (result: TransferReply) => void
    ) => void
    'peer:manifest': (
        request: ManifestRequest,
        reply: (result: ManifestReply) => void
    ) => void
    'peer:request': (
        request: TrackRequest,
        reply: (result: TrackRequestReply) => void
    ) => void
}

export interface PeerServerEvents {
	'peer:devices': (devices: OwnDevice[]) => void;
    'peer:incoming': (offer: TransferOffer) => void;
    'peer:decision': (decision: TransferDecided) => void;
    'peer:ended': (event: TransferEnded) => void;
    'peer:connect': (event: TransferConnect) => void;
    'peer:answered': (event: TransferCancel) => void;
    'peer:friends': (ids: string[]) => void;
    'peer:manifest': (reply: (tracks: ManifestTrack[] | null) => void) => void;
    'peer:request': (
        request: AppTrackRequest,
        reply: (result: TrackRequestReply) => void
    ) => void;
}