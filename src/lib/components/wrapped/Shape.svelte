<script lang="ts">
	let {
		lobes = 8,
		depth = 0.1,
		color = 'rgb(var(--pop))',
		class: className = '',
		style = ''
	}: {
		lobes?: number;
		depth?: number;
		color?: string;
		class?: string;
		style?: string;
	} = $props();

	const d = $derived.by(() => {
		const steps = 180;
		const radius = 50 / (1 + depth);
		const points: string[] = [];
		for (let i = 0; i <= steps; i++) {
			const angle = (i / steps) * Math.PI * 2;
			const r = radius * (1 + depth * Math.cos(lobes * angle));
			const x = 50 + r * Math.cos(angle - Math.PI / 2);
			const y = 50 + r * Math.sin(angle - Math.PI / 2);
			points.push(`${x.toFixed(2)} ${y.toFixed(2)}`);
		}
		return `M${points.join('L')}Z`;
	});
</script>

<svg viewBox="0 0 100 100" class={className} {style} aria-hidden="true">
	<path {d} fill={color} />
</svg>
