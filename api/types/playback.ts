export type ListeningVisibility = 'public' | 'private';

export interface Track {
	title: string;
	artist: string;
	album: string;
	duration: number | null;
}

export interface PlaybackStart extends Track {
	playbackId: string;
	playing: boolean;
	position: number;
	playbackRate: number;
	discord?: boolean;
	resume?: boolean;
}

export interface PlaybackUpdate {
	playbackId: string;
	playing: boolean;
	position: number;
	playbackRate: number;
	duration: number | null;
	discord?: boolean;
}

export interface PlaybackStop {
	playbackId: string;
}

export type PlaybackReply = { ok: true } | { ok: false; error: string };

export interface CurrentPlayback extends Track {
	playing: boolean;
	position: number;
	playbackRate: number;
	artwork: string | null;
}

export interface LastPlayed extends Track {
	playedAt: string | null;
	artwork: string | null;
}

export interface Listening {
	current: CurrentPlayback | null;
	lastPlayed: LastPlayed | null;
}
