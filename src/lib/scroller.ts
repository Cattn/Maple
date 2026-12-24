function scrolls(node: HTMLElement) {
	const overflow = getComputedStyle(node).overflowY;
	return overflow === 'auto' || overflow === 'scroll';
}

export function findScroller(node: HTMLElement): HTMLElement | null {
	let scroller = node.parentElement;
	while (scroller && scroller !== document.body) {
		if (scrolls(scroller)) return scroller;
		scroller = scroller.parentElement;
	}
	return null;
}

export function findScrollers(node: HTMLElement): HTMLElement[] {
	const scrollers = scrolls(node) ? [node] : [];
	let scroller = findScroller(node);
	while (scroller) {
		scrollers.push(scroller);
		scroller = findScroller(scroller);
	}
	return scrollers;
}

export function fillScroller(node: HTMLElement) {
	const scroller = findScroller(node);
	if (!scroller) return;
	const sync = () => {
		node.style.height = `${scroller.clientHeight}px`;
	};
	sync();
	const observer = new ResizeObserver(sync);
	observer.observe(scroller);
	return {
		destroy() {
			observer.disconnect();
		}
	};
}
