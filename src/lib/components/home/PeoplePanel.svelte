<script lang="ts">
	import { untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { resolve } from '$app/paths';
	import { formatArtists } from '#lib/artists.ts';
	import AppIcon from '#lib/components/AppIcon.svelte';
	import Shape from '#lib/components/wrapped/Shape.svelte';
	import { ICONS as GLYPHS } from '#lib/components/onboarding/types.ts';
	import { UserManager } from '#lib/api/UserManager.ts';
	import { SERVER } from '#lib/api/urls.ts';
	import { connectDevices, connectTarget, matchTracks } from '#lib/connect.ts';
	import { countSongs, friendActivity, playInAlbum, shortAgo, type Library } from '#lib/home.ts';
	import { viewPlaying, viewSong } from '#lib/nowPlaying.ts';
	import { PLAYER_ICONS as ICONS, deviceIcon, press } from '#lib/playerUi.ts';
	import { refreshFriends, refreshRequests } from '#lib/refreshFriends.ts';
	import { friends, isLoggedIn, pendingRequests } from '#lib/store.ts';
	import { switchDevice } from '#lib/switching.ts';
	import { toast } from '#lib/toast.ts';
	import type { Profile, Song } from '#lib/types/index.ts';

	let {
		library,
		now,
		showDevices = true,
		onDevice
	}: {
		library: Library;
		now: number;
		showDevices?: boolean;
		onDevice?: () => void;
	} = $props();

	const MAX_DEVICES = 3;
	const MAX_FRIENDS = 4;

	const brokenPhotos = new SvelteSet<string>();
	let accepting = $state(false);
	let matches = $state.raw<Record<string, Song>>({});

	const devices = $derived(
		(showDevices ? [...$connectDevices] : [])
			.sort(
				(a, b) =>
					Number(b.device.id === $connectTarget) - Number(a.device.id === $connectTarget) ||
					Number(!!b.state?.playing) - Number(!!a.state?.playing) ||
					Number(!!a.device.app) - Number(!!b.device.app)
			)
			.slice(0, MAX_DEVICES)
	);
	const featured = $derived(
		$connectTarget ??
			($viewSong.id
				? null
				: $connectDevices.find(({ state }) => state?.playing && state.track)?.device.id)
	);
	const request = $derived($pendingRequests.incoming[0]);
	const listeners = $derived(
		friendActivity($friends).slice(
			0,
			MAX_FRIENDS - (request ? 1 : 0) - Math.max(0, devices.length - 1)
		)
	);
	const signature = $derived(
		listeners.map(({ friend, track }) => `${friend.id}\0${track.title}\0${track.artist}`).join('\n')
	);

	$effect(() => {
		void signature;
		void library.tracks;
		const wanted = untrack(() => listeners);
		if (!wanted.length || !library.tracks.length) {
			matches = {};
			return;
		}
		let stale = false;
		matchTracks(
			wanted.map(({ track }) => ({
				id: '',
				title: track.title,
				artist: track.artist,
				album: track.album,
				duration: track.duration ?? 0
			}))
		)
			.then((songs) => {
				if (stale) return;
				matches = Object.fromEntries(
					wanted.flatMap(({ friend }, i) => (songs[i] ? [[friend.id, songs[i]]] : []))
				);
			})
			.catch((error) => console.error('Unable to match friends’ songs:', error));
		return () => {
			stale = true;
		};
	});

	function pickDevice(id: string, selected: boolean) {
		if (!onDevice) return switchDevice(selected ? null : id);
		onDevice();
		if (!selected) return switchDevice(id);
	}

	const nameOf = (profile: Profile) => profile.name?.trim() || profile.username;

	async function accept(profile: Profile) {
		if (accepting) return;
		accepting = true;
		const result = await UserManager.acceptRequest(profile.id);
		if ('error' in result) toast.error(result.error);
		await Promise.all([refreshRequests(), refreshFriends()]);
		accepting = false;
	}
</script>

{#snippet icon(d: string)}
	<svg viewBox="0 0 24 24" aria-hidden="true"
		><path fill="currentColor" fill-rule="evenodd" {d} /></svg
	>
{/snippet}

{#snippet eq(paused: boolean)}
	<span class={['hm-eq', paused && 'paused']} aria-hidden="true"
		><span></span><span></span><span></span></span
	>
{/snippet}

{#snippet avatar(profile: Profile)}
	<span class="avatar" aria-hidden="true">
		{#if brokenPhotos.has(profile.id)}
			{nameOf(profile)[0]?.toUpperCase()}
		{:else}
			<img
				src="{SERVER}/public/get/pfp/{encodeURIComponent(profile.id)}"
				alt=""
				onerror={() => brokenPhotos.add(profile.id)}
			/>
		{/if}
	</span>
{/snippet}

{#if !$isLoggedIn}
	<section class="join" aria-labelledby="join-heading">
		<div class="join-art" aria-hidden="true">
			<Shape
				lobes={8}
				depth={0.1}
				color="rgb(var(--m3-scheme-secondary-container))"
				class="join-shape"
			/>
			<svg viewBox="0 0 24 24"><path fill="currentColor" d={GLYPHS.people} /></svg>
		</div>
		<div class="join-copy">
			<h2 class="hm-title" id="join-heading">Friends and devices</h2>
		</div>
		<div class="hm-group">
			<a href={resolve('/login')} use:press class="ob-btn hm-btn primary focus-none">Sign in</a>
			<a href={resolve('/register')} use:press class="ob-btn hm-btn focus-none">Create account</a>
		</div>
	</section>
{:else}
	<section class="hm-panel people" aria-label={showDevices ? 'Devices and friends' : 'Friends'}>
		{#if devices.length}
			<div class="block">
				<div class="hm-head">
					<h2 class="hm-title">Devices</h2>
				</div>
				<ul>
					{#each devices as { device, state: playback } (device.id)}
						{@const selected = $connectTarget === device.id}
						<li>
							<button
								type="button"
								class={['hm-row row focus-none', selected && 'selected']}
								aria-pressed={selected}
								aria-label="{selected
									? onDevice
										? 'Show controls for'
										: 'Stop controlling'
									: 'Control'} {device.name}"
								onclick={() => pickDevice(device.id, selected)}
							>
								<span class="device">
									{#if device.app}<AppIcon app={device.app} />{:else}{@render icon(
											deviceIcon(device.deviceType)
										)}{/if}
								</span>
								<span class="hm-text">
									<span class="hm-name">{device.name}</span>
									<span class="line">
										{#if playback?.track && device.id !== featured}{@render eq(
												!playback.playing
											)}{/if}
										<span class="hm-sub"
											>{playback?.track
												? `${playback.track.title} · ${formatArtists(playback.track.artist)}`
												: device.trackCount
													? `Idle, ${countSongs(device.trackCount)}`
													: 'Idle'}</span
										>
									</span>
								</span>
							</button>
						</li>
					{/each}
				</ul>
			</div>
		{/if}

		{#if listeners.length || request}
			<div class="block">
				<div class="hm-head">
					<h2 class="hm-title">Friends</h2>
					{#if $friends.length}
						<a class="hm-more focus-none" href={resolve('/friends')}>See all</a>
					{/if}
				</div>
				{#if request}
					<div class="row request">
						{@render avatar(request)}
						<span class="hm-text">
							<span class="hm-name">{nameOf(request)}</span>
							<span class="hm-sub">Wants to be friends</span>
						</span>
						<button
							type="button"
							use:press
							class="ob-btn small hm-btn primary focus-none"
							disabled={accepting}
							onclick={() => accept(request)}
						>
							Accept
						</button>
					</div>
				{/if}
				{#if listeners.length}
					<ul>
						{#each listeners as { friend, track, live, at } (friend.id)}
							{@const match = matches[friend.id]}
							{@const current = !!match && $viewSong.id === match.id}
							<li>
								<svelte:element
									this={match ? 'button' : 'a'}
									type={match ? 'button' : undefined}
									href={match ? undefined : resolve('/friends')}
									role={match ? 'button' : 'link'}
									tabindex="0"
									class={['hm-row row focus-none', match && 'playable']}
									aria-label={match
										? `Play ${match.title}, which ${nameOf(friend)} ${live ? 'is playing' : 'played'}`
										: undefined}
									onclick={match ? () => void playInAlbum(match, library) : undefined}
								>
									{@render avatar(friend)}
									<span class="hm-text">
										<span class="hm-name">{nameOf(friend)}</span>
										<span class="line">
											{#if live}{@render eq(current && !$viewPlaying)}{/if}
											<span class="hm-sub">{track.title} · {formatArtists(track.artist)}</span>
										</span>
									</span>
									<span class="state">
										{#if !live}<span class="ago">{shortAgo(at, now)}</span>{/if}
										{#if match}<span class="play">{@render icon(ICONS.play)}</span>{/if}
									</span>
								</svelte:element>
							</li>
						{/each}
					</ul>
				{/if}
			</div>
		{/if}
	</section>
{/if}

<style>
	.people {
		gap: 0.25rem;
		padding-bottom: 0.625rem;
	}

	.block {
		min-width: 0;
	}

	ul {
		margin: 0;
		padding: 0 0.75rem;
		list-style: none;
	}

	.row {
		grid-template-columns: 2.75rem minmax(0, 1fr) auto;
	}

	.request {
		display: grid;
		align-items: center;
		gap: 0.75rem;
		margin: 0 0.75rem;
		padding: 0.375rem;
	}

	.row.selected {
		background: rgb(var(--m3-scheme-primary-container));
		color: rgb(var(--m3-scheme-on-primary-container));
	}

	.selected :is(.hm-sub, .hm-eq) {
		color: inherit;
	}

	.device,
	.avatar {
		display: grid;
		width: 2.75rem;
		height: 2.75rem;
		place-items: center;
		overflow: hidden;
	}

	.device {
		border-radius: 0.875rem;
		background: rgb(var(--m3-scheme-surface-container-highest));
		color: rgb(var(--m3-scheme-on-surface-variant));
	}

	.selected .device {
		background: rgb(var(--m3-scheme-primary));
		color: rgb(var(--m3-scheme-on-primary));
	}

	.avatar {
		border-radius: 50%;
		background: rgb(var(--m3-scheme-secondary-container));
		color: rgb(var(--m3-scheme-on-secondary-container));
		font-weight: 800;
	}

	.avatar img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	svg {
		width: 1.375rem;
		height: 1.375rem;
	}

	.line {
		display: flex;
		min-width: 0;
		align-items: center;
		gap: 0.375rem;
	}

	.line .hm-eq {
		height: 0.625rem;
	}

	.state {
		display: flex;
		align-items: center;
		gap: 0.625rem;
	}

	.ago {
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
	}

	.play {
		display: grid;
		width: 2rem;
		height: 2rem;
		place-items: center;
		border-radius: 1rem;
		background: rgb(var(--m3-scheme-primary));
		color: rgb(var(--m3-scheme-on-primary));
	}

	.play svg {
		width: 1.125rem;
		height: 1.125rem;
	}

	.join {
		display: flex;
		min-width: 0;
		flex-direction: column;
		justify-content: center;
		gap: 1rem;
		padding: 1.5rem;
		border-radius: 1.75rem;
		background: rgb(var(--m3-scheme-surface-container));
		color: rgb(var(--m3-scheme-on-surface));
	}

	.join-art {
		display: grid;
		width: 4rem;
		height: 4rem;
		place-items: center;
		color: rgb(var(--m3-scheme-on-secondary-container));
	}

	.join-art > :global(*) {
		grid-area: 1 / 1;
	}

	.join-art > :global(.join-shape) {
		width: 100%;
		height: 100%;
	}

	.join-art > svg:last-child {
		position: relative;
		width: 1.75rem;
		height: 1.75rem;
	}
</style>
