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
	source: { type: string; id?: string; label?: string; edited?: boolean };
	queue: ConnectTrack[];
}

export type CollectionKind = 'playlist' | 'album' | 'library';

export interface ContinueSnapshot {
	before?: ConnectTrack[];
	current: ConnectTrack;
	queue: ConnectTrack[];
	position: number;
	playing: boolean;
	shuffle: boolean;
	loop: LoopMode;
	source: { type: string; id?: string; label?: string; edited?: boolean };
}

export interface ContinueResult {
	matched: boolean;
	missing: number;
	rebuilt?: boolean;
}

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
	| { type: 'playCollection'; kind: CollectionKind; id?: string; trackId?: string }
	| { type: 'continue'; snapshot: ContinueSnapshot; replace?: boolean; exact?: boolean }
	| { type: 'enqueue'; tracks: ConnectTrack[]; next?: boolean }
	| { type: 'expectFrom'; deviceId: string; context?: ContinueSnapshot }
	| {
			type: 'sendTracks';
			trackIds: string[];
			targetDeviceId: string;
			collection?: { kind: 'album' | 'playlist'; id: string };
	  };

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
	| { type: 'artwork'; items: ArtworkRef[] }
	| { type: 'match'; tracks: ConnectTrack[] }
	| { type: 'context' };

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
	| { type: 'artwork'; artwork: Record<string, string | null> }
	| { type: 'match'; missing: number[] }
	| { type: 'context'; snapshot: ContinueSnapshot | null };

export interface ConnectSender {
	id: string;
	name: string;
}

export type ConnectReply = { ok: true; result?: ContinueResult } | { ok: false; error: string };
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
