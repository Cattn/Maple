const HOLD = 450;
const SLOP = 10;

type Handler = (x: number, y: number) => void;

export function longPress(node: HTMLElement, handler: Handler) {
	let timer: ReturnType<typeof setTimeout> | undefined;
	let startX = 0;
	let startY = 0;
	let touching = false;
	let fired = false;

	const cancel = () => clearTimeout(timer);

	const start = (event: TouchEvent) => {
		cancel();
		touching = true;
		fired = false;
		if (event.touches.length > 1) return;
		if ((event.target as Element).closest('[data-no-long-press]')) return;
		startX = event.touches[0].clientX;
		startY = event.touches[0].clientY;
		timer = setTimeout(() => {
			fired = true;
			handler(startX, startY);
		}, HOLD);
	};

	const move = (event: TouchEvent) => {
		const { clientX, clientY } = event.touches[0];
		if (Math.hypot(clientX - startX, clientY - startY) > SLOP) cancel();
	};

	const end = (event: TouchEvent) => {
		cancel();
		touching = false;
		if (fired && event.cancelable) event.preventDefault();
	};

	const contextMenu = (event: Event) => {
		if (!touching) return;
		event.preventDefault();
		event.stopPropagation();
	};

	node.addEventListener('touchstart', start, { passive: true });
	node.addEventListener('touchmove', move, { passive: true });
	node.addEventListener('touchend', end);
	node.addEventListener('touchcancel', end);
	node.addEventListener('contextmenu', contextMenu, true);

	return {
		update(next: Handler) {
			handler = next;
		},
		destroy() {
			cancel();
			node.removeEventListener('touchstart', start);
			node.removeEventListener('touchmove', move);
			node.removeEventListener('touchend', end);
			node.removeEventListener('touchcancel', end);
			node.removeEventListener('contextmenu', contextMenu, true);
		}
	};
}
