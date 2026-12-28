<script lang="ts">
	import { Button } from 'm3-svelte';
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { loadSession } from '#lib/api/auth.ts';
	import { listOwnApps } from '#lib/api/ownApps.ts';
	import { linkedBy } from '#lib/apps.ts';
	import AppIcon from '#lib/components/AppIcon.svelte';
	import { title } from '#lib/store.ts';
	import type { OwnApp } from '#shared/types/app.ts';

	let apps = $state<OwnApp[]>();
	let message = $state('');

	onMount(async () => {
		title.set('Your apps');
		if (!(await loadSession())) {
			const login = `/login?next=${encodeURIComponent('/developers')}`;
			void goto(resolve(...([login] as Parameters<typeof resolve>)), { replace: true });
			return;
		}
		const { data, error } = await listOwnApps();
		apps = data;
		message = error ?? '';
	});
</script>

<div class="mx-auto w-full max-w-2xl px-4 pt-6 pb-12 sm:px-6 sm:pt-10">
	<header class="mb-6 flex items-center justify-between gap-4">
		<div class="min-w-0">
			<h1 class="text-on-surface text-3xl font-black tracking-tight sm:text-4xl">Your apps</h1>
			<p class="text-on-surface-variant mt-1 text-sm">
				Apps you’ve made that work with Maple.
				<a
					href="https://docs.maple.music"
					target="_blank"
					rel="external noopener"
					class="text-primary font-semibold">Read the docs</a
				>
			</p>
		</div>
		{#if apps?.length}
			<Button variant="filled" onclick={() => goto(resolve('/developers/[app]', { app: 'new' }))}
				>New app</Button
			>
		{/if}
	</header>

	{#if apps?.length}
		<ul
			class="bg-surface-container-low border-outline-variant/50 divide-outline-variant/40 m-0 list-none divide-y overflow-hidden rounded-3xl border p-0"
		>
			{#each apps as app (app.clientId)}
				<li>
					<a
						href={resolve('/developers/[app]', { app: app.clientId })}
						class="hover:bg-on-surface/8 focus-visible:outline-primary flex items-center gap-4 px-5 py-3.5 no-underline transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2"
					>
						<span
							class="bg-secondary-container text-on-secondary-container grid size-10 shrink-0 place-items-center rounded-xl"
						>
							<AppIcon {app} />
						</span>
						<span class="min-w-0 flex-1">
							<span class="text-on-surface block truncate text-sm font-semibold">{app.name}</span>
							<span
								class={[
									'mt-0.5 block text-xs',
									app.blocked ? 'text-error' : 'text-on-surface-variant'
								]}
							>
								{app.blocked ? 'Blocked by Maple' : linkedBy(app.users)}
							</span>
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
					</a>
				</li>
			{/each}
		</ul>
	{:else if apps}
		<div
			class="bg-surface-container-low border-outline-variant/50 flex flex-col items-start gap-4 rounded-3xl border p-6"
		>
			<div>
				<p class="text-on-surface text-base font-semibold">Make your first app</p>
				<p class="text-on-surface-variant mt-1 text-sm">
					Build a speaker, a remote, or anything else that links to a Maple account.
				</p>
			</div>
			<Button variant="filled" onclick={() => goto(resolve('/developers/[app]', { app: 'new' }))}
				>New app</Button
			>
		</div>
	{:else if message}
		<p class="text-error text-sm" role="alert">{message}</p>
	{/if}
</div>
