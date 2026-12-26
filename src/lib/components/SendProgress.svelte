<script lang="ts">
	import type { Readable } from 'svelte/store';
	import { LinearProgress } from 'm3-svelte';
	import type { SendingProgress } from '#lib/devices.ts';

	let { progress }: { progress: Readable<SendingProgress | undefined> } = $props();
</script>

{#if $progress}
	<div class="mt-1.5 flex flex-col gap-1.5">
		<LinearProgress percent={$progress.percent} />
		<span>{$progress.text}</span>
	</div>
{/if}
