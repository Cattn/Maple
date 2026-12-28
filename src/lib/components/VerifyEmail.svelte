<script lang="ts">
	import AuthField from '#lib/components/auth/AuthField.svelte';
	import { enrollLegacyAccount, errorMessage, loadSession, type AuthError } from '#lib/api/auth.ts';
	import { press } from '#lib/playerUi.ts';
	import { onMount } from 'svelte';
	import { emailSchema, firstIssue } from '#shared/validation/account.ts';

	let {
		email = $bindable(),
		username,
		password,
		resend,
		onBack
	}: {
		email: string;
		username: string;
		password: string;
		resend: () => Promise<AuthError>;
		onBack: () => void;
	} = $props();

	let changing = $state(false);
	let newEmail = $state('');
	let busy = $state(false);
	let message = $state('');
	let failed = $state(false);
	let emailIssue = $derived(
		newEmail ? firstIssue(emailSchema.safeParse(newEmail.trim())) : undefined
	);

	onMount(() => {
		const checkSession = () => {
			if (document.visibilityState === 'visible') void loadSession();
		};
		checkSession();
		const interval = window.setInterval(checkSession, 5000);
		return () => window.clearInterval(interval);
	});

	async function run(action: () => Promise<AuthError>, success: string) {
		busy = true;
		message = '';
		const error = await action();
		busy = false;
		failed = !!error;
		message = error ? errorMessage(error) : success;
		return error;
	}

	async function changeEmail(event: SubmitEvent) {
		event.preventDefault();
		if (!newEmail || emailIssue) return;
		const target = newEmail.trim();
		const error = await run(
			async () => (await enrollLegacyAccount({ username, password, email: target })).error,
			'We sent a new link.'
		);
		if (!error || error.code === 'EMAIL_DELIVERY_FAILED') {
			email = target;
			changing = false;
		}
	}
</script>

{#if email}
	<div class="address">
		<span>Sent to</span>
		<strong>{email}</strong>
	</div>
{/if}

{#if changing}
	<form onsubmit={changeEmail}>
		<AuthField
			label="New email"
			type="email"
			autocomplete="email"
			error={emailIssue}
			bind:value={newEmail}
		/>
		<div class="auth-actions">
			<button type="button" use:press class="ob-btn focus-none" onclick={() => (changing = false)}>
				Cancel
			</button>
			<button
				type="submit"
				use:press
				class="ob-btn primary focus-none"
				disabled={busy || !newEmail || !!emailIssue}
			>
				Send link
			</button>
		</div>
	</form>
{/if}

{#if message}
	<p class={failed ? 'auth-problem' : 'auth-status'} role="status">{message}</p>
{/if}

{#if !changing}
	<div class="auth-actions">
		<button type="button" use:press class="ob-btn focus-none" onclick={onBack}>Sign in</button>
		<button
			type="button"
			use:press
			class="ob-btn primary focus-none"
			disabled={busy}
			onclick={() => run(resend, 'We sent another link.')}
		>
			Resend email
		</button>
	</div>
	{#if username}
		<button type="button" class="auth-link focus-none" onclick={() => (changing = true)}>
			Use a different email
		</button>
	{/if}
{/if}

<style>
	.address {
		display: flex;
		min-width: 0;
		flex-direction: column;
		padding: 1rem 1.25rem;
		border-radius: 1.25rem;
		background: rgb(var(--m3-scheme-primary-container));
		color: rgb(var(--m3-scheme-on-primary-container));
	}

	.address span {
		font-size: 0.8125rem;
		line-height: 1.125rem;
		font-weight: 600;
	}

	.address strong {
		font-size: 1.125rem;
		line-height: 1.5rem;
		font-weight: 800;
		overflow-wrap: anywhere;
	}
</style>
