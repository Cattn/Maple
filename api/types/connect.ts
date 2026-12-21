export type LoopMode = 'off' | 'all' | 'one';

export interface ConnectTrack {
	id: string;
	title: string;
	artist: string;
	album: string;
	duration: number;
	artwork?: string;
}

export interface ConnectState {
	track: ConnectTrack | null;
	playing: boolean;
	position: number;
	duration: number;
	shuffle: boolean;
	loop: LoopMode;
	volume: number;
	source: { type: string; label?: string };
	queue: ConnectTrack[];
}

export type CollectionKind = 'playlist' | 'album' | 'library';

export type ConnectCommand =
	| { type: 'toggle' }
	| { type: 'play' }
	| { type: 'pause' }
	| { type: 'next' }
	| { type: 'previous' }
	| { type: 'seek'; position: number }
	| { type: 'volume'; volume: number }
	| { type: 'shuffle'; enabled: boolean }
	| { type: 'loop'; mode: LoopMode }
	| { type: 'playIndex'; index: number }
	| { type: 'playCollection'; kind: CollectionKind; id?: string; trackId?: string };

export interface ConnectCollection {
	kind: CollectionKind;
	id: string;
	name: string;
	subtitle: string;
	count: number;
	artwork?: string;
}

export type ArtworkKind = 'playlist' | 'album' | 'track';

export interface ArtworkRef {
	kind: ArtworkKind;
	id: string;
}

export type ConnectQuery =
	| { type: 'library' }
	| { type: 'albums'; offset: number; limit: number }
	| { type: 'collection'; kind: CollectionKind; id?: string; offset: number; limit: number }
	| { type: 'artwork'; items: ArtworkRef[] };

export type ConnectQueryResult =
	| {
			type: 'library';
			playlists: ConnectCollection[];
			albumCount: number;
			trackCount: number;
	  }
	| { type: 'albums'; items: ConnectCollection[]; offset: number; total: number }
	| {
			type: 'collection';
			collection: ConnectCollection;
			tracks: ConnectTrack[];
			offset: number;
			total: number;
	  }
	| { type: 'artwork'; artwork: Record<string, string | null> };

export interface ConnectSender {
	id: string;
	name: string;
}

export type ConnectReply = { ok: true } | { ok: false; error: string };
export type ConnectQueryReply = { ok: true; result: ConnectQueryResult } | { ok: false; error: string };

export interface ConnectDeviceState {
	deviceId: string;
	state: ConnectState | null;
	age: number;
}

export interface ConnectClientEvents {
	'connect:state': (state: ConnectState | null) => void;
	'connect:sync': (reply: (states: ConnectDeviceState[]) => void) => void;
	'connect:command': (
		request: { targetDeviceId: string; command: ConnectCommand },
		reply: (result: ConnectReply) => void
	) => void;
	'connect:query': (
		request: { targetDeviceId: string; query: ConnectQuery },
		reply: (result: ConnectQueryReply) => void
	) => void;
}

export interface ConnectServerEvents {
	'connect:state': (update: ConnectDeviceState) => void;
	'connect:command': (
		request: { from: ConnectSender; command: ConnectCommand },
		reply: (result: ConnectReply) => void
	) => void;
	'connect:query': (
		request: { from: ConnectSender; query: ConnectQuery },
		reply: (result: ConnectQueryReply) => void
	) => void;
}
