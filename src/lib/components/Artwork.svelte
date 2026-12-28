<script module lang="ts">
	type ObserverEntry = {
		observer: IntersectionObserver;
		callbacks: WeakMap<Element, () => void>;
		count: number;
	};

	const viewportKey = {};
	const observerRegistry: Record<string, WeakMap<object, ObserverEntry>> = Object.create(null);

	function getObserverKey(options: IntersectionObserverInit): string {
		const margin = options.rootMargin ?? '0px';
		const threshold = Array.isArray(options.threshold)
			? options.threshold.join(',')
			: String(options.threshold ?? 0);
		return `${margin}|${threshold}`;
	}

	function observeVisibility(
		node: Element,
		onVisible: () => void,
		options: IntersectionObserverInit = { rootMargin: '300px' }
	): () => void {
		const optionsKey = getObserverKey(options);
		const rootKey: object = options.root ?? viewportKey;
		let byRoot = observerRegistry[optionsKey];
		if (!byRoot) {
			byRoot = new WeakMap();
			observerRegistry[optionsKey] = byRoot;
		}

		let entry = byRoot.get(rootKey);
		if (!entry) {
			const callbacks = new WeakMap<Element, () => void>();
			const currentRootMap = byRoot;
			const created: ObserverEntry = {
				observer: new IntersectionObserver((entries) => {
					for (const item of entries) {
						if (!item.isIntersecting) continue;
						const callback = callbacks.get(item.target);
						if (!callback) continue;
						callbacks.delete(item.target);
						created.observer.unobserve(item.target);
						created.count = Math.max(0, created.count - 1);
						if (created.count === 0) {
							created.observer.disconnect();
							if (currentRootMap.get(rootKey) === created) {
								currentRootMap.delete(rootKey);
							}
						}
						callback();
					}
				}, options),
				callbacks,
				count: 0
			};
			currentRootMap.set(rootKey, created);
			entry = created;
		}

		const activeEntry = entry;
		const currentRootMap = byRoot;
		let active = true;
		activeEntry.callbacks.set(node, () => {
			active = false;
			onVisible();
		});
		activeEntry.count += 1;
		activeEntry.observer.observe(node);

		return () => {
			if (!active) return;
			active = false;
			activeEntry.callbacks.delete(node);
			activeEntry.observer.unobserve(node);
			activeEntry.count = Math.max(0, activeEntry.count - 1);
			if (activeEntry.count === 0) {
				activeEntry.observer.disconnect();
				if (currentRootMap.get(rootKey) === activeEntry) {
					currentRootMap.delete(rootKey);
				}
			}
		};
	}

	type PendingObservation = {
		node: HTMLElement;
		onVisible: () => void;
		cancelled?: boolean;
		stop?: () => void;
	};

	let pendingObservations: PendingObservation[] = [];

	function findScrollRoot(node: Element, known: Map<Element, Element | null>): Element | null {
		const visited: Element[] = [];
		let root: Element | null = null;
		let current = node.parentElement;
		while (current && current !== document.body) {
			const cached = known.get(current);
			if (cached !== undefined) {
				root = cached;
				break;
			}
			visited.push(current);
			if (/auto|scroll|overlay/.test(getComputedStyle(current).overflowY)) {
				root = current;
				break;
			}
			current = current.parentElement;
		}
		for (const element of visited) known.set(element, root);
		return root;
	}

	function flushObservations() {
		const batch = pendingObservations;
		pendingObservations = [];
		const known = new Map<Element, Element | null>();
		for (const item of batch) {
			if (item.cancelled) continue;
			item.stop = observeVisibility(item.node, item.onVisible, {
				root: findScrollRoot(item.node, known),
				rootMargin: '300px'
			});
		}
	}

	function observeInScroller(node: HTMLElement, onVisible: () => void): () => void {
		const item: PendingObservation = { node, onVisible };
		if (!pendingObservations.length) queueMicrotask(flushObservations);
		pendingObservations.push(item);
		return () => {
			item.cancelled = true;
			item.stop?.();
		};
	}
</script>

<script lang="ts">
	import { untrack } from 'svelte';
	import { COVER_SHAPES, COVER_SHAPE_VIEWBOX } from '#lib/shapes.ts';
	import {
		artworkVersion,
		cachedFirstArtwork,
		generatedArtworkSeed,
		isGeneratedArtwork,
		resolveFirstArtwork
	} from '#lib/artwork.ts';

	type Kind = 'song' | 'album' | 'artist' | 'playlist';

	let {
		path,
		label = '',
		alt = '',
		kind = 'album',
		lazy = true,
		class: className = ''
	}: {
		path?: string | Blob | null;
		label?: string;
		alt?: string;
		kind?: Kind;
		lazy?: boolean;
		class?: string;
	} = $props();

	const TONES = [
		['--m3-scheme-primary-container', '--m3-scheme-on-primary-container'],
		['--m3-scheme-tertiary-container', '--m3-scheme-on-tertiary-container'],
		['--m3-scheme-secondary-container', '--m3-scheme-on-secondary-container'],
		['--m3-scheme-primary', '--m3-scheme-on-primary'],
		['--m3-scheme-tertiary', '--m3-scheme-on-tertiary'],
		['--m3-scheme-inverse-surface', '--m3-scheme-inverse-primary']
	] as const;

	const blob = $derived(path instanceof Blob ? path : undefined);
	const storedSeed = $derived(isGeneratedArtwork(path) ? generatedArtworkSeed(path) : null);
	let blobUrl = $state<string | undefined>();

	$effect(() => {
		if (!blob) {
			blobUrl = undefined;
			return;
		}
		const objectUrl = URL.createObjectURL(blob);
		blobUrl = objectUrl;
		return () => URL.revokeObjectURL(objectUrl);
	});

	const candidates = $derived(
		blobUrl ? [blobUrl] : typeof path === 'string' && path && storedSeed === null ? [path] : []
	);
	const key = $derived(`${$artworkVersion}:${candidates.join('|')}`);

	let visible = $state(false);
	let resolved = $state<{ key: string; url: string | null } | null>(null);
	let loadedUrl = $state<string | null>(null);
	let brokenUrl = $state<string | null>(null);

	const url = $derived.by(() => {
		if (!candidates.length) return null;
		if (resolved?.key === key) return resolved.url;
		return cachedFirstArtwork(candidates);
	});

	const loaded = $derived(!!url && loadedUrl === url);
	const broken = $derived(!!url && brokenUrl === url);

	const name = $derived(label.trim() || storedSeed?.trim() || '');

	const seed = $derived.by(() => {
		const source = (storedSeed ?? name).trim().toLowerCase();
		let hash = 0x811c9dc5;
		for (const char of `${kind === 'artist' ? 'artist' : 'cover'}:${source}`) {
			hash ^= char.codePointAt(0)!;
			hash = Math.imul(hash, 0x01000193);
		}
		hash ^= hash >>> 16;
		hash = Math.imul(hash, 0x85ebca6b);
		hash ^= hash >>> 13;
		hash = Math.imul(hash, 0xc2b2ae35);
		hash ^= hash >>> 16;
		return hash >>> 0;
	});

	const initials = $derived.by(() => {
		const words = name
			.replace(/^the\s+/i, '')
			.split(/[\s\-_/&+,.]+/)
			.map((word) => Array.from(word).find((char) => /[\p{L}\p{N}]/u.test(char)))
			.filter((char): char is string => Boolean(char));
		return words.slice(0, 2).join('').toUpperCase();
	});

	const tone = $derived(TONES[seed % TONES.length]);
	const shape = $derived(COVER_SHAPES[Math.floor(seed / TONES.length) % COVER_SHAPES.length]);
	const rotation = $derived(shape.rotate ? ((seed >>> 11) % 8) * 45 : 0);

	$effect(() => {
		const currentKey = key;
		const list = candidates;
		if (!list.length || (lazy && !visible)) return;
		const cached = cachedFirstArtwork(list);
		if (cached !== undefined) {
			if (untrack(() => url) === undefined) resolved = { key: currentKey, url: cached };
			return;
		}
		let cancelled = false;
		resolveFirstArtwork(list).then((value) => {
			if (!cancelled) resolved = { key: currentKey, url: value };
		});
		return () => {
			cancelled = true;
		};
	});

	function observe(node: HTMLElement) {
		if (!lazy || typeof IntersectionObserver === 'undefined') {
			visible = true;
			return;
		}
		const unobserve = observeInScroller(node, () => {
			visible = true;
		});
		return {
			destroy: unobserve
		};
	}

	function ready(node: HTMLImageElement, src: string) {
		const check = (current: string) => {
			if (node.complete && node.naturalWidth > 0) loadedUrl = current;
		};
		check(src);
		return {
			update(next: string) {
				check(next);
			}
		};
	}
</script>

<div class={['artwork', className]} use:observe>
	{#if url && !broken}
		<img
			src={url}
			{alt}
			draggable="false"
			class:loaded
			use:ready={url}
			onload={() => (loadedUrl = url)}
			onerror={() => (brokenUrl = url)}
		/>
	{:else if url === null || broken}
		<div
			class={['generated', kind]}
			role="img"
			aria-label={alt || name}
			style="--tone-bg: var({tone[0]}); --tone-fg: var({tone[1]}); --spin: {rotation}deg"
		>
			<div class="pattern" aria-hidden="true">
				<svg viewBox={COVER_SHAPE_VIEWBOX}><path d={shape.d} /></svg>
			</div>
			{#if initials}
				<span class="initials" class:single={initials.length === 1} aria-hidden="true"
					>{initials}</span
				>
			{:else}
				<svg class="glyph" viewBox="0 0 24 24" aria-hidden="true">
					<path
						fill="currentColor"
						d="M12 5v8.55c-.94-.54-2.1-.75-3.33-.32c-1.34.48-2.37 1.67-2.61 3.07a4.007 4.007 0 0 0 4.59 4.65c1.96-.31 3.35-2.11 3.35-4.1V7h2c1.1 0 2-.9 2-2s-.9-2-2-2h-2c-1.1 0-2 .9-2 2"
					/>
				</svg>
			{/if}
		</div>
	{/if}
</div>

<style>
	.artwork {
		position: relative;
		overflow: hidden;
		container-type: inline-size;
		background: rgb(var(--m3-scheme-surface-container-high));
	}

	img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
		opacity: 0;
		transition: opacity 350ms ease;
		user-select: none;
	}

	img.loaded {
		opacity: 1;
	}

	.generated {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		overflow: hidden;
		background: rgb(var(--tone-bg));
		color: rgb(var(--tone-fg));
		animation: appear 350ms ease both;
	}

	@keyframes appear {
		from {
			opacity: 0;
		}
	}

	.pattern {
		position: absolute;
		inset: 6%;
		rotate: var(--spin);
	}

	.artist .pattern {
		inset: 2%;
	}

	.pattern svg {
		display: block;
		width: 100%;
		height: 100%;
		fill: rgb(var(--tone-fg) / 0.16);
	}

	.initials {
		position: relative;
		font-family: 'Roboto Flex', sans-serif;
		font-size: 31cqi;
		font-weight: 1000;
		font-variation-settings:
			'wdth' 120,
			'opsz' 144,
			'YTUC' 760;
		letter-spacing: -0.04em;
		line-height: 1;
		user-select: none;
	}

	.initials.single {
		font-size: 42cqi;
		font-variation-settings:
			'wdth' 151,
			'opsz' 144,
			'YTUC' 760;
	}

	.glyph {
		position: relative;
		width: 42%;
		height: 42%;
	}
</style>
