import { findScroller } from '#lib/scroller.ts';

const EDGE = 64;

export class Reorder {
	from = $state<number | null>(null);
	to = $state<number | null>(null);

	#move: (from: number, to: number) => void;
	#list: HTMLElement | null = null;
	#scroller: HTMLElement | null = null;
	#pointerY = 0;
	#frame = 0;

	constructor(move: (from: number, to: number) => void) {
		this.#move = move;
		$effect(() => () => cancelAnimationFrame(this.#frame));
	}

	start = (event: DragEvent, index: number) => {
		this.from = index;
		this.to = null;
		event.dataTransfer?.setData('text/plain', String(index));
		if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
		event.dataTransfer?.setDragImage(event.currentTarget as Element, 24, 24);
	};

	over = (event: DragEvent, index: number) => {
		if (this.from === null) return;
		event.preventDefault();
		if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
		const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
		this.#target(event.clientY > rect.top + rect.height / 2 ? index + 1 : index);
	};

	allow = (event: DragEvent) => {
		if (this.from !== null) event.preventDefault();
	};

	leave = (event: DragEvent) => {
		const list = event.currentTarget as HTMLElement;
		if (!list.contains(event.relatedTarget as Node | null)) this.to = null;
	};

	drop = (event: DragEvent) => {
		event.preventDefault();
		this.#commit();
	};

	end = () => {
		this.from = null;
		this.to = null;
	};

	gripDown = (event: PointerEvent, index: number) => {
		event.preventDefault();
		event.stopPropagation();
		const grip = event.currentTarget as HTMLElement;
		grip.setPointerCapture(event.pointerId);
		this.#list = grip.closest('ul');
		this.#scroller = findScroller(grip);
		this.from = index;
		this.to = null;
		this.#pointerY = event.clientY;
		cancelAnimationFrame(this.#frame);
		this.#frame = requestAnimationFrame(this.#autoScroll);
	};

	gripMove = (event: PointerEvent) => {
		if (this.from === null) return;
		this.#pointerY = event.clientY;
		this.#updateTarget();
	};

	gripUp = (event: PointerEvent) => {
		cancelAnimationFrame(this.#frame);
		this.#pointerY = event.clientY;
		this.#updateTarget();
		this.#commit();
	};

	#target(position: number) {
		this.to = position === this.from || position === this.from! + 1 ? null : position;
	}

	#commit() {
		const { from, to } = this;
		this.end();
		if (from !== null && to !== null) this.#move(from, to > from ? to - 1 : to);
	}

	#updateTarget() {
		if (this.from === null || !this.#list) return;
		const rows = this.#list.querySelectorAll<HTMLElement>('li[data-index]');
		if (!rows.length) return;
		let position = Number(rows[rows.length - 1].dataset.index) + 1;
		for (const row of rows) {
			const rect = row.getBoundingClientRect();
			if (this.#pointerY < rect.top + rect.height / 2) {
				position = Number(row.dataset.index);
				break;
			}
		}
		this.#target(position);
	}

	#autoScroll = () => {
		if (this.from === null) return;
		if (this.#scroller) {
			const rect = this.#scroller.getBoundingClientRect();
			if (this.#pointerY < rect.top + EDGE) {
				this.#scroller.scrollTop -= Math.ceil((rect.top + EDGE - this.#pointerY) / 6);
			} else if (this.#pointerY > rect.bottom - EDGE) {
				this.#scroller.scrollTop += Math.ceil((this.#pointerY - rect.bottom + EDGE) / 6);
			}
		}
		this.#updateTarget();
		this.#frame = requestAnimationFrame(this.#autoScroll);
	};
}
