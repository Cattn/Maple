<script lang="ts">
	import type { AppIdentity } from '#shared/types/app.ts';
	import { SERVER } from '#lib/api/urls.ts';
	import { PLAYER_ICONS } from '#lib/playerUi.ts';

	let { app }: { app: AppIdentity } = $props();

	const BUILT_IN: Record<string, string> = { 'maple-radio': PLAYER_ICONS.game };

	let brokenIcon = $state<string | null>(null);
	const source = $derived(app.icon?.startsWith('/') ? `${SERVER}${app.icon}` : app.icon);
	const glyph = $derived(BUILT_IN[app.clientId]);
	const letter = $derived([...app.name.trim()][0]?.toUpperCase() ?? '?');
</script>

{#if source && brokenIcon !== source}
	<img src={source} alt="" onerror={() => (brokenIcon = source)} />
{:else if glyph}
	<svg viewBox="0 0 24 24" aria-hidden="true">
		<path fill="currentColor" fill-rule="evenodd" d={glyph} />
	</svg>
{:else}
	<span class="letter" aria-hidden="true">{letter}</span>
{/if}

<style>
	img {
		width: 100%;
		height: 100%;
		border-radius: inherit;
		object-fit: cover;
	}

	svg {
		width: var(--app-glyph, 1.5rem);
		height: var(--app-glyph, 1.5rem);
	}

	.letter {
		font-size: calc(var(--app-glyph, 1.5rem) * 0.8);
		line-height: 1;
		font-weight: 800;
		font-variation-settings: 'wdth' 125;
	}
</style>
