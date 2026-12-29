<script lang="ts">
	import { Button, Dialog } from 'm3-svelte';
	import type { DiscordAccount, DiscordSignIn, DiscordStatus } from '#shared/types/discord.ts';
	import { UserManager } from '#lib/api/UserManager.ts';
	import { confirmDialog } from '#lib/confirm.svelte.ts';
	import { socket } from '#lib/store.ts';
	import { toast } from '#lib/toast.ts';

	let accounts = $state<DiscordAccount[]>();
	let signIn = $state<DiscordSignIn>();
	let busy = $state(false);
	let refreshing = $state<string>();
	let infoOpen = $state(false);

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

	async function refresh({ id, name }: DiscordAccount) {
		busy = true;
		refreshing = id;
		const result = await UserManager.refreshDiscord(id);
		busy = false;
		refreshing = undefined;
		if ('error' in result) toast.error(result.error);
		else toast.success(`Refreshed @${name}`);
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
		<div class="flex items-center gap-1.5">
			<p class="text-on-surface text-sm font-semibold">Discord RPC</p>
			<button
				type="button"
				class="text-on-surface-variant hover:bg-on-surface/10 hover:text-on-surface inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors"
				aria-label="Discord RPC caveats and info"
				title="Discord RPC info"
				onclick={() => (infoOpen = true)}
			>
				<svg
					xmlns="http://www.w3.org/2000/svg"
					width="15"
					height="15"
					viewBox="0 0 24 24"
					aria-hidden="true"
				>
					<path
						fill="currentColor"
						d="M11 17h2v-6h-2zm1-8q.425 0 .713-.288T13 8t-.288-.712T12 7t-.712.288T11 8t.288.713T12 9m0 13q-2.075 0-3.9-.788t-3.175-2.137T2.788 15.9T2 12t.788-3.9t2.137-3.175T8.1 2.788T12 2t3.9.788t3.175 2.137T21.213 8.1T22 12t-.788 3.9t-2.137 3.175t-3.175 2.138T12 22m0-2q3.35 0 5.675-2.325T20 12t-2.325-5.675T12 4T6.325 6.325T4 12t2.325 5.675T12 20m0-8"
					/>
				</svg>
			</button>
		</div>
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
				What you’re playing shows on every account here. If songs don’t show, refresh the account.
				That can show you as online for up to 2 minutes.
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
	<div class="flex items-center gap-1 px-5 py-3">
		<p class="text-on-surface min-w-0 flex-1 truncate text-sm font-semibold">@{account.name}</p>
		<button
			type="button"
			class="text-on-surface-variant hover:bg-on-surface/10 -my-1 flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors disabled:cursor-default disabled:opacity-50 md:my-0 md:size-9"
			aria-label={`Refresh @${account.name}`}
			title="Refresh"
			disabled={busy}
			onclick={() => refresh(account)}
		>
			<svg
				xmlns="http://www.w3.org/2000/svg"
				width="20"
				height="20"
				viewBox="0 0 24 24"
				class={refreshing === account.id ? 'animate-spin' : ''}
			>
				<path
					fill="currentColor"
					d="M12 20q-3.35 0-5.675-2.325T4 12t2.325-5.675T12 4q1.725 0 3.3.712T18 6.75V4h2v7h-7V9h4.2q-.8-1.4-2.187-2.2T12 6Q9.5 6 7.75 7.75T6 12t1.75 4.25T12 18q1.925 0 3.475-1.1T17.65 14h2.1q-.7 2.65-2.85 4.325T12 20"
				/>
			</svg>
		</button>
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

<Dialog
	bind:open={infoOpen}
	headline="Discord RPC notes"
	onEsc={() => (infoOpen = false)}
	onClick={() => (infoOpen = false)}
>
	<ul class="text-on-surface-variant list-disc space-y-2.5 pl-4 text-sm leading-relaxed">
		<li>
			<strong class="text-on-surface font-semibold">Going Invisible:</strong> Switching to Invisible right
			after playing (or refreshing an account) can briefly show you as Online for about 2 minutes while
			Discord closes the session.
		</li>
		<li>
			<strong class="text-on-surface font-semibold">Multiple accounts:</strong> What you’re playing is
			shared to every connected Discord account at the same time.
		</li>
		<li>
			<strong class="text-on-surface font-semibold">Discord closed:</strong> Maple reads your saved Discord
			status, not whether the Discord app is open. If your status is Online, Idle, or DND while Discord
			is closed, Maple can still share playback.
		</li>
		<li>
			<strong class="text-on-surface font-semibold">Permissions:</strong> Discord bundles friends list
			access with its presence scope, but Maple never reads or uses your friends list.
		</li>
	</ul>
	{#snippet buttons()}
		<Button variant="filled" onclick={() => (infoOpen = false)}>Got it</Button>
	{/snippet}
</Dialog>
