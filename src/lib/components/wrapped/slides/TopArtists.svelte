<script lang="ts">
	import Art from '../Art.svelte';
	import type { SlideProps } from '../types';

	let { data }: SlideProps = $props();

	const max = $derived(Math.max(...data.topArtists.map((a) => a.seconds || a.plays), 1));
	const metric = (seconds: number, plays: number) =>
		seconds >= 60
			? `${Math.round(seconds / 60).toLocaleString()} min`
			: `${plays.toLocaleString()} plays`;
</script>

<div class="w-body top-artists">
	<p class="w-eyebrow w-rise" style="--d: 100ms">On heavy rotation</p>
	<h2 class="heading w-display w-stretch" style="--d: 250ms">Your top artists</h2>

	<ol class="list">
		{#each data.topArtists as artist, i (artist.name)}
			<li class="row w-from-right" class:first={i === 0} style="--d: {650 + i * 170}ms">
				<span class="rank w-condensed">{i + 1}</span>
				<div class="avatar">
					<Art path={artist.image} alt={artist.name} kind="artist" class="avatar-art" />
				</div>
				<div class="info">
					<p class="name w-truncate">{artist.name}</p>
					<div class="track">
						<span
							class="fill w-grow-x"
							style="--d: {1000 + i * 170}ms; --t: 1400ms; width: {Math.max(
								8,
								((artist.seconds || artist.plays) / max) * 100
							)}%"
						></span>
					</div>
				</div>
				<span class="metric">{metric(artist.seconds, artist.plays)}</span>
			</li>
		{/each}
	</ol>

	<p class="footer w-muted w-rise" style="--d: {900 + data.topArtists.length * 170}ms">
		{data.uniqueArtists.toLocaleString()}
		{data.uniqueArtists === 1 ? 'artist' : 'artists'} made your year.
	</p>
</div>

<style>
	.top-artists {
		gap: 1.2cqh;
	}

	.heading {
		font-size: min(13cqw, 8cqh);
		margin-bottom: 2cqh;
	}

	.list {
		display: flex;
		flex: 1;
		flex-direction: column;
		justify-content: center;
		gap: 1.6cqh;
		margin: 0;
		padding: 0;
		list-style: none;
		min-height: 0;
	}

	.row {
		display: grid;
		grid-template-columns: 2.2em auto 1fr auto;
		align-items: center;
		gap: 3.2cqw;
		font-size: max(0.9rem, 4.2cqw);
	}

	.rank {
		font-size: 2.1em;
		text-align: center;
		color: rgb(var(--fg) / 0.55);
	}

	.first .rank {
		color: rgb(var(--accent));
	}

	.avatar {
		width: min(15cqw, 9cqh);
		aspect-ratio: 1;
		border-radius: 999px;
		overflow: hidden;
		box-shadow: 0 0.5rem 1rem -0.5rem rgb(0 0 0 / 0.4);
	}

	.first .avatar {
		width: min(19cqw, 11cqh);
		outline: 3px solid rgb(var(--accent));
		outline-offset: 3px;
	}

	.avatar :global(.avatar-art) {
		width: 100%;
		height: 100%;
	}

	.info {
		min-width: 0;
	}

	.name {
		font-weight: 800;
		font-variation-settings: 'wdth' 115;
	}

	.first .name {
		font-size: 1.15em;
	}

	.track {
		height: 0.35rem;
		margin-top: 0.45rem;
		border-radius: 999px;
		background: rgb(var(--fg) / 0.12);
		overflow: hidden;
	}

	.fill {
		display: block;
		height: 100%;
		border-radius: 999px;
		background: rgb(var(--accent));
	}

	.metric {
		font-size: 0.75em;
		font-weight: 700;
		opacity: 0.8;
		white-space: nowrap;
	}

	.footer {
		font-size: max(0.85rem, 3.7cqw);
		font-weight: 600;
	}
</style>
