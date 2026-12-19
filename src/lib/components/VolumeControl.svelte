<script module lang="ts">
	let lastVolume = 100;
</script>

<script lang="ts">
	import { audioPlayer } from '$lib/store';
	import { setVolumeLevel } from '$lib/player';
	import { PLAYER_ICONS as ICONS, press } from '$lib/playerUi';

	let { responsive = false }: { responsive?: boolean } = $props();

	const volume = $derived($audioPlayer.volume ?? 100);
	const volumeIcon = $derived(
		volume <= 0 ? ICONS.volumeOff : volume < 50 ? ICONS.volumeDown : ICONS.volumeUp
	);

	function toggleMute() {
		if (volume > 0) {
			lastVolume = volume;
			setVolumeLevel(0);
		} else {
			setVolumeLevel(lastVolume > 0 ? lastVolume : 50);
		}
	}
</script>

<div class={['volume', responsive && 'responsive']}>
	<button
		type="button"
		use:press
		class="mute focus-none"
		aria-label={volume > 0 ? 'Mute' : 'Unmute'}
		title={volume > 0 ? 'Mute' : 'Unmute'}
		onclick={toggleMute}
	>
		<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d={volumeIcon} /></svg>
	</button>
	<div class="volume-track" style:--p={volume / 100}>
		<input
			type="range"
			class="focus-none"
			aria-label="Volume"
			min={0}
			max={100}
			step={1}
			value={volume}
			oninput={(e) => setVolumeLevel(Number(e.currentTarget.value))}
		/>
		<span class="v-active" aria-hidden="true"></span>
		<span class="v-rest" aria-hidden="true"></span>
		<span class="v-thumb" aria-hidden="true"></span>
	</div>
</div>

<style>
	.volume {
		display: flex;
		align-items: center;
		gap: 0.375rem;
	}

	.mute {
		position: relative;
		display: grid;
		flex: none;
		width: 2.5rem;
		height: 2.5rem;
		place-items: center;
		border: none;
		border-radius: 1.25rem;
		background: none;
		color: rgb(var(--m3-scheme-on-surface-variant));
		cursor: pointer;
		isolation: isolate;
		outline: none;
		-webkit-tap-highlight-color: transparent;
		transition:
			border-radius var(--m3-util-easing-fast-spatial),
			color var(--m3-util-easing);
	}

	.mute::before {
		content: '';
		position: absolute;
		inset: 0;
		z-index: -1;
		border-radius: inherit;
		background: currentColor;
		opacity: 0;
		transition: opacity var(--m3-util-easing);
	}

	.mute:hover::before {
		opacity: 0.08;
	}

	.mute:global([data-pressed]) {
		border-radius: 0.5rem;
	}

	.mute:global([data-pressed])::before {
		opacity: 0.12;
	}

	.mute:focus-visible {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: 2px;
	}

	.mute svg {
		width: 1.25rem;
		height: 1.25rem;
	}

	.volume-track {
		--x: calc(var(--p) * (100% - 4px));
		position: relative;
		width: var(--volume-width, 8rem);
		height: 2.5rem;
	}

	.responsive .volume-track {
		display: none;
		width: 6.5rem;
	}

	input[type='range'] {
		position: absolute;
		inset: 0;
		z-index: 2;
		width: 100%;
		height: 100%;
		margin: 0;
		opacity: 0;
		appearance: none;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	input[type='range']::-webkit-slider-thumb {
		width: 4px;
		height: 1.25rem;
		appearance: none;
	}

	input[type='range']::-moz-range-thumb {
		width: 4px;
		height: 1.25rem;
		border: none;
	}

	.v-active,
	.v-rest {
		position: absolute;
		top: 50%;
		height: 0.75rem;
		margin-top: -0.375rem;
		pointer-events: none;
	}

	.v-active {
		left: 0;
		width: max(0px, calc(var(--x) - 6px));
		border-radius: 0.375rem 2px 2px 0.375rem;
		background: rgb(var(--m3-scheme-primary));
	}

	.v-rest {
		right: 0;
		left: min(100%, calc(var(--x) + 10px));
		border-radius: 2px 0.375rem 0.375rem 2px;
		background: rgb(var(--m3-scheme-secondary-container));
	}

	.v-thumb {
		position: absolute;
		top: 50%;
		left: var(--x);
		width: 4px;
		height: 1.75rem;
		margin-top: -0.875rem;
		border-radius: 2px;
		background: rgb(var(--m3-scheme-primary));
		pointer-events: none;
		transition:
			height var(--m3-util-easing-fast-spatial),
			margin var(--m3-util-easing-fast-spatial),
			width var(--m3-util-easing-fast);
	}

	.volume-track:hover .v-thumb {
		height: 2rem;
		margin-top: -1rem;
	}

	.volume-track:active .v-thumb {
		width: 2px;
		margin-left: -1px;
	}

	input:focus-visible ~ .v-thumb {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: 3px;
	}

	@media (min-width: 64rem) {
		.responsive .volume-track {
			display: block;
		}
	}

	@media (min-width: 80rem) {
		.responsive .volume-track {
			width: 8rem;
		}
	}
</style>
