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

export function markPosition(root: HTMLElement) {
	const scroller = findScroller(root);
	if (!scroller?.scrollTop) return null;
	const offsetOf = (node: Element) =>
		node.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
	const mark = [...root.children].find((node) => offsetOf(node) >= 0) ?? root.lastElementChild;
	if (!mark) return null;
	const offset = offsetOf(mark);
	return () => {
		const observer = new ResizeObserver(() => {
			observer.disconnect();
			scroller.scrollTop += offsetOf(mark) - offset;
		});
		observer.observe(root);
	};
}
