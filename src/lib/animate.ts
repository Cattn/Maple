import { flip, type AnimationConfig, type FlipParams } from 'svelte/animate';

const offscreen = (rect: DOMRect) => rect.bottom < 0 || rect.top > window.innerHeight;

// flip, but items that stay offscreen skip the animation so large lists only animate what's visible
export function visibleFlip(
	node: Element,
	rects: { from: DOMRect; to: DOMRect },
	params?: FlipParams
): AnimationConfig {
	if (offscreen(rects.from) && offscreen(rects.to)) return { duration: 0 };
	return flip(node, rects, params);
}

export function captureFlip(list: HTMLElement, duration = 300) {
	const before = new Map<Element, DOMRect>();
	for (const child of list.children) before.set(child, child.getBoundingClientRect());
	return () => {
		const moves: [Element, number, number][] = [];
		for (const child of list.children) {
			const from = before.get(child);
			if (!from) continue;
			const to = child.getBoundingClientRect();
			const x = from.left - to.left;
			const y = from.top - to.top;
			if ((x || y) && !(offscreen(from) && offscreen(to))) moves.push([child, x, y]);
		}
		for (const [child, x, y] of moves) {
			child.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], {
				duration,
				easing: 'cubic-bezier(0.33, 1, 0.68, 1)'
			});
		}
	};
}
