export function fillScroller(node: HTMLElement) {
	let scroller: HTMLElement | null = node.parentElement;
	while (scroller && scroller !== document.body) {
		const overflow = getComputedStyle(scroller).overflowY;
		if (overflow === 'auto' || overflow === 'scroll') break;
		scroller = scroller.parentElement;
	}
	if (!scroller || scroller === document.body) return;
	const target = scroller;
	const sync = () => {
		node.style.height = `${target.clientHeight}px`;
	};
	sync();
	const observer = new ResizeObserver(sync);
	observer.observe(target);
	return {
		destroy() {
			observer.disconnect();
		}
	};
}
