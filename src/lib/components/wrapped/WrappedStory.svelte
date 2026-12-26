<script lang="ts">
	import './wrapped.css';
	import { onMount, type Component } from 'svelte';
	import { cubicOut, quintInOut } from 'svelte/easing';
	import { fade } from 'svelte/transition';
	import { toast } from '#lib/toast.ts';
	import { OPFS } from '#lib/opfs.ts';
	import type { WrappedData } from '#lib/wrapped.ts';
	import { FINISH_EVENT, type SlideProps } from './types';
	import Intro from './slides/Intro.svelte';
	import Minutes from './slides/Minutes.svelte';
	import FirstSong from './slides/FirstSong.svelte';
	import Genres from './slides/Genres.svelte';
	import TopArtist from './slides/TopArtist.svelte';
	import TopArtists from './slides/TopArtists.svelte';
	import TopSong from './slides/TopSong.svelte';
	import TopSongs from './slides/TopSongs.svelte';
	import TopAlbum from './slides/TopAlbum.svelte';
	import Discovery from './slides/Discovery.svelte';
	import Era from './slides/Era.svelte';
	import Clock from './slides/Clock.svelte';
	import Habits from './slides/Habits.svelte';
	import Personality from './slides/Personality.svelte';
	import Summary from './slides/Summary.svelte';

	type Theme =
		| 'primary'
		| 'primary-container'
		| 'tertiary'
		| 'tertiary-container'
		| 'secondary-container'
		| 'inverse'
		| 'night'
		| 'fixed'
		| 'tertiary-fixed'
		| 'surface';

	type SlideDef = {
		id: string;
		label: string;
		theme: Theme;
		duration: number;
		component: Component<SlideProps>;
		art?: string;
	};

	const AMBIENT: Record<Theme, string> = {
		primary: '--m3-scheme-primary',
		'primary-container': '--m3-scheme-primary-container',
		tertiary: '--m3-scheme-tertiary',
		'tertiary-container': '--m3-scheme-tertiary-container',
		'secondary-container': '--m3-scheme-secondary-container',
		inverse: '--m3-scheme-inverse-surface',
		night: '--m3-scheme-on-primary-fixed',
		fixed: '--m3-scheme-primary-fixed',
		'tertiary-fixed': '--m3-scheme-tertiary-fixed',
		surface: '--m3-scheme-surface-container-high'
	};

	const CHROME_FG: Record<Theme, string> = {
		primary: '--m3-scheme-on-primary',
		'primary-container': '--m3-scheme-on-primary-container',
		tertiary: '--m3-scheme-on-tertiary',
		'tertiary-container': '--m3-scheme-on-tertiary-container',
		'secondary-container': '--m3-scheme-on-secondary-container',
		inverse: '--m3-scheme-inverse-on-surface',
		night: '--m3-scheme-primary-fixed',
		fixed: '--m3-scheme-on-primary-fixed',
		'tertiary-fixed': '--m3-scheme-on-tertiary-fixed',
		surface: '--m3-scheme-on-surface'
	};

	let { data, name, onClose }: { data: WrappedData; name: string; onClose: () => void } = $props();

	function buildSlides(d: WrappedData): SlideDef[] {
		const list: (SlideDef | false)[] = [
			{ id: 'intro', label: 'Intro', theme: 'primary', duration: 6500, component: Intro },
			{
				id: 'minutes',
				label: 'Minutes',
				theme: 'tertiary-container',
				duration: 8000,
				component: Minutes
			},
			!!d.firstSong && {
				id: 'first',
				label: 'First song',
				theme: 'surface',
				duration: 7000,
				component: FirstSong,
				art: d.firstSong.song.image
			},
			d.genres.length > 0 && {
				id: 'genres',
				label: 'Genres',
				theme: 'secondary-container',
				duration: 7500,
				component: Genres
			},
			d.topArtists.length > 0 && {
				id: 'top-artist',
				label: 'Top artist',
				theme: 'inverse',
				duration: 8500,
				component: TopArtist,
				art: d.topArtists[0].image
			},
			d.topArtists.length > 1 && {
				id: 'top-artists',
				label: 'Top artists',
				theme: 'primary-container',
				duration: 8000,
				component: TopArtists,
				art: d.topArtists[0].image
			},
			{
				id: 'top-song',
				label: 'Top song',
				theme: 'night',
				duration: 9000,
				component: TopSong,
				art: d.topSongs[0]?.image
			},
			d.topSongs.length > 1 && {
				id: 'top-songs',
				label: 'Top songs',
				theme: 'tertiary',
				duration: 8500,
				component: TopSongs,
				art: d.topSongs[1]?.image ?? d.topSongs[0]?.image
			},
			d.topAlbums.length > 0 && {
				id: 'top-album',
				label: 'Top album',
				theme: 'fixed',
				duration: 8000,
				component: TopAlbum,
				art: d.topAlbums[0].image
			},
			d.discoveries >= 3 && {
				id: 'discovery',
				label: 'Discovery',
				theme: 'tertiary-container',
				duration: 8000,
				component: Discovery
			},
			d.decades.length > 0 && {
				id: 'era',
				label: 'Decades',
				theme: 'tertiary-fixed',
				duration: 7500,
				component: Era
			},
			d.hourSamples >= 6 &&
				d.peakHour !== null && {
					id: 'clock',
					label: 'Listening clock',
					theme: 'night',
					duration: 8000,
					component: Clock
				},
			d.sources.length > 0 && {
				id: 'habits',
				label: 'Listening style',
				theme: 'primary-container',
				duration: 8500,
				component: Habits
			},
			{
				id: 'personality',
				label: 'Personality',
				theme: 'inverse',
				duration: 9500,
				component: Personality
			},
			{
				id: 'summary',
				label: 'Summary',
				theme: 'primary',
				duration: Infinity,
				component: Summary,
				art: d.topArtists[0]?.image
			}
		];
		return list.filter((slide): slide is SlideDef => Boolean(slide));
	}

	const slides = $derived(buildSlides(data));

	let index = $state(0);
	let direction = $state<1 | -1>(1);
	let origin = $state({ x: 88, y: 50 });
	let elapsed = $state(0);
	let userPaused = $state(false);
	let holding = $state(false);
	let hidden = $state(false);
	let capturing = $state(false);
	let stage: HTMLDivElement | undefined = $state();

	const current = $derived(slides[index]);
	const paused = $derived(userPaused || holding || hidden || capturing);
	const progress = $derived(
		Number.isFinite(current.duration) ? Math.min(1, elapsed / current.duration) : 1
	);
	const ambientArt = $derived(current.art ? OPFS.cachedImageUrl(current.art) : undefined);
	const isLast = $derived(index === slides.length - 1);

	function go(step: 1 | -1, point?: { x: number; y: number }) {
		const target = index + step;
		if (target < 0) {
			elapsed = 0;
			return;
		}
		if (target >= slides.length) return;
		direction = step;
		origin = point ?? { x: step > 0 ? 88 : 12, y: 50 };
		index = target;
		elapsed = 0;
	}

	function jump(target: number) {
		if (target === index || target < 0 || target >= slides.length) return;
		direction = target > index ? 1 : -1;
		origin = { x: 50, y: 4 };
		index = target;
		elapsed = 0;
	}

	function replay() {
		direction = 1;
		origin = { x: 50, y: 50 };
		index = 0;
		elapsed = 0;
		userPaused = false;
	}

	function pointFrom(event: PointerEvent) {
		if (!stage) return undefined;
		const rect = stage.getBoundingClientRect();
		return {
			x: ((event.clientX - rect.left) / rect.width) * 100,
			y: ((event.clientY - rect.top) / rect.height) * 100
		};
	}

	let press: { x: number; y: number; id: number; step: 1 | -1 } | null = null;
	let holdTimer: ReturnType<typeof setTimeout> | undefined;
	let held = false;

	function onPointerDown(event: PointerEvent, step: 1 | -1) {
		if (event.button !== 0) return;
		(event.currentTarget as HTMLElement).setPointerCapture?.(event.pointerId);
		press = { x: event.clientX, y: event.clientY, id: event.pointerId, step };
		held = false;
		clearTimeout(holdTimer);
		holdTimer = setTimeout(() => {
			held = true;
			holding = true;
		}, 220);
	}

	function onPointerUp(event: PointerEvent) {
		clearTimeout(holdTimer);
		const start = press;
		press = null;
		holding = false;
		if (!start || start.id !== event.pointerId) return;
		const dx = event.clientX - start.x;
		const dy = event.clientY - start.y;
		if (event.pointerType !== 'mouse' && Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy)) {
			go(dx < 0 ? 1 : -1);
			return;
		}
		if (held) return;
		go(start.step, pointFrom(event));
	}

	function onPointerCancel() {
		clearTimeout(holdTimer);
		press = null;
		holding = false;
	}

	function onTapKey(event: MouseEvent, step: 1 | -1) {
		if (event.detail === 0) go(step);
	}

	function enter(_node: Element, params: { dir: 1 | -1; x: number; y: number }) {
		if (params.dir > 0) {
			return {
				duration: 850,
				easing: quintInOut,
				css: (t: number) =>
					`z-index: 2; clip-path: circle(${t * 150}% at ${params.x}% ${params.y}%); transform: scale(${1.15 - 0.15 * t});`
			};
		}
		return {
			duration: 750,
			easing: cubicOut,
			css: (t: number) =>
				`z-index: 1; transform: scale(${0.88 + 0.12 * t}); opacity: ${0.4 + 0.6 * t};`
		};
	}

	function leave(_node: Element, params: { dir: 1 | -1; x: number; y: number }) {
		if (params.dir > 0) {
			return {
				duration: 850,
				easing: quintInOut,
				css: (_t: number, u: number) =>
					`z-index: 1; transform: scale(${1 - 0.12 * u}); filter: brightness(${1 - 0.45 * u});`
			};
		}
		return {
			duration: 750,
			easing: quintInOut,
			css: (t: number) => `z-index: 2; clip-path: circle(${t * 150}% at ${params.x}% ${params.y}%);`
		};
	}

	function freezeClone(node: Node) {
		if (node instanceof HTMLElement || node instanceof SVGElement) {
			node.style.setProperty('animation', 'none', 'important');
			node.style.setProperty('transition', 'none', 'important');
		}
	}

	let fontCss: Promise<string | null> | null = null;

	function toDataUrl(blob: Blob) {
		return new Promise<string>((resolve, reject) => {
			const reader = new FileReader();
			reader.onload = () => resolve(String(reader.result));
			reader.onerror = () => reject(reader.error);
			reader.readAsDataURL(blob);
		});
	}

	async function embedFontCss() {
		const link = document.querySelector<HTMLLinkElement>('link[href*="fonts.googleapis.com/css"]');
		if (!link) return null;
		const css = await (await fetch(link.href)).text();
		const blocks = [...css.matchAll(/\/\*\s*([\w-]+)\s*\*\/\s*(@font-face\s*\{[^}]*\})/g)]
			.filter(([, subset]) => subset === 'latin' || subset === 'latin-ext')
			.map(([, , block]) => block);
		const embedded = await Promise.all(
			blocks.map(async (block) => {
				const url = block.match(/url\(['"]?([^'")]+)['"]?\)/)?.[1];
				if (!url) return block;
				const response = await fetch(url);
				if (!response.ok) throw new Error(`Font request failed: ${response.status}`);
				return block.replace(url, await toDataUrl(await response.blob()));
			})
		);
		return embedded.length ? embedded.join('\n') : null;
	}

	function loadFontCss() {
		fontCss ??= embedFontCss().catch((error) => {
			console.error('Wrapped: failed to embed fonts', error);
			fontCss = null;
			return null;
		});
		return fontCss;
	}

	async function captureSlide(): Promise<Blob | null> {
		if (!stage || capturing) return null;
		const node = stage;
		capturing = true;
		try {
			window.dispatchEvent(new CustomEvent(FINISH_EVENT));
			for (const animation of node.getAnimations({ subtree: true })) {
				const timing = animation.effect?.getComputedTiming();
				if (timing && timing.iterations !== Infinity) animation.finish();
			}
			await document.fonts.ready;
			await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
			const [{ domToBlob }, cssText] = await Promise.all([
				import('modern-screenshot'),
				loadFontCss()
			]);
			const width = node.getBoundingClientRect().width;
			return await domToBlob(node, {
				scale: Math.max(2, 1080 / width),
				type: 'image/png',
				style: { borderRadius: '0', boxShadow: 'none' },
				filter: (el) => !(el instanceof Element && el.hasAttribute('data-capture-ignore')),
				onCloneEachNode: freezeClone,
				font: cssText ? { cssText } : undefined
			});
		} catch (error) {
			console.error('Wrapped: failed to capture slide', error);
			return null;
		} finally {
			capturing = false;
		}
	}

	async function downloadSlide() {
		const slideId = current.id;
		const blob = await captureSlide();
		if (!blob) {
			toast.error('Could not save this slide.');
			return;
		}
		const url = URL.createObjectURL(blob);
		const link = document.createElement('a');
		link.href = url;
		link.download = `maple-wrapped-${data.year}-${slideId}.png`;
		document.body.appendChild(link);
		link.click();
		link.remove();
		setTimeout(() => URL.revokeObjectURL(url), 2000);
	}

	onMount(() => {
		const onVisibility = () => (hidden = document.visibilityState !== 'visible');
		document.addEventListener('visibilitychange', onVisibility);

		const onKey = (event: KeyboardEvent) => {
			if (event.ctrlKey || event.metaKey || event.altKey) return;
			const target = event.target as HTMLElement | null;
			if (
				target?.isContentEditable ||
				target?.closest?.('input, textarea, select, [role="dialog"]')
			)
				return;
			if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
				event.preventDefault();
				event.stopImmediatePropagation();
				go(event.key === 'ArrowRight' ? 1 : -1);
			} else if (event.key === 'Escape') {
				onClose();
			} else if (event.key.toLowerCase() === 'p') {
				userPaused = !userPaused;
			}
		};
		window.addEventListener('keydown', onKey, true);

		let last = performance.now();
		let frame = requestAnimationFrame(function tick(now) {
			const delta = Math.min(now - last, 100);
			last = now;
			if (!paused && Number.isFinite(current.duration)) {
				elapsed += delta;
				if (elapsed >= current.duration) go(1);
			}
			frame = requestAnimationFrame(tick);
		});

		return () => {
			cancelAnimationFrame(frame);
			clearTimeout(holdTimer);
			document.removeEventListener('visibilitychange', onVisibility);
			window.removeEventListener('keydown', onKey, true);
		};
	});
</script>

<div
	class="wrapped-root"
	style="--ambient: var({AMBIENT[current.theme]}); --chrome: var({CHROME_FG[current.theme]})"
>
	<div class="ambient" aria-hidden="true">
		{#key ambientArt}
			{#if ambientArt}
				<img src={ambientArt} alt="" transition:fade={{ duration: 900 }} />
			{/if}
		{/key}
		<span class="blob b1"></span>
		<span class="blob b2"></span>
	</div>

	<div class="frame">
		<button
			type="button"
			class="side prev"
			onclick={() => go(-1)}
			disabled={index === 0}
			aria-label="Previous"
		>
			<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
				<path fill="currentColor" d="m10 18l-6-6l6-6l1.4 1.45L7.85 11H20v2H7.85l3.55 3.55z" />
			</svg>
		</button>

		<div
			class="stage"
			class:w-paused={paused}
			class:holding
			bind:this={stage}
			role="region"
			aria-roledescription="story"
			aria-label={`Maple Wrapped, slide ${index + 1} of ${slides.length}: ${current.label}`}
		>
			<div class="taps" data-capture-ignore>
				<button
					type="button"
					class="tap tap-prev"
					aria-label="Previous slide"
					onpointerdown={(e) => onPointerDown(e, -1)}
					onpointerup={onPointerUp}
					onpointercancel={onPointerCancel}
					onclick={(e) => onTapKey(e, -1)}
					oncontextmenu={(e) => e.preventDefault()}
				></button>
				<button
					type="button"
					class="tap tap-next"
					aria-label="Next slide"
					onpointerdown={(e) => onPointerDown(e, 1)}
					onpointerup={onPointerUp}
					onpointercancel={onPointerCancel}
					onclick={(e) => onTapKey(e, 1)}
					oncontextmenu={(e) => e.preventDefault()}
				></button>
			</div>

			<div class="slides">
				{#each [current] as slide (slide.id)}
					<div
						class="w-slide wt-{slide.theme}"
						in:enter={{ dir: direction, x: origin.x, y: origin.y }}
						out:leave={{ dir: direction, x: origin.x, y: origin.y }}
					>
						<slide.component
							{data}
							{name}
							onReplay={replay}
							{onClose}
							capture={captureSlide}
							onDownload={downloadSlide}
							{capturing}
						/>
					</div>
				{/each}
			</div>

			<div class="grain" aria-hidden="true" data-capture-ignore></div>

			<div class="chrome">
				<div class="bars" data-capture-ignore>
					{#each slides as slide, i (slide.id)}
						<button
							type="button"
							class="bar"
							onclick={() => jump(i)}
							aria-label={`Go to ${slide.label}`}
							aria-current={i === index ? 'step' : undefined}
						>
							<span
								class="fill"
								style="transform: scaleX({i < index ? 1 : i === index ? progress : 0})"
							></span>
						</button>
					{/each}
				</div>
				<div class="row">
					<div class="brand">
						<span class="logo" aria-hidden="true">
							<svg viewBox="0 0 24 24" width="14" height="14">
								<path
									fill="currentColor"
									d="M12 5v8.55c-.94-.54-2.1-.75-3.33-.32c-1.34.48-2.37 1.67-2.61 3.07a4.007 4.007 0 0 0 4.59 4.65c1.96-.31 3.35-2.11 3.35-4.1V7h2c1.1 0 2-.9 2-2s-.9-2-2-2h-2c-1.1 0-2 .9-2 2"
								/>
							</svg>
						</span>
						<span>Wrapped {data.year}</span>
					</div>
					<div class="controls" data-capture-ignore>
						{#if !isLast}
							<button
								type="button"
								class="icon-btn"
								onclick={() => (userPaused = !userPaused)}
								aria-label={userPaused ? 'Resume' : 'Pause'}
								title={userPaused ? 'Resume (P)' : 'Pause (P)'}
							>
								{#if userPaused}
									<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
										<path
											fill="currentColor"
											d="M8 17.175V6.825q0-.425.3-.713t.7-.287q.125 0 .263.037t.262.113l8.15 5.175q.225.15.338.375t.112.475t-.112.475t-.338.375l-8.15 5.175q-.125.075-.262.113T9 18.175q-.4 0-.7-.288t-.3-.712"
										/>
									</svg>
								{:else}
									<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
										<path
											fill="currentColor"
											d="M15 19q-.825 0-1.412-.587T13 17V7q0-.825.588-1.412T15 5h2q.825 0 1.413.588T19 7v10q0 .825-.587 1.413T17 19zm-8 0q-.825 0-1.412-.587T5 17V7q0-.825.588-1.412T7 5h2q.825 0 1.413.588T11 7v10q0 .825-.587 1.413T9 19z"
										/>
									</svg>
								{/if}
							</button>
						{/if}
						<button
							type="button"
							class="icon-btn"
							onclick={downloadSlide}
							disabled={capturing}
							aria-label="Download this slide"
							title="Download this slide"
						>
							{#if capturing}
								<span class="spinner" aria-hidden="true"></span>
							{:else}
								<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
									<path
										fill="currentColor"
										d="M12 15.575q-.2 0-.375-.062T11.3 15.3l-3.6-3.6q-.3-.3-.288-.7t.288-.7q.3-.3.713-.312t.712.287L11 12.15V5q0-.425.288-.712T12 4t.713.288T13 5v7.15l1.875-1.875q.3-.3.713-.288t.712.313q.275.3.288.7t-.288.7l-3.6 3.6q-.15.15-.325.213t-.375.062M6 20q-.825 0-1.412-.587T4 18v-2q0-.425.288-.712T5 15t.713.288T6 16v2h12v-2q0-.425.288-.712T19 15t.713.288T20 16v2q0 .825-.587 1.413T18 20z"
									/>
								</svg>
							{/if}
						</button>
						<button
							type="button"
							class="icon-btn"
							onclick={onClose}
							aria-label="Close Wrapped"
							title="Close (Esc)"
						>
							<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
								<path
									fill="currentColor"
									d="M6.4 19L5 17.6l5.6-5.6L5 6.4L6.4 5l5.6 5.6L17.6 5L19 6.4L13.4 12l5.6 5.6l-1.4 1.4l-5.6-5.6z"
								/>
							</svg>
						</button>
					</div>
				</div>
			</div>

			{#if userPaused && !isLast}
				<div class="paused-pill" data-capture-ignore transition:fade={{ duration: 180 }}>
					Paused
				</div>
			{/if}
		</div>

		<button
			type="button"
			class="side next"
			onclick={() => go(1)}
			disabled={isLast}
			aria-label="Next"
		>
			<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
				<path fill="currentColor" d="M16.175 13H4v-2h12.175l-5.6-5.6L12 4l8 8l-8 8l-1.425-1.4z" />
			</svg>
		</button>
	</div>

	<p class="hint">
		Tap or use <kbd>←</kbd> <kbd>→</kbd> to move · hold to pause
	</p>
</div>

<style>
	.wrapped-root {
		position: relative;
		display: flex;
		height: 100%;
		flex-direction: column;
		overflow: hidden;
		isolation: isolate;
	}

	.ambient {
		position: absolute;
		inset: 0;
		z-index: -1;
		overflow: hidden;
		background: rgb(var(--m3-scheme-surface));
	}

	.ambient img {
		position: absolute;
		inset: -10%;
		width: 120%;
		height: 120%;
		object-fit: cover;
		filter: blur(70px) saturate(1.3);
		opacity: 0.32;
	}

	.blob {
		position: absolute;
		width: 70vmax;
		height: 70vmax;
		border-radius: 999px;
		background-color: rgb(var(--ambient) / 0.45);
		filter: blur(90px);
		transition: background-color 900ms ease;
		animation: w-float 18s ease-in-out infinite;
	}

	.b1 {
		left: -25vmax;
		top: -30vmax;
		--fx: 8vmax;
		--fy: 6vmax;
	}

	.b2 {
		right: -30vmax;
		bottom: -35vmax;
		--fx: -6vmax;
		--fy: -8vmax;
		animation-duration: 22s;
		animation-delay: -6s;
	}

	.frame {
		display: flex;
		flex: 1;
		min-height: 0;
		align-items: center;
		justify-content: center;
		gap: 1.5rem;
		padding: 0;
		container-type: size;
	}

	@media (min-width: 768px) {
		.frame {
			padding: 1.25rem 1.5rem 0.5rem;
		}
	}

	.stage {
		--w: min(100cqw, 500px);
		position: relative;
		width: var(--w);
		height: 100cqh;
		flex: none;
		overflow: hidden;
		background: rgb(var(--m3-scheme-surface-container));
		container-type: size;
		user-select: none;
		-webkit-user-select: none;
		-webkit-touch-callout: none;
		touch-action: pan-y;
		transform: translateZ(0);
	}

	@media (min-width: 768px) {
		.stage {
			--w: min(100cqw - 9rem, 100cqh * 9 / 16, 520px);
			height: min(100cqh, var(--w) * 16 / 9);
			border-radius: 2rem;
			box-shadow:
				0 2rem 4rem -2rem rgb(0 0 0 / 0.45),
				0 0 0 1px rgb(var(--m3-scheme-outline-variant) / 0.25);
		}
	}

	.taps {
		position: absolute;
		inset: 0;
		z-index: 1;
		display: grid;
		grid-template-columns: 30% 1fr;
	}

	.tap {
		border: none;
		background: transparent;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
		touch-action: pan-y;
	}

	.tap:focus-visible {
		outline: none;
		box-shadow: inset 0 0 0 3px rgb(var(--chrome) / 0.6);
	}

	.slides {
		position: absolute;
		inset: 0;
		z-index: 2;
		pointer-events: none;
	}

	.grain {
		position: absolute;
		inset: 0;
		z-index: 3;
		pointer-events: none;
		opacity: 0.14;
		mix-blend-mode: overlay;
		background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0.5 0 0 0 0 0.5 0 0 0 0 0.5 0 0 0 1 0'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
	}

	.chrome {
		position: absolute;
		inset: 0 0 auto;
		z-index: 4;
		padding: calc(0.85rem + env(safe-area-inset-top, 0px)) 1rem 0;
		color: rgb(var(--chrome));
		transition:
			color 600ms ease,
			opacity 250ms ease;
		pointer-events: none;
	}

	.chrome::before {
		content: '';
		position: absolute;
		inset: 0 0 -1.5rem;
		z-index: -1;
		background: linear-gradient(rgb(var(--ambient) / 0.7), rgb(var(--ambient) / 0));
		transition: background 600ms ease;
	}

	.holding .chrome {
		opacity: 0;
	}

	.chrome button {
		pointer-events: auto;
	}

	.bars {
		display: flex;
		gap: 0.3rem;
	}

	.bar {
		position: relative;
		flex: 1;
		height: 1rem;
		border: none;
		padding: 0;
		background: transparent;
		cursor: pointer;
	}

	.bar::before,
	.fill {
		position: absolute;
		left: 0;
		right: 0;
		top: 50%;
		height: 3px;
		margin-top: -1.5px;
		border-radius: 999px;
	}

	.bar::before {
		content: '';
		background: rgb(var(--chrome) / 0.28);
		transition: background-color 600ms ease;
	}

	.fill {
		display: block;
		background: rgb(var(--chrome));
		transform-origin: left;
		transition: background-color 600ms ease;
	}

	.bar:focus-visible {
		outline: 2px solid rgb(var(--chrome));
		outline-offset: 1px;
		border-radius: 4px;
	}

	.row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-top: 0.35rem;
	}

	.brand {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-size: 0.85rem;
		font-weight: 800;
		font-variation-settings: 'wdth' 125;
	}

	.logo {
		display: grid;
		width: 1.6rem;
		height: 1.6rem;
		place-items: center;
		border-radius: 999px;
		background: rgb(var(--chrome));
		color: rgb(var(--ambient));
		transition:
			background-color 600ms ease,
			color 600ms ease;
	}

	.controls {
		display: flex;
		gap: 0.15rem;
		margin-right: -0.5rem;
	}

	.icon-btn {
		display: grid;
		width: 2.5rem;
		height: 2.5rem;
		place-items: center;
		border: none;
		border-radius: 999px;
		background: transparent;
		color: inherit;
		cursor: pointer;
		transition: background-color 200ms ease;
	}

	.icon-btn:disabled {
		cursor: progress;
	}

	.spinner {
		width: 1.1rem;
		height: 1.1rem;
		border: 2.5px solid currentColor;
		border-right-color: transparent;
		border-radius: 999px;
		animation: w-spin 700ms linear infinite;
		animation-play-state: running !important;
	}

	.icon-btn:hover,
	.icon-btn:focus-visible {
		background: rgb(var(--chrome) / 0.14);
		outline: none;
	}

	.paused-pill {
		position: absolute;
		left: 50%;
		top: calc(5.25rem + env(safe-area-inset-top, 0px));
		z-index: 5;
		translate: -50% 0;
		border-radius: 999px;
		padding: 0.35rem 0.85rem;
		background: rgb(var(--chrome) / 0.92);
		color: rgb(var(--ambient));
		font-size: 0.75rem;
		font-weight: 800;
		letter-spacing: 0.04em;
		text-transform: uppercase;
		pointer-events: none;
	}

	.side {
		display: none;
		flex: none;
		width: 3.25rem;
		height: 3.25rem;
		place-items: center;
		border: none;
		border-radius: 1.625rem;
		background: rgb(var(--m3-scheme-surface-container-highest) / 0.85);
		color: rgb(var(--m3-scheme-on-surface));
		cursor: pointer;
		backdrop-filter: blur(12px);
		transition:
			transform 250ms cubic-bezier(0.34, 1.56, 0.64, 1),
			background-color 200ms ease,
			opacity 200ms ease,
			border-radius 300ms ease;
	}

	@media (min-width: 768px) {
		.side {
			display: grid;
		}
	}

	.side:hover:not(:disabled) {
		background: rgb(var(--m3-scheme-primary));
		color: rgb(var(--m3-scheme-on-primary));
		border-radius: 1rem;
	}

	.side:active:not(:disabled) {
		transform: scale(0.92);
	}

	.side:disabled {
		opacity: 0;
		pointer-events: none;
	}

	.side:focus-visible {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: 2px;
	}

	.hint {
		display: none;
		margin: 0;
		padding: 0.25rem 0 0.75rem;
		text-align: center;
		font-size: 0.75rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
	}

	@media (min-width: 768px) {
		.hint {
			display: block;
		}
	}

	kbd {
		display: inline-grid;
		min-width: 1.4rem;
		height: 1.4rem;
		place-items: center;
		border-radius: 0.4rem;
		padding: 0 0.3rem;
		background: rgb(var(--m3-scheme-surface-container-highest));
		color: rgb(var(--m3-scheme-on-surface));
		font: inherit;
		font-size: 0.7rem;
		font-weight: 700;
	}
</style>
