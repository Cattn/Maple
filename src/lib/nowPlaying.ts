import { derived } from 'svelte/store';
import type { Song } from './types';
import { activeSong, audioPlayer, curTime, currentDuration, loopMode, shuffleEnabled } from './store';
import type { ConnectCommand } from '#shared/types/connect.ts';
import { formatArtists } from './artists';
import { remote, remotePosition, supports } from './connect';

export const isRemote = derived(remote, (value) => !!value);

export const canControl = derived(
	remote,
	(value) => (command: ConnectCommand['type']) => !value || supports(value.device, command)
);

export const remoteDeviceName = derived(remote, (value) => value?.device.name ?? '');

export const viewSong = derived([remote, activeSong], ([value, local]): Song => {
	if (!value) return local;
	const track = value.timed?.state.track;
	if (!track) return { title: '', artist: '' } as Song;
	return {
		id: track.id,
		title: track.title,
		artist: formatArtists(track.artist),
		album: track.album,
		duration: track.duration,
		image: track.artwork
	} as Song;
});

export const viewPlaying = derived(
	[remote, audioPlayer],
	([value, local]) => (value ? !!value.timed?.state.playing : local.playing)
);

export const viewTime = derived([remote, remotePosition, curTime], ([value, position, local]) =>
	value ? position : (local ?? 0)
);

export const viewDuration = derived([remote, currentDuration], ([value, local]) =>
	value ? (value.timed?.state.duration ?? 0) : (local ?? 0)
);

export const viewShuffle = derived([remote, shuffleEnabled], ([value, local]) =>
	value ? !!value.timed?.state.shuffle : local
);

export const viewLoop = derived([remote, loopMode], ([value, local]) =>
	value ? (value.timed?.state.loop ?? 'off') : local
);

export const viewVolume = derived([remote, audioPlayer], ([value, local]) =>
	value ? (value.timed?.state.volume ?? 100) : (local.volume ?? 100)
);
