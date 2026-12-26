<script lang="ts">
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import type { ZodType } from 'zod';
	import { isLoggedIn, title } from '#lib/store.ts';
	import { resolve } from '$app/paths';
	import { authClient, errorMessage, verifiedURL } from '#lib/api/auth.ts';
	import AuthField from '#lib/components/auth/AuthField.svelte';
	import AuthShell from '#lib/components/auth/AuthShell.svelte';
	import { AUTH_ICONS } from '#lib/components/auth/icons.ts';
	import VerifyEmail from '#lib/components/VerifyEmail.svelte';
	import { PLAYER_ICONS, press } from '#lib/playerUi.ts';
	import {
		emailSchema,
		firstIssue,
		passwordLength,
		passwordSchema,
		usernameSchema
	} from '#shared/validation/account.ts';

	let email = $state('');
	let username = $state('');
	let password = $state('');
	let sentTo = $state('');
	let message = $state('');
	let busy = $state(false);

	const issue = (schema: ZodType, value: string) =>
		value ? firstIssue(schema.safeParse(value)) : undefined;
	let emailIssue = $derived(issue(emailSchema, email.trim()));
	let usernameIssue = $derived(issue(usernameSchema, username));
	let passwordIssue = $derived(issue(passwordSchema, password));
	let valid = $derived(
		!!email && !!username && !!password && !emailIssue && !usernameIssue && !passwordIssue
	);

	const rules = $derived([
		{ label: `${passwordLength.min}+ characters`, met: password.length >= passwordLength.min },
		{ label: 'Uppercase letter', met: /[A-Z]/.test(password) },
		{ label: 'Lowercase letter', met: /[a-z]/.test(password) }
	]);

	async function onSubmit(event: SubmitEvent) {
		event.preventDefault();
		if (!valid || busy) return;
		busy = true;
		message = '';
		const { error } = await authClient.signUp.email({
			email: email.trim(),
			username,
			name: username,
			password,
			callbackURL: verifiedURL()
		});
		busy = false;
		if (error) message = errorMessage(error);
		else sentTo = email.trim();
	}

	async function resend() {
		const { error } = await authClient.sendVerificationEmail({
			email: sentTo,
			callbackURL: verifiedURL()
		});
		return error;
	}

	$effect(() => {
		if ($isLoggedIn) void goto(resolve('/'), { replace: true });
	});

	onMount(async () => {
		title.set('Register');
	});
</script>

<AuthShell
	title={sentTo ? 'Check your email' : 'Join Maple'}
	lead={sentTo
		? 'Open the link we sent you to finish signing in.'
		: 'Add your friends and use Maple across your devices.'}
	icon={sentTo ? AUTH_ICONS.mail : AUTH_ICONS.people}
	theme="tertiary-container"
	tabs={!sentTo}
>
	{#if sentTo}
		<VerifyEmail
			bind:email={sentTo}
			{username}
			{password}
			{resend}
			onBack={() => goto(resolve('/login'))}
		/>
	{:else}
		<form onsubmit={onSubmit}>
			<AuthField
				label="Email"
				type="email"
				autocomplete="email"
				error={emailIssue}
				bind:value={email}
			/>
			<AuthField
				label="Username"
				autocomplete="username"
				autocapitalize="none"
				spellcheck={false}
				error={usernameIssue}
				bind:value={username}
			/>
			<AuthField
				label="Password"
				type="password"
				autocomplete="new-password"
				error={password.length > passwordLength.max ? passwordIssue : undefined}
				describedBy="password-rules"
				bind:value={password}
			/>
			<ul id="password-rules" class="rules" aria-label="Password requirements">
				{#each rules as rule (rule.label)}
					<li class={[rule.met && 'met']}>
						<span class="tick" aria-hidden="true">
							<svg viewBox="0 0 24 24"><path fill="currentColor" d={PLAYER_ICONS.check} /></svg>
						</span>
						{rule.label}
						{#if rule.met}<span class="sr-only">(done)</span>{/if}
					</li>
				{/each}
			</ul>
			{#if message}<p class="auth-problem" role="alert">{message}</p>{/if}
			<div class="auth-actions">
				<button type="submit" use:press class="ob-btn primary focus-none" disabled={busy || !valid}>
					Create account
				</button>
			</div>
		</form>
	{/if}
</AuthShell>

<style>
	.rules {
		display: flex;
		flex-wrap: wrap;
		gap: 0.375rem;
		margin: 0;
		padding: 0;
		list-style: none;
	}

	.rules li {
		display: flex;
		height: 2rem;
		align-items: center;
		padding-inline: 0.75rem;
		border-radius: 0.625rem;
		background: rgb(var(--m3-scheme-surface-container-highest));
		color: rgb(var(--m3-scheme-on-surface-variant));
		font-size: 0.8125rem;
		font-weight: 600;
		transition:
			border-radius var(--m3-util-easing-spatial),
			background-color var(--m3-util-easing),
			color var(--m3-util-easing);
	}

	.rules li.met {
		border-radius: 1rem;
		background: rgb(var(--m3-scheme-primary-container));
		color: rgb(var(--m3-scheme-on-primary-container));
	}

	.tick {
		display: grid;
		width: 0;
		overflow: hidden;
		transition: width var(--m3-util-easing-spatial);
	}

	.tick svg {
		width: 1rem;
		height: 1rem;
	}

	.met .tick {
		width: 1.25rem;
	}
</style>
