<script lang="ts">
	import { Button, Dialog } from 'm3-svelte';
	import { page } from '$app/state';
	import { authClient, errorMessage } from '#lib/api/auth.ts';
	import { SavedUser } from '#lib/store.ts';

	let open = $state(false);
	let adding = $state(false);
	let message = $state('');
	let passkeyName = $state('');
	let checked = '';

	const key = (id: string) => `passkeyPrompt.${id}`;

	$effect(() => {
		const id = $SavedUser?.id;
		if (!id) {
			open = false;
			checked = '';
		}
		if (!id || id === checked || ['/login', '/link'].includes(page.url.pathname)) return;
		checked = id;
		if (localStorage.getItem(key(id))) return;
		void authClient.passkey.listUserPasskeys().then(({ data }) => {
			if (!data || checked !== id) return;
			if (data.length > 0) localStorage.setItem(key(id), 'done');
			else open = true;
		});
	});

	function dismiss() {
		if (checked) localStorage.setItem(key(checked), 'dismissed');
		passkeyName = '';
		open = false;
	}

	async function add() {
		adding = true;
		message = '';
		const { error } = await authClient.passkey.addPasskey({
			name: passkeyName.trim() || 'Passkey'
		});
		adding = false;
		if (error) message = errorMessage(error, 'The passkey was not added.');
		else dismiss();
	}
</script>

<Dialog bind:open headline="Add a passkey?" onEsc={dismiss} onClick={dismiss}>
	<p>
		Sign in with your fingerprint, face or device PIN instead of your password. You can manage
		passkeys in Settings.
	</p>
	<label for="prompt-passkey-name" class="text-on-surface-variant mt-5 text-xs font-semibold"
		>Name</label
	>
	<input
		id="prompt-passkey-name"
		bind:value={passkeyName}
		placeholder="Passkey"
		autocomplete="off"
		class="bg-surface text-on-surface placeholder:text-on-surface-variant/60 ring-outline-variant focus:ring-primary mt-1 w-full rounded-xl px-3.5 py-2.5 text-sm ring-1 transition focus:ring-2 focus:outline-none"
	/>
	{#if message}
		<p class="text-error mt-2 text-sm" role="alert">{message}</p>
	{/if}
	{#snippet buttons()}
		<Button variant="text" onclick={dismiss}>Not now</Button>
		<Button variant="filled" onclick={add} disabled={adding}>Add passkey</Button>
	{/snippet}
</Dialog>
