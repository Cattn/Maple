import { browser } from '$app/env';

const CLIP_SECONDS = 20;
const SAMPLE_RATE = 8000;
const CHANNELS = 2;
const HEADER_BYTES = 44;
const SILENT_SAMPLE = 128;

const needsKeepAlive = browser && /Android.+Chrome\//.test(navigator.userAgent);
let clip: HTMLAudioElement | undefined;
let clipUrl: string | undefined;

function silentClip() {
	const size = CLIP_SECONDS * SAMPLE_RATE * CHANNELS;
	const bytes = new Uint8Array(HEADER_BYTES + size).fill(SILENT_SAMPLE, HEADER_BYTES);
	const view = new DataView(bytes.buffer);
	const text = (offset: number, value: string) => {
		for (let i = 0; i < value.length; i++) bytes[offset + i] = value.charCodeAt(i);
	};
	text(0, 'RIFF');
	view.setUint32(4, HEADER_BYTES - 8 + size, true);
	text(8, 'WAVEfmt ');
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true);
	view.setUint16(22, CHANNELS, true);
	view.setUint32(24, SAMPLE_RATE, true);
	view.setUint32(28, SAMPLE_RATE * CHANNELS, true);
	view.setUint16(32, CHANNELS, true);
	view.setUint16(34, 8, true);
	text(36, 'data');
	view.setUint32(40, size, true);
	return new Blob([bytes], { type: 'audio/wav' });
}

export function holdMediaSession() {
	if (!needsKeepAlive) return;
	clip ??= new Audio();
	if (!clip.src) {
		clipUrl ??= URL.createObjectURL(silentClip());
		clip.loop = true;
		clip.src = clipUrl;
	}
	if (clip.paused) void clip.play().catch(() => {});
}

export function pauseMediaSession() {
	clip?.pause();
}

export function endMediaSession() {
	if (!clip?.src) return;
	clip.pause();
	clip.removeAttribute('src');
	clip.load();
}
