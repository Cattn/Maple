<script lang="ts">
	import { Switch } from 'm3-svelte';
	import { IFS } from '#lib/ifs.ts';
	import type { NetworkSettings } from '#lib/preferences/network.ts';
	import { INTERNAL_LOCATION } from '#lib/preferences/usersettings.ts';
	import { isLoggedIn } from '#lib/store.ts';
	import SelectMenu from './SelectMenu.svelte';

	let { values = $bindable(), onmanageapps }: { values: NetworkSettings; onmanageapps: () => void } =
		$props();

	type Key<T> = {
		[K in keyof NetworkSettings]: NetworkSettings[K] extends T ? K : never;
	}[keyof NetworkSettings];
	type Toggle = Key<boolean>;
	type Choice = 'switchMode' | 'missingOnSwitch' | 'missingInQueue';

	const cardClass =
		'bg-surface-container-low border-outline-variant/50 overflow-hidden rounded-3xl border';
	const helpClass = 'text-on-surface-variant mt-0.5 text-xs leading-relaxed';

	const options: Record<Choice, { id: string; name: string }[]> = {
		switchMode: [
			{ id: 'continue', name: 'Continue my music' },
			{ id: 'control', name: 'Just control' }
		],
		missingOnSwitch: [
			{ id: 'ask', name: 'Ask me' },
			{ id: 'send', name: 'Always send' },
			{ id: 'never', name: 'Never send' }
		],
		missingInQueue: [
			{ id: 'send', name: 'Always send' },
			{ id: 'ask', name: 'Ask me' },
			{ id: 'never', name: 'Never send' }
		]
	};

	const linkedFolders = IFS.linkedFolders;
	const locations = $derived([
		{ id: INTERNAL_LOCATION, name: 'Internal storage' },
		...$linkedFolders
			.map(({ id, handle }) => ({ id, name: handle.name }))
			.sort((a, b) => a.name.localeCompare(b.name))
	]);
	const location = $derived(
		locations.some(({ id }) => id === values.transferLocation)
			? values.transferLocation
			: INTERNAL_LOCATION
	);
	const needsLive = $derived($isLoggedIn && !values.socket ? ' Needs live updates.' : '');

	function choose(key: Choice, value: string) {
		values = { ...values, [key]: value };
	}

	$effect(() => {
		IFS.loadFolders().catch(() => {});
	});
</script>

{#snippet heading(text: string)}
	<div class="border-outline-variant/40 border-b px-5 py-3.5">
		<h3 class="text-on-surface-variant text-xs font-semibold tracking-wider uppercase">{text}</h3>
	</div>
{/snippet}

{#snippet toggle(key: Toggle, label: string, help: string)}
	<div class="flex items-center justify-between gap-4 px-5 py-4">
		<div class="min-w-0 flex-1">
			<label
				for="network-{key}"
				class="text-on-surface block cursor-pointer text-sm font-semibold">{label}</label
			>
			<p id="network-{key}-help" class={helpClass}>{help}</p>
		</div>
		<label class="shrink-0 cursor-pointer">
			<Switch
				id="network-{key}"
				bind:checked={() => values[key], (on) => (values = { ...values, [key]: on })}
				aria-describedby="network-{key}-help"
			/>
		</label>
	</div>
{/snippet}

{#snippet choice(key: Choice, label: string, help: string)}
	<div class="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
		<div class="min-w-0 flex-1">
			<label
				for="network-{key}"
				class="text-on-surface block cursor-pointer text-sm font-semibold">{label}</label
			>
			<p id="network-{key}-help" class={helpClass}>{help}</p>
		</div>
		<SelectMenu
			id="network-{key}"
			describedby="network-{key}-help"
			options={options[key]}
			bind:value={() => values[key], (value) => choose(key, value)}
			class="w-full shrink-0 sm:w-56"
		/>
	</div>
{/snippet}

<section class="flex flex-col gap-5">
	<div class="flex flex-col gap-1">
		<h2 class="text-on-surface text-xl font-bold tracking-tight">Network</h2>
		<p class="text-on-surface-variant text-sm">
			How this device connects to your other devices, friends and apps.
		</p>
	</div>

	{#if $isLoggedIn}
		<div class={cardClass}>
			{@render heading('Connection')}
			{@render toggle(
				'socket',
				'Live updates',
				'Stay connected to Maple for friends’ activity, Connect, transfers and apps.'
			)}
		</div>
	{/if}

	<div class={cardClass}>
		{@render heading('Connect')}
		<div class="divide-outline-variant/40 divide-y">
			{@render toggle(
				'connect',
				'Remote control',
				`Let your other signed-in devices see what's playing here, browse your playlists and albums, and control playback with Connect. Songs you play on or add to another device may be sent to it.${needsLive}`
			)}
			{#if $isLoggedIn}
				{@render choice(
					'switchMode',
					'When switching devices',
					values.switchMode === 'continue'
						? 'Your music picks up where it left off on the device you switch to.'
						: 'Your music stays here while you control what the other device is playing. Songs it’s missing aren’t sent.'
				)}
				{#if values.switchMode === 'continue'}
					{@render choice(
						'missingOnSwitch',
						'Songs missing after switching',
						'When the device you switch to doesn’t have what you’re playing.'
					)}
					{@render choice(
						'missingInQueue',
						'Songs missing from a queue',
						'When you add songs to another device’s queue that it doesn’t have.'
					)}
				{/if}
				{@render toggle(
					'switchToasts',
					'Switch messages',
					'Show a message with “Keep playing” after you switch devices.'
				)}
			{/if}
		</div>
	</div>

	<div class={cardClass}>
		{@render heading('Transfers')}
		<div class="divide-outline-variant/40 divide-y">
			{@render toggle(
				'p2p',
				'Peer-to-peer transfers',
				`Send and receive tracks with your other devices, friends and apps. Turning this off hides this device from them and clears its transfer history.${needsLive}`
			)}
			<div class="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
				<div class="min-w-0 flex-1">
					<label
						for="network-transferLocation"
						class="text-on-surface block cursor-pointer text-sm font-semibold"
						>Save received tracks to</label
					>
					<p id="network-transferLocation-help" class={helpClass}>
						{locations.length > 1
							? 'You can pick another location when you accept a transfer.'
							: 'Received tracks are kept in Maple. Link a music folder in Library to save them there instead.'}
					</p>
				</div>
				<SelectMenu
					id="network-transferLocation"
					describedby="network-transferLocation-help"
					options={locations}
					bind:value={() => location, (value) => (values = { ...values, transferLocation: value })}
					disabled={locations.length === 1}
					class="w-full shrink-0 sm:w-56"
				/>
			</div>
		</div>
	</div>

	{#if $isLoggedIn}
		<div class={cardClass}>
			{@render heading('Apps')}
			<div class="divide-outline-variant/40 divide-y">
				{@render toggle(
					'sendToApps',
					'Send songs to apps automatically',
					'Apps you’ve allowed can get the songs you play on them. When this is off, Maple asks each time.'
				)}
				{@render toggle(
					'addFromApps',
					'Add songs from apps automatically',
					'Apps you’ve allowed can add songs to your library. When this is off, Maple asks each time.'
				)}
				<button
					type="button"
					onclick={onmanageapps}
					class="hover:bg-on-surface/8 focus-visible:outline-primary flex w-full cursor-pointer items-center justify-between gap-4 border-none bg-transparent px-5 py-4 text-left transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2"
				>
					<span class="min-w-0">
						<span class="text-on-surface block text-sm font-semibold">Linked apps</span>
						<span class={['block', helpClass]}>See or remove the apps linked to your account.</span>
					</span>
					<svg
						aria-hidden="true"
						class="text-on-surface-variant shrink-0"
						width="20"
						height="20"
						viewBox="0 0 24 24"
					>
						<path fill="currentColor" d="M9.4 18L8 16.6l4.6-4.6L8 7.4L9.4 6l6 6z" />
					</svg>
				</button>
			</div>
		</div>
	{/if}
</section>
