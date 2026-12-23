<script lang="ts">
	import type { DiscordAccount, DiscordSignIn, DiscordStatus } from '$shared/types/discord';
	import { UserManager } from '$lib/api/UserManager';
	import { confirmDialog } from '$lib/confirm.svelte';
	import { socket } from '$lib/store';
	import { toast } from '$lib/toast';

	let accounts = $state<DiscordAccount[]>();
	let signIn = $state<DiscordSignIn>();
	let busy = $state(false);

	function update(status: DiscordStatus) {
		if (status.error || status.accounts.length !== accounts?.length) signIn = undefined;
		accounts = status.accounts;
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

	async function disconnect({ id, name }: DiscordAccount) {
		const confirmed = await confirmDialog({
			headline: `Disconnect @${name}?`,
			message: 'Your songs stop showing on this Discord profile.',
			confirmLabel: 'Disconnect'
		});
		if (!confirmed) return;
		busy = true;
		const result = await UserManager.disconnectDiscord(id);
		busy = false;
		if ('error' in result) toast.error(result.error);
		else accounts = accounts?.filter((account) => account.id !== id);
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
			{#if signIn}
				Choose Authorize if Discord shows the code <strong>{signIn.code}</strong>.
				<a
					href={signIn.url}
					target="_blank"
					rel="external noopener noreferrer"
					class="text-primary font-semibold">Open Discord</a
				>
			{:else if accounts?.length}
				What you’re playing shows on every account here. To add another, switch accounts on Discord
				first.
			{:else}
				Show what you’re playing on your profile. Discord also asks for access to your friends list,
				which Maple never uses.
			{/if}
		</p>
	</div>
	{#if accounts}
		<button
			type="button"
			class="bg-secondary-container text-on-secondary-container shrink-0 cursor-pointer rounded-full px-4 py-2 text-sm font-semibold transition-opacity hover:opacity-90 disabled:cursor-default disabled:opacity-50"
			disabled={busy}
			onclick={connect}
		>
			{signIn ? 'Try again' : accounts.length ? 'Add account' : 'Connect'}
		</button>
	{/if}
</div>
{#each accounts ?? [] as account (account.id)}
	<div class="flex items-center justify-between gap-4 px-5 py-3">
		<p class="text-on-surface min-w-0 truncate text-sm font-semibold">@{account.name}</p>
		<button
			type="button"
			class="text-on-surface-variant hover:bg-error/10 hover:text-error shrink-0 cursor-pointer rounded-full px-4 py-2 text-sm font-semibold transition-colors disabled:cursor-default disabled:opacity-50"
			aria-label={`Disconnect @${account.name}`}
			disabled={busy}
			onclick={() => disconnect(account)}
		>
			Disconnect
		</button>
	</div>
{/each}
