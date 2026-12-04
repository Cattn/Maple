<script lang="ts">
	import Art from '../Art.svelte';
	import type { SlideProps } from '../types';

	let { data }: SlideProps = $props();

	const first = $derived(data.firstSong!);
	const date = $derived(
		new Date(first.date).toLocaleDateString(undefined, {
			month: 'long',
			day: 'numeric',
			year: 'numeric'
		})
	);
	const time = $derived(
		new Date(first.date).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
	);
</script>

<div class="w-body first">
	<p class="w-eyebrow w-rise" style="--d: 150ms">Where it all began</p>
	<h2 class="w-lead w-rise headline" style="--d: 300ms">The first song you played on Maple was</h2>

	<div class="polaroid-wrap">
		<div class="ghost g2 w-fade" style="--d: 1100ms"></div>
		<div class="ghost g1 w-fade" style="--d: 950ms"></div>
		<div class="polaroid w-drop" style="--d: 700ms; --r0: -18deg; --r: -4deg">
			<Art
				path={first.song.image}
				alt={first.song.title}
				label={first.song.album || first.song.title}
				kind="album"
				class="photo"
			/>
			<div class="caption">
				<p class="title w-display w-truncate">{first.song.title}</p>
				<p class="artist w-truncate">{first.song.artist}</p>
			</div>
		</div>
	</div>

	<div class="stamp w-rise" style="--d: 1700ms">
		<span class="w-chip">{date}</span>
		<span class="w-chip w-chip-ghost">{time}</span>
	</div>
</div>

<style>
	.first {
		gap: 1.5cqh;
	}

	.headline {
		max-width: 85%;
	}

	.polaroid-wrap {
		position: relative;
		display: grid;
		flex: 1;
		place-items: center;
		min-height: 0;
	}

	.polaroid,
	.ghost {
		grid-area: 1 / 1;
		width: min(66cqw, 44cqh);
		border-radius: 1.25rem;
	}

	.ghost {
		aspect-ratio: 0.82;
		background: rgb(var(--pop));
	}

	.g1 {
		transform: rotate(7deg) translateX(4cqw);
	}

	.g2 {
		transform: rotate(14deg) translateX(9cqw);
		background: rgb(var(--pop-2));
	}

	.polaroid {
		padding: 3cqw 3cqw 0;
		background: rgb(var(--m3-scheme-surface-container-lowest));
		color: rgb(var(--m3-scheme-on-surface));
		box-shadow: 0 1.5rem 3rem -1rem rgb(0 0 0 / 0.35);
	}

	.polaroid :global(.photo) {
		aspect-ratio: 1;
		width: 100%;
		border-radius: 0.75rem;
	}

	.caption {
		padding: 3cqw 1cqw 4cqw;
	}

	.title {
		font-size: max(1rem, 5.6cqw);
		line-height: 1.1;
	}

	.artist {
		margin-top: 0.3em;
		font-size: max(0.8rem, 3.6cqw);
		color: rgb(var(--m3-scheme-on-surface-variant));
	}

	.stamp {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
</style>
