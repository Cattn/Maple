<script lang="ts">
	import type { DiscordSignIn, DiscordStatus } from '$shared/types/discord';
	import { UserManager } from '$lib/api/UserManager';
	import { confirmDialog } from '$lib/confirm.svelte';
	import { socket } from '$lib/store';
	import { toast } from '$lib/toast';

	let name = $state<string | null>();
	let signIn = $state<DiscordSignIn>();
	let busy = $state(false);

	function update(status: DiscordStatus) {
		name = status.name;
		if (status.name || status.error) signIn = undefined;
		if (status.error) toast.error(status.error);
	}

	async function load() {
		const status = await UserManager.getDiscord();
		if (status) update(status);
	}

	async function connect() {
		busy = true;
		const tab = window.open('about:blank', '_blank');
		const result = await UserManager.connectDiscord();
		busy = false;
		if ('error' in result) {
			tab?.close();
			toast.error(result.error);
			return;
		}
		signIn = result;
		if (tab) {
			tab.opener = null;
			tab.location.href = result.url;
		}
	}

	async function disconnect() {
		const confirmed = await confirmDialog({
			headline: 'Disconnect Discord?',
			message: 'Your songs stop showing on your Discord profile.',
			confirmLabel: 'Disconnect'
		});
		if (!confirmed) return;
		busy = true;
		const result = await UserManager.disconnectDiscord();
		busy = false;
		if ('error' in result) toast.error(result.error);
		else name = null;
	}

	$effect(() => {
		const client = $socket;
		client?.on('discord', update);
		void load();
		return () => client?.off('discord', update);
	});
</script>

<svelte:window onfocus={load} />

<div class="flex items-center justify-between gap-4 px-5 py-4">
	<div class="min-w-0 flex-1">
		<p class="text-on-surface text-sm font-semibold">Discord RPC</p>
		<p class="text-on-surface-variant mt-0.5 text-xs leading-relaxed">
			{#if name}
				Connected as @{name}. Your profile shows what you’re playing.
			{:else if signIn}
				Choose Authorize if Discord shows the code <strong>{signIn.code}</strong>.
				<a
					href={signIn.url}
					target="_blank"
					rel="external noopener noreferrer"
					class="text-primary font-semibold">Open Discord</a
				>
			{:else}
				Show what you’re playing on your profile. Discord also asks for access to your friends list,
				which Maple never uses.
			{/if}
		</p>
	</div>
	{#if name !== undefined}
		<button
			type="button"
			class="bg-secondary-container text-on-secondary-container shrink-0 cursor-pointer rounded-full px-4 py-2 text-sm font-semibold transition-opacity hover:opacity-90 disabled:cursor-default disabled:opacity-50"
			disabled={busy}
			onclick={name ? disconnect : connect}
		>
			{name ? 'Disconnect' : signIn ? 'Try again' : 'Connect'}
		</button>
	{/if}
</div>
