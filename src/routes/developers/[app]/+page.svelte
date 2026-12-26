<script lang="ts">
	import { Button, Checkbox } from 'm3-svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { loadSession } from '#lib/api/auth.ts';
	import {
		createOwnApp,
		createToken,
		deleteOwnApp,
		getOwnApp,
		removeToken,
		setOwnAppIcon,
		updateOwnApp
	} from '#lib/api/ownApps.ts';
	import { day, lastUsed, linkedBy, people, SCOPES } from '#lib/apps.ts';
	import AppIcon from '#lib/components/AppIcon.svelte';
	import { confirmDialog } from '#lib/confirm.svelte.ts';
	import { prepareProfilePhoto } from '#lib/profilePhoto.ts';
	import { title } from '#lib/store.ts';
	import { toast } from '#lib/toast.ts';
	import type { OwnApp, Scope } from '#shared/types/app.ts';
	import { firstIssue } from '#shared/validation/account.ts';
	import { appNameSchema, appWebsiteSchema } from '#shared/validation/app.ts';

	const allScopes = Object.keys(SCOPES) as Scope[];
	const inputClass =
		'bg-surface text-on-surface placeholder:text-on-surface-variant/60 ring-outline-variant focus:ring-primary w-full rounded-xl px-3.5 py-2.5 text-sm ring-1 transition focus:ring-2 focus:outline-none';
	const cardClass =
		'bg-surface-container-low border-outline-variant/50 overflow-hidden rounded-3xl border';

	const id = $derived(page.params.app ?? 'new');
	const isNew = $derived(id === 'new');

	let loadedId = '';
	let app = $state<OwnApp>();
	let ready = $state(false);
	let missing = $state('');
	let name = $state('');
	let website = $state('');
	let scopes = $state<Scope[]>([]);
	let icon = $state<File | null>();
	let iconPreview = $state<string | null>(null);
	let fileInput = $state<HTMLInputElement>();
	let tried = $state(false);
	let message = $state('');
	let busy = $state(false);
	let copied = $state('');
	let token = $state('');

	const nameIssue = $derived(tried || name ? firstIssue(appNameSchema.safeParse(name)) : undefined);
	const websiteIssue = $derived(
		website.trim() ? firstIssue(appWebsiteSchema.safeParse(website.trim())) : undefined
	);
	const added = $derived(scopes.some((scope) => !app?.scopes.includes(scope)));
	const changed = $derived(
		!app ||
			icon !== undefined ||
			name.trim() !== app.name ||
			website.trim() !== (app.website ?? '') ||
			added ||
			scopes.length !== app.scopes.length
	);

	function show(next: OwnApp | undefined) {
		app = next;
		name = next?.name ?? '';
		website = next?.website ?? '';
		scopes = [...(next?.scopes ?? [])];
		icon = undefined;
		iconPreview = next?.icon ?? null;
		tried = false;
		message = '';
		title.set(next?.name ?? 'New app');
	}

	$effect(() => {
		const wanted = id;
		if (loadedId === wanted) return;
		loadedId = wanted;
		ready = false;
		missing = '';
		token = '';
		void (async () => {
			if (!(await loadSession())) {
				const login = `/login?next=${encodeURIComponent(page.url.pathname)}`;
				void goto(resolve(...([login] as Parameters<typeof resolve>)), { replace: true });
				return;
			}
			if (wanted === 'new') show(undefined);
			else {
				const { data, error } = await getOwnApp(wanted);
				if (loadedId !== wanted) return;
				if (error) missing = error;
				else show(data);
			}
			ready = true;
		})();
	});

	$effect(() => {
		const url = iconPreview;
		return () => {
			if (url?.startsWith('blob:')) URL.revokeObjectURL(url);
		};
	});

	async function pickIcon(event: Event) {
		const input = event.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (!file) return;
		try {
			icon = await prepareProfilePhoto(file, 256);
			iconPreview = URL.createObjectURL(icon);
		} catch {
			toast.error('That image couldn’t be used. Try a JPG or PNG.');
		}
	}

	function removeIcon() {
		icon = app?.icon ? null : undefined;
		iconPreview = null;
	}

	async function save(event: SubmitEvent) {
		event.preventDefault();
		tried = true;
		if (busy || !changed || nameIssue || websiteIssue) return;
		busy = true;
		message = '';
		const input = { name: name.trim(), website: website.trim() || null, scopes: [...scopes] };
		const saved = app ? await updateOwnApp(app.clientId, input) : await createOwnApp(input);
		if (!saved.data) {
			message = saved.error;
			busy = false;
			return;
		}
		const { clientId } = saved.data;
		let next = saved.data;
		if (icon !== undefined) {
			const { error } = await setOwnAppIcon(clientId, icon);
			if (error) toast.error(error);
			next = (await getOwnApp(clientId)).data ?? next;
		}
		const created = isNew;
		loadedId = clientId;
		show(next);
		busy = false;
		if (created)
			await goto(resolve('/developers/[app]', { app: clientId }), { replace: true });
	}

	async function remove() {
		if (!app) return;
		const confirmed = await confirmDialog({
			headline: `Delete ${app.name}?`,
			message: app.users
				? `${people(app.users)} will be unlinked, and the client ID stops working. This can’t be undone.`
				: app.token
					? 'The client ID and your personal token stop working. This can’t be undone.'
					: 'The client ID stops working. This can’t be undone.',
			confirmLabel: 'Delete'
		});
		if (!confirmed) return;
		busy = true;
		const { error } = await deleteOwnApp(app.clientId);
		busy = false;
		if (error) toast.error(error);
		else await goto(resolve('/developers'));
	}

	async function copy(value: string) {
		try {
			await navigator.clipboard.writeText(value);
			copied = value;
			setTimeout(() => (copied = ''), 2000);
		} catch {
			toast.error('Could not copy it. Select it and copy it yourself.');
		}
	}

	async function makeToken() {
		if (!app || busy) return;
		if (app.token) {
			const confirmed = await confirmDialog({
				headline: 'Replace your personal token?',
				message: 'Anything using the old one stops working right away.',
				confirmLabel: 'Replace'
			});
			if (!confirmed) return;
		}
		busy = true;
		const { data, error } = await createToken(app.clientId);
		busy = false;
		if (!data) return toast.error(error);
		token = data.token;
		app = { ...app, token: { createdAt: new Date().toISOString(), lastUsedAt: null } };
	}

	async function dropToken() {
		if (!app || busy) return;
		const confirmed = await confirmDialog({
			headline: 'Remove your personal token?',
			message: 'Anything using it stops working right away.',
			confirmLabel: 'Remove'
		});
		if (!confirmed) return;
		busy = true;
		const { error } = await removeToken(app.clientId);
		busy = false;
		if (error) return toast.error(error);
		token = '';
		app = { ...app, token: null };
	}
</script>

<div class="mx-auto w-full max-w-2xl px-4 pt-6 pb-12 sm:px-6 sm:pt-10">
	<header class="mb-6 flex items-center gap-2">
		<a
			href={resolve('/developers')}
			aria-label="Back to your apps"
			class="text-on-surface-variant hover:bg-on-surface/8 -ml-2 grid size-10 shrink-0 place-items-center rounded-full transition-colors"
		>
			<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24">
				<path fill="currentColor" d="M7.825 13l5.6 5.6L12 20l-8-8l8-8l1.425 1.4l-5.6 5.6H20v2z" />
			</svg>
		</a>
		<h1 class="text-on-surface min-w-0 truncate text-2xl font-black tracking-tight sm:text-3xl">
			{app?.name ?? (isNew ? 'New app' : 'Your app')}
		</h1>
	</header>

	{#if missing}
		<p class="text-error text-sm" role="alert">{missing}</p>
	{:else if ready}
		<form class="flex flex-col gap-5" onsubmit={save}>
			{#if app}
				<section class={[cardClass, 'divide-outline-variant/40 divide-y']}>
					<div class="flex items-center justify-between gap-4 px-5 py-4">
						<div class="min-w-0">
							<h2 class="text-on-surface text-sm font-semibold">Client ID</h2>
							<p class="text-on-surface mt-1 font-mono text-sm break-all">{app.clientId}</p>
							<p class="text-on-surface-variant mt-1 text-xs">
								For linking any account. It doesn’t need to be kept secret.
								<a
									href="https://docs.maple.music/quick-start"
									target="_blank"
									rel="external noopener"
									class="text-primary font-semibold">Quick start</a
								>
							</p>
						</div>
						<Button variant="tonal" type="button" onclick={() => app && copy(app.clientId)}
							>{copied === app.clientId ? 'Copied' : 'Copy'}</Button
						>
					</div>
					{#if !app.blocked}
						<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-5 py-4">
							<div class="min-w-0 flex-1 basis-60">
								<h2 class="text-on-surface text-sm font-semibold">Personal token</h2>
								{#if token}
									<p class="text-on-surface mt-1 font-mono text-sm break-all">{token}</p>
									<p class="text-on-surface-variant mt-1 text-xs">
										Copy it now, because you won’t see it again. Keep it private: anyone who has it
										can use this app as you.
									</p>
								{:else}
									<p class="text-on-surface-variant mt-1 text-xs">
										{#if app.token}
											Created {day(app.token.createdAt)} · {lastUsed(app.token.lastUsedAt)}
										{:else}
											For your own account only, without linking. Good for scripts.
										{/if}
									</p>
								{/if}
							</div>
							<div class="flex items-center gap-2">
								{#if token}
									<Button variant="filled" type="button" onclick={() => copy(token)}
										>{copied === token ? 'Copied' : 'Copy'}</Button
									>
								{:else if app.token}
									<Button variant="text" type="button" disabled={busy} onclick={dropToken}
										>Remove</Button
									>
									<Button variant="tonal" type="button" disabled={busy} onclick={makeToken}
										>Replace</Button
									>
								{:else}
									<Button variant="tonal" type="button" disabled={busy} onclick={makeToken}
										>Create token</Button
									>
								{/if}
							</div>
						</div>
					{/if}
				</section>
			{/if}

			{#if app?.blocked}
				<p class="bg-error-container text-on-error-container rounded-2xl px-5 py-4 text-sm">
					Maple has blocked this app, so nobody can link or use it.
				</p>
			{/if}

			<section class={[cardClass, 'divide-outline-variant/40 divide-y']}>
				<div class="flex items-center gap-4 px-5 py-4">
					<span
						class="bg-secondary-container text-on-secondary-container grid size-16 shrink-0 place-items-center rounded-2xl [--app-glyph:2rem]"
					>
						<AppIcon app={{ clientId: id, name: name.trim() || 'A', icon: iconPreview }} />
					</span>
					<input
						type="file"
						accept="image/jpeg,image/png"
						class="hidden"
						bind:this={fileInput}
						onchange={pickIcon}
					/>
					<div class="flex flex-wrap items-center gap-2">
						<Button variant="tonal" type="button" onclick={() => fileInput?.click()}
							>{iconPreview ? 'Change icon' : 'Add icon'}</Button
						>
						{#if iconPreview}
							<Button variant="text" type="button" onclick={removeIcon}>Remove</Button>
						{/if}
					</div>
				</div>
				<div class="flex flex-col gap-2 px-5 py-4">
					<label for="app-name" class="text-on-surface text-sm font-semibold">Name</label>
					<input
						id="app-name"
						type="text"
						maxlength="40"
						autocomplete="off"
						bind:value={name}
						aria-invalid={!!nameIssue}
						aria-describedby={nameIssue ? 'app-name-issue' : undefined}
						class={inputClass}
					/>
					{#if nameIssue}<p id="app-name-issue" class="text-error text-xs">{nameIssue}</p>{/if}
				</div>
				<div class="flex flex-col gap-2 px-5 py-4">
					<label for="app-website" class="text-on-surface text-sm font-semibold"
						>Website <span class="text-on-surface-variant font-normal">(optional)</span></label
					>
					<input
						id="app-website"
						type="url"
						placeholder="https://"
						autocomplete="off"
						bind:value={website}
						aria-invalid={!!websiteIssue}
						aria-describedby={websiteIssue ? 'app-website-issue' : undefined}
						class={inputClass}
					/>
					{#if websiteIssue}
						<p id="app-website-issue" class="text-error text-xs">{websiteIssue}</p>
					{/if}
				</div>
			</section>

			<section class={cardClass}>
				<div class="px-5 pt-4 pb-2">
					<h2 class="text-on-surface text-sm font-semibold">Permissions</h2>
					<p class="text-on-surface-variant mt-0.5 text-xs">
						Pick what your app needs. People see these when they link it.
					</p>
				</div>
				<ul class="m-0 list-none p-0 pb-2">
					{#each allScopes as scope (scope)}
						<li>
							<label
								class="hover:bg-on-surface/8 flex cursor-pointer items-center gap-4 px-5 py-2.5 transition-colors"
							>
								<Checkbox><input type="checkbox" value={scope} bind:group={scopes} /></Checkbox>
								<span class="min-w-0">
									<span class="text-on-surface block text-sm">{SCOPES[scope].title}</span>
									<span class="text-on-surface-variant block font-mono text-xs">{scope}</span>
								</span>
							</label>
						</li>
					{/each}
				</ul>
				{#if app?.users && added}
					<p class="text-on-surface-variant border-outline-variant/40 border-t px-5 py-3 text-xs">
						People who already linked this app need to link it again to allow new permissions.
					</p>
				{/if}
			</section>

			{#if message}<p class="text-error text-sm" role="alert">{message}</p>{/if}
			<div class="flex items-center justify-end gap-2">
				{#if app && changed}
					<Button variant="text" type="button" disabled={busy} onclick={() => show(app)}
						>Discard</Button
					>
				{/if}
				<Button variant="filled" type="submit" disabled={busy || !changed}
					>{app ? 'Save' : 'Create app'}</Button
				>
			</div>
		</form>

		{#if app}
			<section class={[cardClass, 'mt-8']}>
				<div class="flex items-center justify-between gap-4 px-5 py-4">
					<div class="min-w-0">
						<h2 class="text-on-surface text-sm font-semibold">Delete app</h2>
						<p class="text-on-surface-variant mt-0.5 text-xs">{linkedBy(app.users)}</p>
					</div>
					<Button variant="outlined" type="button" disabled={busy} onclick={remove}>Delete</Button>
				</div>
			</section>
		{/if}
	{/if}
</div>
