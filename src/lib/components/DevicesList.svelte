<script lang="ts">
	import { Button } from 'm3-svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { p2pEnabled } from '#lib/store.ts';
	import { SvelteMap } from 'svelte/reactivity';
	import type { OwnDevice } from '#shared/types/peer.ts';
	import { tracks } from '#lib/global.svelte.ts';
	import {
		groupOf,
		incomingBatches,
		isBatchOver,
		MAX_BATCH_TRACKS,
		MAX_NAME,
		outgoingBatch,
		planSync,
		refreshDevices,
		renameSelf,
		openSendPopup,
		selfId,
		transferDevices
	} from '#lib/devices.ts';
	import AppIcon from './AppIcon.svelte';
	import SelectTracks from './SelectTracks.svelte';

	let selecting = $state(false);
	let renaming = $state(false);
	let draftName = $state('');

	let self = $derived($transferDevices.find((d) => d.id === $selfId));
	let others = $derived($transferDevices.filter((d) => d.id !== $selfId));
	let comparable = $derived(others.filter((d) => !d.app));
	let trackCount = $derived(tracks().length);

	type Plan = Awaited<ReturnType<typeof planSync>>;
	type ReadyPlan = Extract<Plan, { ok: true }>;

	const plans = new SvelteMap<string, Plan>();

	// Not reactive on purpose: the effect below writes to it, and a SvelteMap would make the
	// effect run again after each write.
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const comparedAt = new Map<string, { counts: string }>();

	// don't compare if a batch is active
	let batchActive = $derived(
		($outgoingBatch && !$outgoingBatch.automatic && !isBatchOver($outgoingBatch)) ||
			$incomingBatches.some((b) => !isBatchOver(b))
	);

	const countsOf = (device: OwnDevice) => `${device.trackCount}:${trackCount}`;

	// compare if the library counts have changed
	$effect(() => {
		// if a device goes offline, it needs to be compared when back | Fixes the initial sync issue
		for (const id of comparedAt.keys()) {
			if (!others.some((d) => d.id === id)) {
				comparedAt.delete(id);
				plans.delete(id);
			}
		}
		if (batchActive) return;
		for (const device of comparable) {
			const counts = countsOf(device);
			if (comparedAt.get(device.id)?.counts !== counts) compare(device.id, counts);
		}
	});

	async function compare(id: string, counts: string) {
		const request = { counts };
		comparedAt.set(id, request);
		const plan = await planSync(id).catch(
			(): Plan => ({ ok: false, error: "Couldn't read this device's library." })
		);
		if (comparedAt.get(id) === request) plans.set(id, plan); // ignore outdated answers
	}

	function refresh() {
		refreshDevices();
		if (batchActive) return;
		for (const device of comparable) {
			plans.delete(device.id);
			compare(device.id, countsOf(device));
		}
	}

	// open the send popup with this device picked
	function sync(device: OwnDevice, plan: ReadyPlan) {
		const songs = [...plan.missing, ...plan.duplicates].slice(0, MAX_BATCH_TRACKS);
		void openSendPopup({ songs, targetId: device.id });
	}

	function startRename() {
		if (!self) return;
		draftName = self.name;
		renaming = true;
	}

	function saveRename() {
		if (!renaming || !draftName.trim()) return;
		renaming = false;
		renameSelf(draftName);
	}

	function onRenameKeydown(e: KeyboardEvent) {
		if (e.key === 'Enter') {
			e.preventDefault();
			saveRename();
		} else if (e.key === 'Escape') {
			e.preventDefault();
			renaming = false;
		}
	}

	function focusAndSelect(node: HTMLInputElement) {
		node.focus();
		node.select();
	}

	const typeLabel = (device: OwnDevice) =>
		({ mobile: 'Mobile', desktop: 'Desktop', app: 'App' })[device.deviceType] ?? 'Desktop';
</script>

{#snippet deviceIcon(device: OwnDevice, highlighted = false)}
	<div
		class={[
			'flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl',
			highlighted
				? 'bg-primary-container text-on-primary-container'
				: 'bg-surface-container-high text-on-surface-variant'
		]}
		aria-hidden="true"
	>
		{#if device.app}
			<AppIcon app={device.app} />
		{:else}
			<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24">
				<!-- Phone or laptop icon, depending on the device type -->
				<path
					fill="currentColor"
					d={device.deviceType === 'mobile'
						? 'M6 23q-.425 0-.712-.288T5 22V2q0-.425.288-.712T6 1h12q.425 0 .713.288T19 2v20q0 .425-.288.713T18 23zm1-2h10V3H7zm5-15q.425 0 .713-.288T13 5t-.288-.712T12 4t-.712.288T11 5t.288.713T12 6m7 5V6h1v5z'
						: 'M2 21q-.425 0-.712-.288T1 20t.288-.712T2 19h20q.425 0 .713.288T23 20t-.288.713T22 21zm3-3q-.825 0-1.412-.587T3 16V5q0-.825.588-1.412T5 3h14q.825 0 1.413.588T21 5v11q0 .825-.587 1.413T19 18zm0-2h14V5H5z'}
				/>
			</svg>
		{/if}
	</div>
{/snippet}

{#if selecting}
	<SelectTracks onclose={() => (selecting = false)} />
{:else if !$p2pEnabled}
	<div class="mt-19 flex flex-col items-center justify-center py-16 text-center">
		<div
			class="bg-surface-container text-on-surface-variant mb-4 flex h-14 w-14 items-center justify-center rounded-full"
			aria-hidden="true"
		>
			<svg xmlns="http://www.w3.org/2000/svg" width="26" height="26" viewBox="0 0 24 24">
				<path fill="currentColor" d="M3 20v-6l8-2l-8-2V4l19 8z" />
			</svg>
		</div>
		<p class="text-on-surface text-lg font-bold">Transfers are off</p>
		<p class="text-on-surface-variant mt-1 max-w-xs text-sm">
			Turn on peer-to-peer transfers to send tracks to your other devices.
		</p>
		<div class="mt-5">
			<Button
				variant="filled"
				onclick={() => goto(resolve('/settings'), { state: { settingsSection: 'network' } })}
			>
				Open settings
			</Button>
		</div>
	</div>
{:else if $transferDevices.length === 0}
	<div class="flex flex-col items-center justify-center py-16 text-center">
		<p class="text-on-surface text-lg font-bold">Not connected</p>
		<p class="text-on-surface-variant mt-1 max-w-xs text-sm">
			Your devices show up here once Maple is connected to the server.
		</p>
	</div>
{:else}
	<section class="flex flex-col gap-3.5" aria-label="Online devices">
		<div class="flex items-center justify-between">
			<div class="flex items-center gap-2">
				<span class="bg-primary h-2 w-2 rounded-full"></span>
				<h2 class="text-on-surface-variant text-sm font-semibold">Online</h2>
			</div>
			<button
				type="button"
				onclick={refresh}
				class="text-on-surface-variant hover:text-on-surface cursor-pointer border-none bg-transparent text-xs font-medium transition-colors"
			>
				Refresh
			</button>
		</div>

		<div class="flex flex-col gap-3">
			<!-- this device -->
			{#if self}
				<div class="bg-surface-container flex flex-col gap-4 rounded-3xl p-4 sm:p-5">
					<div class="flex flex-wrap items-center justify-between gap-3">
						<div class="flex min-w-0 flex-1 items-center gap-3.5">
							{@render deviceIcon(self, true)}

							<!-- Rename editor -->
							{#if renaming}
								<div class="flex min-w-0 flex-1 items-center gap-2">
									<input
										type="text"
										use:focusAndSelect
										maxlength={MAX_NAME}
										bind:value={draftName}
										onkeydown={onRenameKeydown}
										aria-label="This device's name"
										class="bg-surface text-on-surface ring-primary min-w-0 flex-1 rounded-xl px-3 py-1.5 text-sm ring-2 outline-none"
									/>
									<Button variant="filled" onclick={saveRename} disabled={!draftName.trim()}>
										Save
									</Button>
									<Button variant="text" onclick={() => (renaming = false)}>Cancel</Button>
								</div>
							{:else}
								<div class="min-w-0 flex-1">
									<div class="flex items-center gap-2">
										<p class="text-on-surface truncate text-base font-bold">{self.name}</p>
										<span
											class="bg-primary/15 text-primary hidden shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold sm:inline"
										>
											This device
										</span>
									</div>
									<p class="text-on-surface-variant mt-0.5 text-xs">
										<span class="sm:hidden">
											<span class="text-primary font-semibold">This device</span> ·
										</span>
										{trackCount.toLocaleString()}
										{trackCount === 1 ? 'track' : 'tracks'}
									</p>
								</div>
							{/if}
						</div>

						{#if !renaming}
							<div class="flex shrink-0 flex-wrap items-center gap-2">
								<Button variant="tonal" onclick={startRename}>Rename</Button>
							</div>
						{/if}
					</div>
				</div>
			{/if}

			<!-- all other devices -->
			{#each others as device (groupOf(device))}
				{@const plan = plans.get(device.id)}
				<div class="bg-surface-container flex flex-col gap-4 rounded-3xl p-4 sm:p-5">
					<div class="flex flex-wrap items-center justify-between gap-3">
						<div class="flex min-w-0 flex-1 items-center gap-3.5">
							{@render deviceIcon(device)}
							<div class="min-w-0 flex-1">
								<p class="text-on-surface truncate text-base font-bold">{device.name}</p>
								<p class="text-on-surface-variant mt-0.5 text-xs">
									{typeLabel(device)}
									{#if device.trackCount !== undefined}
										· {device.trackCount.toLocaleString()}
										{device.trackCount === 1 ? 'track' : 'tracks'}
									{/if}
								</p>
								<p class="text-on-surface-variant mt-0.5 text-xs" hidden={!!device.app}>
									<!-- show sync info, such as how many tracks are missing or duplicated -->
									{#if !plan}
										Comparing libraries…
									{:else if !plan.ok}
										<span class="text-error">{plan.error}</span>
									{:else if !plan.missing.length && !plan.duplicates.length}
										Device is synced
									{:else}
										<span class="text-primary font-semibold">
											{plan.missing.length.toLocaleString()} missing
										</span>
										{#if plan.duplicates.length}
											· {plan.duplicates.length.toLocaleString()} possible duplicates
										{/if}
									{/if}
								</p>
							</div>
						</div>

						<div class="flex shrink-0 flex-wrap items-center gap-2">
							{#if plan && !plan.ok}
								<Button variant="text" onclick={() => compare(device.id, countsOf(device))}>
									Try again
								</Button>
							{:else if plan && (plan.missing.length || plan.duplicates.length)}
								<Button variant="filled" disabled={batchActive} onclick={() => sync(device, plan)}
									>Sync</Button
								>
							{/if}
							<!-- Opens the track picker -->
							<Button variant="tonal" onclick={() => (selecting = true)}>Send</Button>
						</div>
					</div>
				</div>
			{/each}
		</div>

		{#if others.length === 0}
			<p class="text-on-surface-variant text-sm">
				No other devices are online. Open Maple on another device signed in to this account.
			</p>
		{/if}
	</section>
{/if}
