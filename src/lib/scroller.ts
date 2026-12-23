export function findScroller(node: HTMLElement): HTMLElement | null {
	let scroller = node.parentElement;
	while (scroller && scroller !== document.body) {
		const overflow = getComputedStyle(scroller).overflowY;
		if (overflow === 'auto' || overflow === 'scroll') return scroller;
		scroller = scroller.parentElement;
	}
	return null;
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
