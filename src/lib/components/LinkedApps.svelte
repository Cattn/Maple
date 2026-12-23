<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { errorMessage } from '$lib/api/auth';
	import { listLinkedApps, removeLinkedApp, type LinkedApp } from '$lib/apps';
	import { confirmDialog } from '$lib/confirm.svelte';
	import { accountDevices } from '$lib/devices';
	import { toast } from '$lib/toast';
	import AppIcon from './AppIcon.svelte';

	let apps = $state<LinkedApp[]>();
	let failed = $state(false);
	let busy = $state(false);
	const online = $derived(
		$accountDevices
			.filter((device) => device.app)
			.map((device) => device.id)
			.sort()
			.join(',')
	);

	async function load() {
		try {
			const { data } = await listLinkedApps();
			failed = !data;
			if (data) apps = data;
		} catch {
			failed = true;
		}
	}

	$effect(() => {
		void online;
		void load();
	});

	function day(value: string) {
		const date = new Date(value);
		if (date.toDateString() === new Date().toDateString()) return 'today';
		return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
	}

	function usage(app: LinkedApp) {
		const used = app.lastUsedAt ? `Last used ${day(app.lastUsedAt)}` : 'Not used yet';
		const installs = apps?.filter(({ clientId }) => clientId === app.clientId).length ?? 0;
		return installs > 1 ? `Linked ${day(app.createdAt)} · ${used}` : used;
	}

	async function remove(app: LinkedApp) {
		const confirmed = await confirmDialog({
			headline: `Remove ${app.name}?`,
			message:
				'It loses access to your Maple account right away. To use it again, link it with a new code.',
			confirmLabel: 'Remove'
		});
		if (!confirmed) return;
		busy = true;
		const { error } = await removeLinkedApp(app.id);
		busy = false;
		if (error) toast.error(errorMessage(error, 'Could not remove that app.'));
		await load();
	}

	onMount(() => {
		const refresh = () => {
			if (document.visibilityState === 'visible') void load();
		};
		window.addEventListener('focus', refresh);
		document.addEventListener('visibilitychange', refresh);
		return () => {
			window.removeEventListener('focus', refresh);
			document.removeEventListener('visibilitychange', refresh);
		};
	});
</script>

<div class="bg-surface-container-low border-outline-variant/50 overflow-hidden rounded-3xl border">
	<div class="border-outline-variant/40 border-b px-5 py-3.5">
		<h3 class="text-on-surface-variant text-xs font-semibold tracking-wider uppercase">
			Linked apps
		</h3>
	</div>
	<ul class="divide-outline-variant/40 m-0 list-none divide-y p-0">
		{#each apps ?? [] as app (app.id)}
			<li class="flex items-center gap-4 px-5 py-3.5">
				<span
					class="bg-secondary-container text-on-secondary-container grid size-10 shrink-0 place-items-center rounded-xl"
				>
					<AppIcon {app} />
				</span>
				<div class="min-w-0 flex-1">
					<p class="text-on-surface truncate text-sm font-semibold">{app.name}</p>
					<p class="text-on-surface-variant mt-0.5 text-xs">{usage(app)}</p>
				</div>
				<button
					type="button"
					class="text-on-surface-variant hover:bg-error/10 hover:text-error -mr-2 grid size-10 shrink-0 cursor-pointer place-items-center rounded-full transition-colors"
					aria-label={`Remove ${app.name}`}
					title="Remove app"
					disabled={busy}
					onclick={() => remove(app)}
				>
					<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24">
						<path
							fill="currentColor"
							d="M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6zm3-9h2v8H9zm4 0h2v8h-2zM15.5 4l-1-1h-5l-1 1H5v2h14V4z"
						/>
					</svg>
				</button>
			</li>
		{/each}
		{#if failed}
			<li class="text-on-surface-variant px-5 py-4 text-xs">Could not load your linked apps.</li>
		{/if}
		<li>
			<a
				href={resolve('/link')}
				class="hover:bg-on-surface/8 focus-visible:outline-primary flex items-center gap-4 px-5 py-3.5 no-underline transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2"
			>
				<span
					class="bg-surface-container-highest text-on-surface-variant grid size-10 shrink-0 place-items-center rounded-xl"
				>
					<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24">
						<path fill="currentColor" d="M11 13H5v-2h6V5h2v6h6v2h-6v6h-2z" />
					</svg>
				</span>
				<span class="text-on-surface text-sm font-semibold">Link an app</span>
			</a>
		</li>
	</ul>
</div>
