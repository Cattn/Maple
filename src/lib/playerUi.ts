import { formatArtists } from '#lib/artists.ts';
import type { QueueSnapshot } from '#lib/store.ts';

export const PLAYER_ICONS = {
	shuffle:
		'M14 20v-2h2.6l-3.175-3.175L14.85 13.4L18 16.55V14h2v6zm-8.6 0L4 18.6L16.6 6H14V4h6v6h-2V7.4zm3.775-9.425L4 5.4L5.4 4l5.175 5.175z',
	previous: 'M6 18V6h2v12zm3.5-6L18 6v12z',
	next: 'M16 18V6h2v12zM6 18V6l8.5 6z',
	play: 'M8 19V5l11 7z',
	pause: 'M14 19V5h4v14zm-8 0V5h4v14z',
	repeat:
		'M7 22l-4-4l4-4l1.4 1.45L6.85 17H17v-4h2v6H6.85l1.55 1.55zM5 11V5h12.15L15.6 3.45L17 2l4 4l-4 4l-1.4-1.45L17.15 7H7v4z',
	repeatOne:
		'M11.5 15v-4.5H10V9h3v6zM7 22l-4-4l4-4l1.4 1.45L6.85 17H17v-4h2v6H6.85l1.55 1.55zM5 11V5h12.15L15.6 3.45L17 2l4 4l-4 4l-1.4-1.45L17.15 7H7v4z',
	queue:
		'M16 20q-1.25 0-2.125-.875T13 17t.875-2.125T16 14q.275 0 .525.038T17 14.2V7q0-.425.288-.712T18 6h3q.425 0 .713.288T22 7t-.288.713T21 8h-2v9q0 1.25-.875 2.125T16 20M4 16q-.425 0-.712-.288T3 15t.288-.712T4 14h6q.425 0 .713.288T11 15t-.288.713T10 16zm0-4q-.425 0-.712-.288T3 11t.288-.712T4 10h10q.425 0 .713.288T15 11t-.288.713T14 12zm0-4q-.425 0-.712-.288T3 7t.288-.712T4 6h10q.425 0 .713.288T15 7t-.288.713T14 8z',
	chevronDown: 'M12 15.4l-6-6L7.4 8l4.6 4.6L16.6 8L18 9.4z',
	fullscreen:
		'M7 17h3q.425 0 .713.288T11 18t-.288.713T10 19H6q-.425 0-.712-.288T5 18v-4q0-.425.288-.712T6 13t.713.288T7 14zM17 7h-3q-.425 0-.712-.288T13 6t.288-.712T14 5h4q.425 0 .713.288T19 6v4q0 .425-.288.713T18 11t-.712-.288T17 10z',
	fullscreenExit:
		'M9 15H6q-.425 0-.712-.288T5 14t.288-.712T6 13h4q.425 0 .713.288T11 14v4q0 .425-.288.713T10 19t-.712-.288T9 18zM15 9h3q.425 0 .713.288T19 10t-.288.713T18 11h-4q-.425 0-.712-.288T13 10V6q0-.425.288-.712T14 5t.713.288T15 6z',
	volumeOff:
		'M16.5 12A4.5 4.5 0 0 0 14 7.97v2.21l2.45 2.45c.03-.2.05-.41.05-.63m2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51A8.8 8.8 0 0 0 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71M4.27 3L3 4.27L7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06a9 9 0 0 0 3.69-1.81L19.73 21L21 19.73l-9-9zM12 4L9.91 6.09L12 8.18z',
	volumeDown: 'M18.5 12A4.5 4.5 0 0 0 16 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02M5 9v6h4l5 5V4L9 9z',
	volumeUp:
		'M3 9v6h4l5 5V4L7 9zm13.5 3A4.5 4.5 0 0 0 14 7.97v8.05c1.48-.73 2.5-2.25 2.5-4.02M14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77',
	devices:
		'M3 6q0-.825.588-1.412T5 4h14v2H5v9h5v4H1v-2h2zm11 13q-.425 0-.712-.288T13 18V9q0-.425.288-.712T14 8h7q.425 0 .713.288T22 9v9q0 .425-.288.713T21 19zm1-3h5v-6h-5z',
	phone:
		'M6 23q-.425 0-.712-.288T5 22V2q0-.425.288-.712T6 1h12q.425 0 .713.288T19 2v20q0 .425-.288.713T18 23zm1-2h10V3H7zm5-15q.425 0 .713-.288T13 5t-.288-.712T12 4t-.712.288T11 5t.288.713T12 6',
	laptop:
		'M2 21q-.425 0-.712-.288T1 20t.288-.712T2 19h20q.425 0 .713.288T23 20t-.288.713T22 21zm3-3q-.825 0-1.412-.587T3 16V5q0-.825.588-1.412T5 3h14q.825 0 1.413.588T21 5v11q0 .825-.587 1.413T19 18zm0-2h14V5H5z',
	game: 'M7 6h10a5 5 0 0 1 4.93 5.83l-.9 4.86A2.5 2.5 0 0 1 16.8 18l-2.3-2.5h-5L7.2 18a2.5 2.5 0 0 1-4.23-1.31l-.9-4.86A5 5 0 0 1 7 6m0 3v1.75H5.25v1.5H7V14h1.5v-1.75h1.75v-1.5H8.5V9zm8.5.25a1 1 0 1 0 0 2a1 1 0 0 0 0-2m2 2a1 1 0 1 0 0 2a1 1 0 0 0 0-2',
	check: 'M9.55 18l-5.7-5.7l1.425-1.425L9.55 15.15l9.175-9.175L20.15 7.4z',
	back: 'M7.825 13l5.6 5.6L12 20l-8-8l8-8l1.425 1.4l-5.6 5.6H20v2z',
	close:
		'M6.4 19L5 17.6l5.6-5.6L5 6.4L6.4 5l5.6 5.6L17.6 5L19 6.4L13.4 12l5.6 5.6l-1.4 1.4l-5.6-5.6z',
	more:
		'M12 20q-.825 0-1.412-.587T10 18t.588-1.412T12 16t1.413.588T14 18t-.587 1.413T12 20m0-6q-.825 0-1.412-.587T10 12t.588-1.412T12 10t1.413.588T14 12t-.587 1.413T12 14m0-6q-.825 0-1.412-.587T10 6t.588-1.412T12 4t1.413.588T14 6t-.587 1.413T12 8',
	add:
		'M11 13H5v-2h6V5h2v6h6v2h-6v6h-2z',
	search:
		'm19.6 21l-6.3-6.3q-.75.6-1.725.95T9.5 16q-2.725 0-4.612-1.888T3 9.5t1.888-4.612T9.5 3t4.613 1.888T16 9.5q0 1.1-.35 2.075T14.7 13.3l6.3 6.3zM9.5 14q1.875 0 3.188-1.312T14 9.5t-1.312-3.187T9.5 5T6.313 6.313T5 9.5t1.313 3.188T9.5 14',
	arrowUp:
		'M11 20V7.825l-5.6 5.6L4 12l8-8l8 8l-1.4 1.425l-5.6-5.6V20z',
	note:
		'M10 21q-1.65 0-2.825-1.175T6 17t1.175-2.825T10 13q.575 0 1.063.138t.937.412V4q0-.425.288-.712T13 3h4q.425 0 .713.288T18 4v2q0 .425-.288.713T17 7h-3v10q0 1.65-1.175 2.825T10 21'
};

export function deviceIcon(type: string | undefined) {
	return type === 'mobile' ? PLAYER_ICONS.phone : PLAYER_ICONS.laptop;
}

export function formatTime(seconds: number) {
	if (!Number.isFinite(seconds)) return '0:00';
	const mins = Math.floor(seconds / 60);
	const secs = Math.floor(seconds % 60)
		.toString()
		.padStart(2, '0');
	return `${mins}:${secs}`;
}

export function formatTotal(seconds: number) {
	const minutes = Math.max(1, Math.round(seconds / 60));
	if (minutes < 60) return `${minutes} min`;
	const hours = Math.floor(minutes / 60);
	const rest = minutes % 60;
	return rest ? `${hours} hr ${rest} min` : `${hours} hr`;
}

const MIN_PRESS = 320;

export function press(node: HTMLElement) {
	let downAt = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const down = () => {
		clearTimeout(timer);
		downAt = performance.now();
		node.dataset.pressed = '';
	};
	const up = () => {
		if (!('pressed' in node.dataset)) return;
		clearTimeout(timer);
		timer = setTimeout(
			() => delete node.dataset.pressed,
			Math.max(0, MIN_PRESS - (performance.now() - downAt))
		);
	};
	const click = (event: MouseEvent) => {
		if (event.detail !== 0) return;
		down();
		up();
	};
	node.addEventListener('pointerdown', down);
	node.addEventListener('pointerup', up);
	node.addEventListener('pointerleave', up);
	node.addEventListener('pointercancel', up);
	node.addEventListener('click', click);
	return {
		destroy() {
			clearTimeout(timer);
			node.removeEventListener('pointerdown', down);
			node.removeEventListener('pointerup', up);
			node.removeEventListener('pointerleave', up);
			node.removeEventListener('pointercancel', up);
			node.removeEventListener('click', click);
		}
	};
}

export function describeQueueSource(
	source: QueueSnapshot['source'],
	song?: { album?: string; artist?: string }
) {
	const { type, label } = source;
	switch (type) {
		case 'tracks':
			return { eyebrow: 'Playing from', name: 'My Library' };
		case 'album':
			return { eyebrow: 'Playing from album', name: label || song?.album || 'Album' };
		case 'artist':
			return { eyebrow: 'Playing from artist', name: label || formatArtists(song?.artist) || 'Artist' };
		case 'playlist':
			return { eyebrow: 'Playing from playlist', name: label || 'Playlist' };
		case 'recent':
			return { eyebrow: 'Playing from', name: label || 'Recently Played' };
		case 'custom':
			return label
				? { eyebrow: 'Playing from', name: label }
				: { eyebrow: 'Now playing', name: '' };
		default:
			return { eyebrow: 'Now playing', name: '' };
	}
}
