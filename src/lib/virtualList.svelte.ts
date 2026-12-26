import { tick, untrack } from 'svelte';
import { findScrollers } from '#lib/scroller.ts';

const OVERSCAN = 480;
const LEAD = '';
const FLIP = { duration: 300, easing: 'cubic-bezier(0.33, 1, 0.68, 1)' };

type Options<T> = {
	items: () => T[];
	key: (item: T) => string;
	list: () => HTMLElement | undefined;
	estimate: number;
	lead?: number;
	heading?: (items: T[], index: number) => number;
};
type Metrics = { columns: number; pitch: number; gap: number; rem: number };
type Lead = { margin: string | undefined };
type Entry<T> = Lead & { item: T; index: number };
type Anchor = { cell: number; shift: number };
type Place = { left: number; top: number };

const offscreen = (top: number, height: number) => top + height < 0 || top > window.innerHeight;

export class VirtualList<T> {
	#options: Options<T>;
	#lead: number;
	#items = $state.raw<T[]>([]);
	#metrics = $state.raw<Metrics>({ columns: 1, pitch: 1, gap: 0, rem: 16 });
	#range = $state.raw({ first: 0, last: 1 });
	#pinned = $state<string | null>(null);

	#node: HTMLElement | undefined;
	#sample: Element | null = null;
	#observer: ResizeObserver | undefined;
	#scrollers: HTMLElement[] = [];
	#base = 0;
	#anchor: Anchor | null = null;
	#animations = new WeakMap<Element, Animation>();

	#rowCount = $derived.by(() =>
		Math.ceil((this.#items.length + this.#lead) / this.#metrics.columns)
	);

	#headings = $derived.by(() => {
		const { heading } = this.#options;
		if (!heading) return null;
		const items = this.#items;
		const sums = new Float64Array(items.length + 1);
		for (let i = 0; i < items.length; i++) sums[i + 1] = sums[i] + heading(items, i);
		return sums[items.length] ? sums : null;
	});

	#pinnedRow = $derived.by(() => {
		const pinned = this.#pinned;
		if (pinned === null) return -1;
		if (pinned === LEAD) return 0;
		const index = this.#items.findIndex((item) => this.#options.key(item) === pinned);
		return index < 0 ? -1 : Math.floor((index + this.#lead) / this.#metrics.columns);
	});

	#view = $derived.by(() => {
		const count = this.#rowCount;
		const { columns } = this.#metrics;
		const range = this.#range;
		const last = Math.min(range.last, count);
		const first =
			range.first < count ? range.first : Math.max(0, count - (range.last - range.first));
		const rows: number[] = [];
		const pin = this.#pinnedRow;
		const pins = pin < 0 ? [] : [pin - 1, pin, pin + 1].filter((row) => row >= 0 && row < count);
		rows.push(...pins.filter((row) => row < first));
		for (let row = first; row < last; row++) rows.push(row);
		rows.push(...pins.filter((row) => row >= last));

		const entries: Entry<T>[] = [];
		let lead: Lead | null = null;
		rows.forEach((row, i) => {
			const above = i ? 0 : this.#offset(row);
			const below = this.#offset(rows[i + 1] ?? count) - this.#offset(row + 1);
			const margin = above || below ? `${above}px 0 ${below}px` : undefined;
			if (this.#lead && row === 0) lead = { margin };
			const from = Math.max(0, row * columns - this.#lead);
			const to = Math.min(this.#items.length, (row + 1) * columns - this.#lead);
			for (let index = from; index < to; index++)
				entries.push({ item: this.#items[index], index, margin });
		});
		return { entries, lead: lead as Lead | null };
	});

	constructor(options: Options<T>) {
		this.#options = options;
		this.#lead = options.lead ?? 0;
		this.#metrics = { columns: 1, pitch: options.estimate * 16, gap: 0, rem: 16 };

		$effect.pre(() => {
			const next = options.items();
			untrack(() => {
				const play = this.#capture();
				this.#items = next;
				if (play) void tick().then(play);
			});
		});

		$effect(() => {
			const node = options.list();
			if (node) return untrack(() => this.#attach(node));
		});

		$effect(() => {
			void [this.#items, this.#metrics, this.#headings];
			untrack(this.#sync);
		});
	}

	get items() {
		return this.#items;
	}

	get count() {
		return this.#items.length;
	}

	get entries() {
		return this.#view.entries;
	}

	get lead() {
		return this.#view.lead;
	}

	#offset(row: number) {
		const { pitch, rem } = this.#metrics;
		const headings = this.#headings;
		return row * pitch + (headings ? headings[Math.min(row, headings.length - 1)] * rem : 0);
	}

	#rowAt(y: number) {
		if (y <= 0) return 0;
		if (!this.#headings) return Math.floor(y / this.#metrics.pitch);
		let low = 0;
		let high = this.#rowCount;
		while (low < high) {
			const middle = (low + high + 1) >> 1;
			if (this.#offset(middle) <= y) low = middle;
			else high = middle - 1;
		}
		return low;
	}

	#keyOf(child: Element) {
		const index = Number(child.getAttribute('aria-posinset')) - 1;
		if (index < 0) return LEAD;
		const item = this.#items[index];
		return item === undefined ? null : this.#options.key(item);
	}

	#attach(node: HTMLElement) {
		const controller = new AbortController();
		const { signal } = controller;
		this.#node = node;
		this.#observer = new ResizeObserver(this.#refresh);
		this.#observer.observe(node);
		document.addEventListener('scroll', this.#onScroll, { capture: true, passive: true, signal });
		window.addEventListener('resize', this.#refresh, { signal });
		for (const type of ['pointerdown', 'contextmenu', 'focusin'])
			node.addEventListener(type, this.#pin, { capture: true, passive: true, signal });
		this.#refresh();
		return () => {
			controller.abort();
			this.#observer?.disconnect();
			this.#observer = undefined;
			this.#node = undefined;
			this.#sample = null;
			this.#scrollers = [];
			this.#anchor = null;
			this.#range = { first: 0, last: 1 };
		};
	}

	#onScroll = (event: Event) => {
		if (this.#node && (event.target as Node).contains(this.#node)) this.#sync();
	};

	#pin = (event: Event) => {
		let child = event.target as Element | null;
		while (child && child.parentElement !== this.#node) child = child.parentElement;
		if (child) this.#pinned = this.#keyOf(child);
	};

	#refresh = () => {
		if (!this.#node) return;
		const scrollers = findScrollers(this.#node);
		for (const scroller of scrollers) {
			if (scroller !== this.#node && !this.#scrollers.includes(scroller))
				this.#observer?.observe(scroller);
		}
		this.#scrollers = scrollers;
		this.#sync();
	};

	#origin(node: HTMLElement) {
		return node.getBoundingClientRect().top + node.clientTop + this.#base - node.scrollTop;
	}

	#viewport() {
		let top = this.#scrollers.length ? -Infinity : 0;
		let bottom = this.#scrollers.length ? Infinity : window.innerHeight;
		for (const scroller of this.#scrollers) {
			const rect = scroller.getBoundingClientRect();
			top = Math.max(top, rect.top);
			bottom = Math.min(bottom, rect.bottom);
		}
		return { top, height: Math.max(0, bottom - top) };
	}

	#watchSample(sample: Element | null) {
		if (this.#sample?.isConnected || sample === this.#sample) return;
		if (this.#sample) this.#observer?.unobserve(this.#sample);
		if (sample) this.#observer?.observe(sample);
		this.#sample = sample;
	}

	#measure(node: HTMLElement): Metrics {
		const style = getComputedStyle(node);
		const current = this.#metrics;
		const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
		const gap = parseFloat(style.rowGap) || 0;
		const columns = style.display === 'grid' ? style.gridTemplateColumns.split(' ').length : 1;
		const sample = node.firstElementChild;
		let pitch = current.pitch;
		if (sample) {
			const index = Number(sample.getAttribute('aria-posinset')) - 1;
			const headings = this.#headings;
			const heading = headings && index >= 0 ? headings[index + 1] - headings[index] : 0;
			const height = sample.getBoundingClientRect().height - heading * rem;
			if (height > 0) pitch = height + gap;
		}
		this.#base = parseFloat(style.paddingTop) || 0;
		this.#watchSample(sample);
		const same =
			columns === current.columns &&
			gap === current.gap &&
			rem === current.rem &&
			Math.abs(pitch - current.pitch) < 0.005;
		return same ? current : { columns, pitch, gap, rem };
	}

	#sync = () => {
		const node = this.#node;
		if (!node?.offsetWidth) return;
		const metrics = this.#measure(node);
		const { top, height } = this.#viewport();
		let start = top - this.#origin(node);
		const anchor = metrics === this.#metrics ? null : this.#anchor;
		this.#metrics = metrics;
		if (anchor) {
			start = this.#resolve(anchor);
			void tick().then(() => this.#restore(anchor));
		} else {
			const row = this.#rowAt(start);
			this.#anchor =
				start > 0
					? { cell: row * metrics.columns, shift: (start - this.#offset(row)) / metrics.pitch }
					: null;
		}
		const first = this.#rowAt(start - OVERSCAN);
		const last = this.#rowAt(start + height + OVERSCAN) + 1;
		if (first !== this.#range.first || last !== this.#range.last) this.#range = { first, last };
	};

	#resolve({ cell, shift }: Anchor) {
		const { columns, pitch } = this.#metrics;
		return this.#offset(Math.floor(cell / columns)) + shift * pitch;
	}

	#restore(anchor: Anchor) {
		const node = this.#node;
		if (!node) return;
		const scroller = this.#scrollers.find((item) => item.scrollHeight > item.clientHeight);
		const delta = this.#resolve(anchor) - (this.#viewport().top - this.#origin(node));
		if (scroller && Math.abs(delta) >= 1) scroller.scrollTop += delta;
		this.#sync();
	}

	#places(node: HTMLElement) {
		const style = getComputedStyle(node);
		const items = this.#items;
		const { columns } = this.#metrics;
		const left =
			node.getBoundingClientRect().left + node.clientLeft + (parseFloat(style.paddingLeft) || 0);
		const step =
			columns > 1 ? parseFloat(style.gridTemplateColumns) + (parseFloat(style.columnGap) || 0) : 0;
		const origin = this.#origin(node);
		const { pitch, rem } = this.#metrics;
		const headings = this.#headings;
		let indexes: Record<string, number> | undefined;
		return (key: string): Place | undefined => {
			indexes ??= Object.fromEntries(items.map((item, i) => [this.#options.key(item), i]));
			const index: number | undefined = indexes[key];
			if (index === undefined) return;
			const cell = index + this.#lead;
			const row = Math.floor(cell / columns);
			return {
				left: left + (cell % columns) * step,
				top: origin + row * pitch + (headings ? headings[row] * rem : 0)
			};
		};
	}

	#capture() {
		const node = this.#node;
		if (!node || !this.#items.length) return;
		const before: Record<string, Place> = {};
		for (const child of node.children) {
			const key = this.#keyOf(child);
			if (key !== null) before[key] = child.getBoundingClientRect();
		}
		const place = this.#places(node);
		return () => {
			if (this.#node !== node) return;
			const children = [...node.children];
			for (const child of children) this.#animations.get(child)?.cancel();
			const moves: [Element, number, number][] = [];
			for (const child of children) {
				const key = this.#keyOf(child);
				const from = key === null ? undefined : (before[key] ?? place(key));
				if (!from) continue;
				const to = child.getBoundingClientRect();
				const x = from.left - to.left;
				const y = from.top - to.top;
				if (Math.abs(x) < 0.5 && Math.abs(y) < 0.5) continue;
				if (offscreen(from.top, to.height) && offscreen(to.top, to.height)) continue;
				moves.push([child, x, y]);
			}
			for (const [child, x, y] of moves) {
				this.#animations.set(
					child,
					child.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], FLIP)
				);
			}
		};
	}
}
