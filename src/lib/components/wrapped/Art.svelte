<script lang="ts">
	import Artwork from '$lib/components/Artwork.svelte';

	let {
		path,
		alt = '',
		label,
		kind = 'song',
		class: className = ''
	}: {
		path?: string;
		alt?: string;
		label?: string;
		kind?: 'song' | 'artist' | 'album';
		class?: string;
	} = $props();
</script>

<Artwork
	{path}
	{alt}
	label={label ?? alt}
	kind={kind === 'song' ? 'album' : kind}
	lazy={false}
	class={className}
/>
