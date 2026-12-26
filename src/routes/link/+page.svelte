<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { fly } from 'svelte/transition';
	import { easeEmphasizedDecel } from 'm3-svelte';
	import type { Scope } from '#shared/types/app.ts';
	import { authClient, loadSession } from '#lib/api/auth.ts';
	import { appDetails, IDENTITY, SCOPES, toScopes, type AppDetails } from '#lib/apps.ts';
	import AppIcon from '#lib/components/AppIcon.svelte';
	import { press } from '#lib/playerUi.ts';
	import { SavedUser, title } from '#lib/store.ts';

	type DeviceError = {
		status?: number;
		error?: string;
		error_description?: string;
		message?: string;
	} | null;
	type Status = 'checking' | 'enter' | 'confirm' | 'allowed' | 'denied';

	const CODE_LENGTH = 8;

	const given = normalize(page.url.searchParams.get('user_code') ?? '');

	let status = $state<Status>(given.length === CODE_LENGTH ? 'checking' : 'enter');
	let code = $state(given);
	let app = $state<AppDetails>();
	let scopes = $state<Scope[]>([]);
	let message = $state('');
	let busy = $state(false);
	let ready = $state(false);
	let focused = $state(false);

	const cells = $derived(Array.from({ length: CODE_LENGTH }, (_, i) => code[i] ?? ''));
	const caret = $derived(Math.min(code.length, CODE_LENGTH - 1));
	const shownCode = $derived(`${code.slice(0, 4)}-${code.slice(4)}`);
	const rows = $derived([IDENTITY, ...scopes.map((scope) => SCOPES[scope])]);
	const website = $derived.by(() => {
		if (!app?.website) return null;
		try {
			const url = new URL(app.website);
			return url.protocol === 'https:' ? url : null;
		} catch {
			return null;
		}
	});

	function normalize(value: string) {
		return value
			.replace(/[^a-zA-Z0-9]/g, '')
			.toUpperCase()
			.slice(0, CODE_LENGTH);
	}

	function problem(error: DeviceError) {
		if (error?.status === 429) return 'Too many tries. Wait a few minutes, then try again.';
		if (error?.error === 'expired_token') return 'That code has expired. Get a new one in the app.';
		if (error?.error === 'invalid_request') return 'That code isn’t valid. Check it and try again.';
		return 'Something went wrong. Try again.';
	}

	function askAgain(text: string) {
		message = text;
		status = 'enter';
	}

	async function check() {
		if (code.length !== CODE_LENGTH || busy || !ready) return;
		busy = true;
		message = '';
		try {
			const { data, error } = await authClient.device({ query: { user_code: code } });
			if (error || !data) return askAgain(problem(error as DeviceError));
			const request = data as { status: string; client_id?: string; scope?: string };
			if (!request.client_id || request.status !== 'pending') {
				return askAgain('That code was already used. Get a new one in the app.');
			}
			const details = await appDetails(request.client_id);
			if (!details.data) return askAgain('That app can’t be linked right now.');
			app = details.data;
			scopes = toScopes(request.scope);
			status = 'confirm';
		} catch {
			askAgain('Maple couldn’t be reached. Check your connection.');
		} finally {
			busy = false;
		}
	}

	async function decide(allow: boolean) {
		if (busy) return;
		busy = true;
		message = '';
		try {
			const { error } = allow
				? await authClient.device.approve({ userCode: code })
				: await authClient.device.deny({ userCode: code });
			if (error) message = problem(error as DeviceError);
			else status = allow ? 'allowed' : 'denied';
		} catch {
			message = 'Maple couldn’t be reached. Check your connection.';
		} finally {
			busy = false;
		}
	}

	function restart() {
		code = '';
		message = '';
		app = undefined;
		status = 'enter';
	}

	function openSettings() {
		void goto(resolve('/settings'), { state: { settingsSection: 'connections' } });
	}

	onMount(async () => {
		title.set('Link an app');
		if (!(await loadSession())) {
			const next = page.url.pathname + page.url.search;
			const login = `/login?next=${encodeURIComponent(next)}`;
			void goto(resolve(...([login] as Parameters<typeof resolve>)), { replace: true });
			return;
		}
		ready = true;
		if (status === 'checking') await check();
	});
</script>

<div class="page">
	<section class="card" aria-busy={status === 'checking' || busy}>
		{#key status}
			<div class="body" in:fly={{ y: 12, duration: 300, easing: easeEmphasizedDecel }}>
				{#if app && status !== 'enter' && status !== 'checking'}
					<span class={['app-icon', app.icon && 'image']}><AppIcon {app} /></span>
				{/if}

				{#if status === 'enter'}
					<header>
						<h1>Link an app</h1>
						<p>Enter the code shown in the app or on your device.</p>
					</header>
					<form
						onsubmit={(event) => {
							event.preventDefault();
							void check();
						}}
					>
						<label class={['code', message && 'wrong']}>
							<span class="sr-only">Code</span>
							<input
								class="focus-none"
								value={code}
								autocomplete="one-time-code"
								autocapitalize="characters"
								spellcheck="false"
								aria-invalid={!!message}
								onfocus={() => (focused = true)}
								onblur={() => (focused = false)}
								oninput={(event) => {
									code = normalize(event.currentTarget.value);
									event.currentTarget.value = code;
									message = '';
								}}
							/>
							{#each cells as cell, i (i)}
								<span
									class={[
										'cell',
										i === CODE_LENGTH / 2 && 'second-half',
										cell && 'filled',
										focused && i === caret && 'current'
									]}
									aria-hidden="true">{cell}</span
								>
							{/each}
						</label>
						{#if message}<p class="problem" role="alert">{message}</p>{/if}
						<div class="actions">
							<button
								type="submit"
								use:press
								class="action filled focus-none"
								disabled={busy || !ready || code.length !== CODE_LENGTH}>Continue</button
							>
						</div>
					</form>
				{:else if status === 'checking'}
					<header>
						<h1>Checking your code…</h1>
						<p role="status">This only takes a moment.</p>
					</header>
				{:else if status === 'confirm' && app}
					<header>
						<h1>Link {app.name}?</h1>
						<p>
							{#if app.verified}
								Verified by Maple
							{:else}
								{app.owner ? `By @${app.owner} · ` : ''}Not reviewed by Maple
							{/if}
							{#if website}
								· <a href={website.href} target="_blank" rel="external noopener noreferrer"
									>{website.host}</a
								>
							{/if}
						</p>
					</header>

					<p class="match">Make sure the app shows the code <strong>{shownCode}</strong></p>

					<div>
						<h2>This app will be able to:</h2>
						<ul>
							{#each rows as row (row.title)}
								<li>
									<span class="row-title">{row.title}</span>
									{#if row.detail}<span class="row-detail">{row.detail}</span>{/if}
								</li>
							{/each}
						</ul>
					</div>

					<p class="note">
						You’re linking it to <strong>{$SavedUser?.name || $SavedUser?.username}</strong>. Only
						allow this if you started it yourself. You can remove it any time in Settings.
					</p>
					{#if message}<p class="problem" role="alert">{message}</p>{/if}
					<div class="actions pair">
						<button
							type="button"
							use:press
							class="action tonal focus-none"
							disabled={busy}
							onclick={() => decide(false)}>Deny</button
						>
						<button
							type="button"
							use:press
							class="action filled focus-none"
							disabled={busy}
							onclick={() => decide(true)}>Allow</button
						>
					</div>
				{:else if status === 'allowed'}
					<header>
						<h1>{app?.name} is linked</h1>
						<p role="status">You can go back to it now.</p>
					</header>
					<div class="actions pair">
						<button type="button" use:press class="action tonal focus-none" onclick={openSettings}
							>Linked apps</button
						>
						<button
							type="button"
							use:press
							class="action filled focus-none"
							onclick={() => goto(resolve('/'))}>Open Maple</button
						>
					</div>
				{:else}
					<header>
						<h1>{app?.name} wasn’t linked</h1>
						<p role="status">It didn’t get access to your account.</p>
					</header>
					<div class="actions pair">
						<button type="button" use:press class="action tonal focus-none" onclick={restart}
							>Enter a code</button
						>
						<button
							type="button"
							use:press
							class="action filled focus-none"
							onclick={() => goto(resolve('/'))}>Open Maple</button
						>
					</div>
				{/if}
			</div>
		{/key}
	</section>
</div>

<style>
	.page {
		display: grid;
		min-height: calc(100dvh - 10rem - env(safe-area-inset-bottom, 0px));
		align-items: center;
		justify-items: center;
		padding: 1rem;
	}

	.card {
		width: min(100%, 28rem);
		border-radius: 1.75rem;
		background: rgb(var(--m3-scheme-surface-container));
		color: rgb(var(--m3-scheme-on-surface));
	}

	.body {
		display: flex;
		flex-direction: column;
		gap: 1.25rem;
		padding: 1.5rem;
	}

	.app-icon {
		--app-glyph: 2rem;
		display: grid;
		width: 4rem;
		height: 4rem;
		place-items: center;
		border-radius: 1.25rem;
		background: rgb(var(--m3-scheme-primary-container));
		color: rgb(var(--m3-scheme-on-primary-container));
	}

	.app-icon.image {
		overflow: hidden;
		background: none;
	}

	header {
		display: flex;
		flex-direction: column;
		gap: 0.375rem;
	}

	h1,
	h2,
	p {
		margin: 0;
	}

	h1 {
		font-size: 1.5rem;
		line-height: 1.875rem;
		font-weight: 700;
		letter-spacing: -0.01em;
		overflow-wrap: anywhere;
		text-wrap: balance;
	}

	header p,
	.note,
	.match {
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.875rem;
		line-height: 1.25rem;
	}

	header a {
		color: rgb(var(--m3-scheme-primary));
		font-weight: 600;
	}

	.note strong,
	.match strong {
		color: rgb(var(--m3-scheme-on-surface));
		font-weight: 700;
	}

	.match strong {
		letter-spacing: 0.04em;
		white-space: nowrap;
	}

	h2 {
		margin-bottom: 0.625rem;
		font-size: 0.875rem;
		line-height: 1.25rem;
		font-weight: 600;
	}

	ul {
		margin: 0;
		padding: 0;
		border-radius: 1.25rem;
		background: rgb(var(--m3-scheme-surface-container-high));
		list-style: none;
	}

	li {
		display: flex;
		flex-direction: column;
		gap: 0.125rem;
		padding: 0.75rem 1rem;
	}

	li + li {
		border-top: 1px solid rgb(var(--m3-scheme-outline-variant) / 0.4);
	}

	.row-title {
		font-size: 0.9375rem;
		line-height: 1.25rem;
		font-weight: 600;
	}

	.row-detail {
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
		line-height: 1.125rem;
	}

	.problem {
		margin: 0;
		color: rgb(var(--m3-scheme-error));
		font-size: 0.875rem;
		line-height: 1.25rem;
	}

	form {
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}

	.code {
		position: relative;
		display: flex;
		gap: 0.25rem;
		cursor: text;
	}

	.code input {
		position: absolute;
		inset: 0;
		z-index: 1;
		width: 100%;
		border: none;
		background: none;
		color: transparent;
		caret-color: transparent;
		font-size: 1rem;
		opacity: 0;
	}

	.cell {
		display: grid;
		min-width: 0;
		flex: 1 1 0;
		height: 3.5rem;
		place-items: center;
		border-radius: 0.75rem;
		background: rgb(var(--m3-scheme-surface-container-highest));
		color: rgb(var(--m3-scheme-on-surface));
		font-size: 1.375rem;
		font-weight: 800;
		font-variation-settings: 'wdth' 115;
		transition:
			border-radius var(--m3-util-easing-fast-spatial),
			background-color var(--m3-util-easing),
			box-shadow var(--m3-util-easing);
	}

	.cell.second-half {
		margin-left: 0.5rem;
	}

	.cell.filled {
		border-radius: 1.25rem;
		background: rgb(var(--m3-scheme-primary-container));
		color: rgb(var(--m3-scheme-on-primary-container));
	}

	.cell.current {
		box-shadow: inset 0 0 0 2px rgb(var(--m3-scheme-primary));
	}

	.wrong .cell.filled {
		background: rgb(var(--m3-scheme-error-container));
		color: rgb(var(--m3-scheme-on-error-container));
	}

	.actions {
		display: flex;
		gap: 0.25rem;
	}

	.action {
		position: relative;
		flex: 1 1 0;
		height: 3.5rem;
		border: none;
		border-radius: 1.75rem;
		font: inherit;
		font-size: 1rem;
		font-weight: 700;
		cursor: pointer;
		isolation: isolate;
		outline: none;
		-webkit-tap-highlight-color: transparent;
		transition:
			border-radius var(--m3-util-easing-fast-spatial),
			background-color var(--m3-util-easing),
			color var(--m3-util-easing);
	}

	.action::before {
		content: '';
		position: absolute;
		inset: 0;
		z-index: -1;
		border-radius: inherit;
		background: currentColor;
		opacity: 0;
		transition: opacity var(--m3-util-easing);
	}

	@media (hover: hover) {
		.action:not(:disabled):hover::before {
			opacity: 0.08;
		}
	}

	.pair .action:first-child {
		border-radius: 1.75rem 0.625rem 0.625rem 1.75rem;
	}

	.pair .action:last-child {
		border-radius: 0.625rem 1.75rem 1.75rem 0.625rem;
	}

	.action:global([data-pressed]) {
		border-radius: 0.875rem !important;
	}

	.action:focus-visible {
		outline: 3px solid rgb(var(--m3-scheme-primary));
		outline-offset: 2px;
	}

	.action.filled {
		background: rgb(var(--m3-scheme-primary));
		color: rgb(var(--m3-scheme-on-primary));
	}

	.action.tonal {
		background: rgb(var(--m3-scheme-secondary-container));
		color: rgb(var(--m3-scheme-on-secondary-container));
	}

	.action:disabled {
		background: rgb(var(--m3-scheme-on-surface) / 0.12);
		color: rgb(var(--m3-scheme-on-surface) / 0.38);
		cursor: default;
	}

	@media (width >= 48rem) {
		.page {
			min-height: calc(100dvh - 7rem);
			padding: 1.5rem;
		}
	}
</style>
