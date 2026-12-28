<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { argbFromHex } from '@ktibow/material-color-utilities-nightly';
	import Artwork from '#lib/components/Artwork.svelte';
	import WaveSeek from '#lib/components/WaveSeek.svelte';
	import { formatTime, PLAYER_ICONS } from '#lib/playerUi.ts';
	import { COVER_SHAPES, COVER_SHAPE_VIEWBOX } from '#lib/shapes.ts';
	import { schemeColors, setThemeSettings, themeSettings, THEME_PRESETS } from '#lib/theme/theme.ts';
	import { ICONS } from './types';

	const SHAPE_NAMES = [
		'nine sided cookie',
		'four leaf clover',
		'flower',
		'six sided cookie',
		'puffy',
		'eight leaf clover',
		'gem',
		'four sided cookie'
	];
	const PREVIEW_LENGTH = 214;

	const shapeFor = (name: string) => COVER_SHAPES.find((shape) => shape.name === name)!.d;

	const swatches = $derived(
		THEME_PRESETS.map((preset, i) => ({
			...preset,
			shape: shapeFor(SHAPE_NAMES[i % SHAPE_NAMES.length]),
			colors: schemeColors(argbFromHex(preset.hex), $themeSettings.isDarkMode)
		}))
	);
	const selected = $derived($themeSettings.sourceColor.toLowerCase());
	const custom = $derived(!THEME_PRESETS.some((preset) => preset.hex === selected));

	let position = $state(72);
	let reveal: ViewTransition | undefined;

	onMount(() => {
		const timer = setInterval(() => (position = (position + 1) % PREVIEW_LENGTH), 1000);
		return () => clearInterval(timer);
	});

	function apply(next: { sourceColor?: string; isDarkMode?: boolean }, source: HTMLElement) {
		const update = () => setThemeSettings(next, { persist: true });
		if (!document.startViewTransition) {
			update();
			return;
		}
		const rect = (source.closest('label') ?? source).getBoundingClientRect();
		const x = rect.left + rect.width / 2;
		const y = rect.top + rect.height / 2;
		const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
		const root = document.documentElement;
		root.classList.add('theme-reveal');
		const transition = document.startViewTransition(async () => {
			update();
			await tick();
		});
		reveal = transition;
		transition.ready
			.then(() =>
				root.animate(
					{
						clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`]
					},
					{
						duration: 650,
						easing: 'cubic-bezier(0.2, 0, 0, 1)',
						pseudoElement: '::view-transition-new(root)'
					}
				)
			)
			.catch(() => {});
		void transition.finished.finally(() => {
			if (reveal === transition) root.classList.remove('theme-reveal');
		});
	}
</script>

{#snippet icon(d: string)}
	<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" {d} /></svg>
{/snippet}

<div class="ob-grid look">
	<div class="ob-copy">
		<h1 class="ob-title w-display w-rise" style="--d: 150ms" tabindex="-1">Make it yours</h1>
		<p class="ob-lead w-rise" style="--d: 260ms">
			Choose a theme color. You can change it later in Settings.
		</p>

		<div class="ob-panel choices w-rise" style="--d: 380ms">
			<fieldset class="swatches">
				<legend class="sr-only">Accent color</legend>
				{#each swatches as swatch (swatch.hex)}
					<label
						class="swatch"
						title={swatch.name}
						style="--swatch: {swatch.colors['--m3-scheme-primary']}; --on-swatch: {swatch.colors[
							'--m3-scheme-on-primary'
						]}"
					>
						<input
							type="radio"
							name="accent"
							class="sr-only"
							aria-label={swatch.name}
							checked={selected === swatch.hex}
							onchange={(e) => apply({ sourceColor: swatch.hex }, e.currentTarget)}
						/>
						<svg class="blob" viewBox={COVER_SHAPE_VIEWBOX} aria-hidden="true">
							<path d={swatch.shape} />
						</svg>
						<span class="check">{@render icon(PLAYER_ICONS.check)}</span>
					</label>
				{/each}
			</fieldset>

			<div class="options">
				<fieldset class="modes">
					<legend class="sr-only">Appearance</legend>
					<label class="mode">
						<input
							type="radio"
							name="mode"
							class="sr-only"
							checked={!$themeSettings.isDarkMode}
							onchange={(e) => apply({ isDarkMode: false }, e.currentTarget)}
						/>
						{@render icon(ICONS.sun)}
						Light
					</label>
					<label class="mode">
						<input
							type="radio"
							name="mode"
							class="sr-only"
							checked={$themeSettings.isDarkMode}
							onchange={(e) => apply({ isDarkMode: true }, e.currentTarget)}
						/>
						{@render icon(ICONS.moon)}
						Dark
					</label>
				</fieldset>
				<label class={['mode custom', custom && 'on']}>
					<input
						type="color"
						value={selected}
						aria-label="Custom color"
						oninput={(e) =>
							setThemeSettings({ sourceColor: e.currentTarget.value }, { persist: true })}
					/>
					{@render icon(ICONS.palette)}
					Custom
				</label>
			</div>
		</div>
	</div>

	<div class="preview" aria-hidden="true" inert>
		<div class="player w-pop" style="--d: 300ms">
			<Artwork label="Maple Mix" lazy={false} class="cover" />
			<div class="text">
				<p class="title">Song Name</p>
				<p class="artist">Artist Name</p>
			</div>
			<div>
				<WaveSeek value={position} max={PREVIEW_LENGTH} playing />
				<div class="times">
					<span>{formatTime(position)}</span>
					<span>{formatTime(PREVIEW_LENGTH)}</span>
				</div>
			</div>
			<div class="controls">
				<span class="toggle">{@render icon(PLAYER_ICONS.shuffle)}</span>
				<div class="group">
					<span class="skip prev">{@render icon(PLAYER_ICONS.previous)}</span>
					<span class="play">{@render icon(PLAYER_ICONS.pause)}</span>
					<span class="skip next">{@render icon(PLAYER_ICONS.next)}</span>
				</div>
				<span class="toggle on">{@render icon(PLAYER_ICONS.repeat)}</span>
			</div>
		</div>
	</div>
</div>

<style>
	.choices {
		justify-self: start;
		margin-top: 0.5rem;
	}

	fieldset {
		min-width: 0;
		margin: 0;
		padding: 0;
		border: none;
	}

	.swatches {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 0.5rem;
	}

	.swatch {
		position: relative;
		display: grid;
		aspect-ratio: 1;
		max-height: 6rem;
		place-items: center;
		justify-self: center;
		cursor: pointer;
		border-radius: 1.5rem;
		-webkit-tap-highlight-color: transparent;
	}

	.swatch > * {
		grid-area: 1 / 1;
	}

	.blob {
		width: 100%;
		height: 100%;
		fill: rgb(var(--swatch));
		scale: 0.84;
		transition:
			scale var(--m3-util-easing-spatial),
			rotate var(--m3-util-easing-slow-spatial);
	}

	@media (hover: hover) {
		.swatch:hover .blob {
			scale: 0.94;
		}
	}

	.swatch:has(:checked) .blob {
		scale: 1.06;
		rotate: 45deg;
	}

	.swatch:active .blob {
		scale: 0.78;
	}

	.swatch:has(:focus-visible) {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: 2px;
	}

	.check {
		position: relative;
		display: grid;
		width: 2rem;
		height: 2rem;
		color: rgb(var(--on-swatch));
		opacity: 0;
		scale: 0.4;
		transition:
			scale var(--m3-util-easing-spatial),
			opacity var(--m3-util-easing);
	}

	.swatch:has(:checked) .check {
		opacity: 1;
		scale: 1;
	}

	.options {
		display: flex;
		gap: 0.5rem;
	}

	.modes {
		display: flex;
		flex: 2;
		gap: 0.25rem;
	}

	.mode {
		position: relative;
		display: flex;
		min-width: 0;
		height: 3rem;
		flex: 1;
		align-items: center;
		justify-content: center;
		gap: 0.5rem;
		padding-inline: 0.75rem;
		border-radius: 0.625rem;
		background: rgb(var(--m3-scheme-surface-container-highest));
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.875rem;
		font-weight: 700;
		cursor: pointer;
		transition:
			border-radius var(--m3-util-easing-fast-spatial),
			background-color var(--m3-util-easing),
			color var(--m3-util-easing);
		-webkit-tap-highlight-color: transparent;
	}

	.mode svg {
		flex: none;
		width: 1.25rem;
		height: 1.25rem;
	}

	.modes .mode:first-of-type {
		border-radius: 1.5rem 0.625rem 0.625rem 1.5rem;
	}

	.modes .mode:last-of-type {
		border-radius: 0.625rem 1.5rem 1.5rem 0.625rem;
	}

	.modes .mode:has(:checked),
	.mode.custom {
		border-radius: 1.5rem;
	}

	.mode:has(:checked),
	.mode.custom.on {
		background: rgb(var(--m3-scheme-primary));
		color: rgb(var(--m3-scheme-on-primary));
	}

	.mode:has(:focus-visible) {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: 2px;
	}

	.mode.custom input {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		opacity: 0;
		cursor: pointer;
	}

	.preview {
		display: none;
		justify-content: center;
	}

	.player {
		display: flex;
		width: min(100%, 23rem, 100vh - 25rem);
		min-width: 17rem;
		flex-direction: column;
		gap: 1rem;
		padding: 1.25rem;
		border-radius: 2.5rem;
		background: rgb(var(--m3-scheme-surface-container));
		color: rgb(var(--m3-scheme-on-surface));
		rotate: 3deg;
		box-shadow: 0 2rem 4rem -2rem rgb(0 0 0 / 0.45);
	}

	.player :global(.cover) {
		width: 100%;
		aspect-ratio: 1;
		border-radius: 1.75rem;
	}

	.title,
	.artist {
		overflow: hidden;
		margin: 0;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.title {
		color: rgb(var(--m3-scheme-primary));
		font-size: 1.375rem;
		line-height: 1.75rem;
		font-weight: 1000;
		font-variation-settings:
			'wdth' 140,
			'GRAD' 82,
			'YTLC' 514;
	}

	.artist {
		font-size: 1.125rem;
		line-height: 1.5rem;
		font-weight: 650;
		font-variation-settings:
			'slnt' -7,
			'wdth' 60,
			'GRAD' 100;
	}

	.times {
		display: flex;
		justify-content: space-between;
		margin-top: 0.25rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.75rem;
		line-height: 1rem;
		font-variant-numeric: tabular-nums;
	}

	.controls,
	.group {
		display: flex;
		align-items: center;
	}

	.controls {
		gap: 0.625rem;
	}

	.group {
		flex: 1;
		gap: 0.25rem;
	}

	.controls span {
		display: grid;
		place-items: center;
	}

	.controls svg {
		width: 1.375rem;
		height: 1.375rem;
	}

	.toggle {
		width: 2.5rem;
		height: 2.5rem;
		border-radius: 1.25rem;
		color: rgb(var(--m3-scheme-on-surface-variant));
	}

	.toggle.on {
		border-radius: 0.75rem;
		background: rgb(var(--m3-scheme-primary));
		color: rgb(var(--m3-scheme-on-primary));
	}

	.skip {
		height: 3rem;
		flex: 1;
		background: rgb(var(--m3-scheme-secondary-container));
		color: rgb(var(--m3-scheme-on-secondary-container));
	}

	.prev {
		border-radius: 1.5rem 0.5rem 0.5rem 1.5rem;
	}

	.next {
		border-radius: 0.5rem 1.5rem 1.5rem 0.5rem;
	}

	.play {
		height: 3.5rem;
		flex: 1.6;
		border-radius: 1rem;
		background: rgb(var(--m3-scheme-primary));
		color: rgb(var(--m3-scheme-on-primary));
	}

	@media (min-width: 60rem) {
		.preview {
			display: flex;
		}
	}

	@media (min-width: 60rem) and (max-height: 46rem) {
		.swatch {
			height: 3.5rem;
		}
	}

	@media (max-width: 24rem) {
		.mode {
			gap: 0.25rem;
			padding-inline: 0.375rem;
			font-size: 0.8125rem;
		}
	}
</style>
