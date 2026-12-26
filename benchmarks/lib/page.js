window.__bench = (() => {
	const state = { blocking: 0, longest: 0, playing: 0 };
	const find = (selector, text) =>
		[...document.querySelectorAll(selector)].find(
			(element) =>
				(!text || element.textContent.trim() === text) &&
				!element.closest('dialog:not([open])') &&
				element.checkVisibility() &&
				element.getBoundingClientRect().width > 0
		);
	const painted = () =>
		new Promise((resolve) => {
			const channel = new MessageChannel();
			channel.port1.onmessage = () => {
				channel.port1.close();
				resolve(performance.now());
			};
			channel.port2.postMessage(null);
		});
	const until = (check, timeout = 30000) =>
		new Promise((resolve, reject) => {
			const started = performance.now();
			const poll = () => {
				let done;
				try {
					done = check();
				} catch (error) {
					return reject(error);
				}
				if (done) return resolve(painted());
				if (performance.now() - started > timeout)
					return reject(Error('Timed out waiting for: ' + check));
				requestAnimationFrame(poll);
			};
			requestAnimationFrame(poll);
		});
	const arm = (type, check) => {
		state.armed = new Promise((resolve, reject) => {
			addEventListener(
				type,
				(event) => {
					const started = event.timeStamp;
					const blocking = state.blocking;
					until(() => check(started)).then((ended) => {
						setTimeout(
							() => resolve({ ms: ended - started, blocking: state.blocking - blocking }),
							50
						);
					}, reject);
				},
				{ once: true, capture: true }
			);
			setTimeout(() => reject(Error(`No ${type} event arrived.`)), 60000);
		});
		state.armed.catch(() => {});
	};
	const scroller = (list = find('ul.grid')) => {
		let node = list;
		while (node && !/auto|scroll/.test(getComputedStyle(node).overflowY)) node = node.parentElement;
		if (!node) throw Error('No scrolling list found.');
		return node;
	};
	const visibleRows = () => {
		const area = scroller().getBoundingClientRect();
		const { children } = document.querySelector('ul.grid');
		let low = 0;
		let high = children.length;
		while (low < high) {
			const middle = (low + high) >> 1;
			if (children[middle].getBoundingClientRect().bottom > area.top + 1) high = middle;
			else low = middle + 1;
		}
		const shown = [];
		for (let i = low; i < children.length; i++) {
			if (children[i].getBoundingClientRect().top >= area.bottom - 1) break;
			shown.push(children[i]);
		}
		return shown;
	};
	const covered = (list) => {
		const items = [...list.children];
		if (!items.length) return true;
		const node = scroller(list);
		const area = node.getBoundingClientRect();
		const total = Number(list.dataset.totalCount ?? items.length);
		const inset = node === list ? list.scrollTop : 0;
		const start = list.getBoundingClientRect().top - inset - list.offsetTop;
		const slack = 12;
		let edge = -Infinity;
		let last = 0;
		for (const [i, item] of items.entries()) {
			const top = start + item.offsetTop;
			const bottom = top + item.offsetHeight;
			const place = Number(item.getAttribute('aria-posinset') ?? i + 1);
			last = Math.max(last, place);
			if (bottom <= area.top) continue;
			if (edge === -Infinity && place > 1 && top > area.top + slack) return false;
			if (edge !== -Infinity && top > edge + slack && top < area.bottom) return false;
			edge = Math.max(edge, bottom);
			if (edge >= area.bottom - slack) return true;
		}
		return last >= total;
	};
	const artworkReady = () => {
		const list = document.querySelector('ul.grid');
		if (!list || !covered(list)) return false;
		const area = scroller().getBoundingClientRect();
		const shown = visibleRows();
		return (
			shown.length > 0 &&
			shown.every((row) => {
				const cover = row.querySelector('.artwork');
				const { top, bottom } = cover.getBoundingClientRect();
				if (bottom <= area.top + 1 || top >= area.bottom - 1) return true;
				return cover.querySelector('img.loaded');
			})
		);
	};
	const rows = (selector = 'ul.grid') => {
		const list = document.querySelector(selector);
		if (!list) return 0;
		const total = Number(list.dataset.totalCount ?? list.children.length);
		if (total > 0 && !list.children.length) return NaN;
		return covered(list) ? total : NaN;
	};
	const reveal = async (selector, text) => {
		const frame = () => new Promise(requestAnimationFrame);
		const list = scroller();
		if (find(selector, text)) return;
		list.scrollTop = 0;
		for (;;) {
			await frame();
			await frame();
			if (find(selector, text)) return;
			const from = list.scrollTop;
			list.scrollTop += list.clientHeight / 2;
			if (list.scrollTop === from) throw Error('Not in the list: ' + selector + ' ' + (text ?? ''));
		}
	};

	new PerformanceObserver((list) => {
		for (const { duration } of list.getEntries()) {
			state.blocking += duration - 50;
			state.longest = Math.max(state.longest, duration);
		}
	}).observe({ type: 'longtask', buffered: true });

	if (window.ServiceWorkerContainer)
		ServiceWorkerContainer.prototype.register = () => new Promise(() => {});

	const { play } = HTMLMediaElement.prototype;
	const watched = new WeakSet();
	HTMLMediaElement.prototype.play = function () {
		if (!watched.has(this)) {
			watched.add(this);
			this.addEventListener('playing', () => (state.playing = performance.now()));
		}
		return play.call(this);
	};
	return { state, find, until, arm, scroller, artworkReady, rows, reveal };
})();
