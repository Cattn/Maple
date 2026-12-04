<script lang="ts">
	import { onMount } from 'svelte';
	import { FINISH_EVENT } from './types';

	let {
		value,
		duration = 1800,
		delay = 0,
		decimals = 0
	}: { value: number; duration?: number; delay?: number; decimals?: number } = $props();

	let display = $state(0);

	const format = (n: number) =>
		n.toLocaleString(undefined, {
			minimumFractionDigits: decimals,
			maximumFractionDigits: decimals
		});

	onMount(() => {
		const target = value;
		if (duration <= 0) {
			display = target;
			return;
		}
		let frame = 0;
		let start = 0;
		const tick = (now: number) => {
			if (!start) start = now;
			const t = Math.min(1, (now - start) / duration);
			const eased = t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
			display = target * eased;
			if (t < 1) frame = requestAnimationFrame(tick);
		};
		const timer = setTimeout(() => {
			frame = requestAnimationFrame(tick);
		}, delay);
		const finish = () => {
			clearTimeout(timer);
			cancelAnimationFrame(frame);
			display = target;
		};
		window.addEventListener(FINISH_EVENT, finish);
		return () => {
			clearTimeout(timer);
			cancelAnimationFrame(frame);
			window.removeEventListener(FINISH_EVENT, finish);
		};
	});
</script>

<span class="count" aria-label={format(value)}>{format(display)}</span>

<style>
	.count {
		font-variant-numeric: tabular-nums;
	}
</style>
