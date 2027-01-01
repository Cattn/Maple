<script lang="ts">
	import Banner from './Banner.svelte';
	import { artistTotals } from '#lib/artists.ts';
	import { tracks } from '#lib/global.svelte.ts';
	import { ICONS as GLYPHS } from '#lib/components/onboarding/types.ts';
	import { countSongs } from '#lib/home.ts';
	import { stats } from '#lib/store.ts';

	const year = new Date().getFullYear();
	const listened = $derived(Math.floor($stats.secondsListened / 60));
	const hours = $derived(Math.floor(listened / 60));
	const total = $derived(
		hours >= 2 ? `${hours.toLocaleString()} hours` : `${listened.toLocaleString()} minutes`
	);
	const songs = $derived(countSongs($stats.uniqueSongIds.length));
	const artist = $derived(
		Object.entries(artistTotals($stats.perArtistSeconds, tracks())).reduce(
			(top, entry) => (entry[1] > top[1] ? entry : top),
			['', 0] as [string, number]
		)[0]
	);
</script>

<Banner
	path="/wrapped"
	icon={GLYPHS.note}
	title="Maple Wrapped {year}"
	line={[total, songs, artist && `Mostly ${artist}`].filter(Boolean).join(' · ')}
	accent
	class="wrapped-banner"
/>
