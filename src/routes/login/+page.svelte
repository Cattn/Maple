<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { isLoggedIn } from '#lib/store.ts';
	import { onMount } from 'svelte';
	import { title } from '#lib/store.ts';
	import {
		authClient,
		enrollLegacyAccount,
		errorMessage,
		loadSession,
		nextPath,
		verifiedURL,
		type AuthError
	} from '#lib/api/auth.ts';
	import AuthField from '#lib/components/auth/AuthField.svelte';
	import AuthShell from '#lib/components/auth/AuthShell.svelte';
	import { AUTH_ICONS } from '#lib/components/auth/icons.ts';
	import VerifyEmail from '#lib/components/VerifyEmail.svelte';
	import { press } from '#lib/playerUi.ts';
	import { emailSchema, firstIssue, usernameSchema } from '#shared/validation/account.ts';

	let username = $state('');
	let password = $state('');
	let mode = $state<'signin' | 'enroll' | 'verify'>('signin');
	let email = $state('');
	let newUsername = $state('');
	let needsNewUsername = $state(false);
	let renamed = $state('');
	let message = $state('');
	let busy = $state(false);

	let usesEmail = $derived(emailSchema.safeParse(username.trim()).success);
	let emailIssue = $derived(email ? firstIssue(emailSchema.safeParse(email.trim())) : undefined);
	let newUsernameIssue = $derived(
		newUsername ? firstIssue(usernameSchema.safeParse(newUsername)) : undefined
	);

	const VIEWS = {
		signin: {
			title: 'Welcome back',
			lead: 'Sign in to see your friends and other devices.',
			icon: AUTH_ICONS.person
		},
		enroll: {
			title: 'Add your email',
			lead: 'Accounts now need a verified email. Add one to move yours over.',
			icon: AUTH_ICONS.mail
		},
		verify: {
			title: 'Check your email',
			lead: 'Open the link we sent you to finish signing in.',
			icon: AUTH_ICONS.mail
		}
	};
	const view = $derived(VIEWS[mode]);

	function returnPath() {
		if (page.url.searchParams.has('next')) return nextPath(page.url);
		try {
			const saved = localStorage.getItem('app.lastRoute');
			if (saved?.startsWith('/') && !saved.startsWith('/login')) return saved;
		} catch {}
		return '/';
	}

	function backToSignIn() {
		mode = 'signin';
		message = '';
	}

	function signIn() {
		const next = returnPath();
		const callbackURL = next === '/' ? verifiedURL() : `${window.location.origin}${next}`;
		return usesEmail
			? authClient.signIn.email({ email: username.trim(), password, callbackURL })
			: authClient.signIn.username({ username, password, callbackURL });
	}

	async function finish() {
		if (!(await loadSession(true))) {
			message = 'You are signed in, but your profile could not be loaded. Try again.';
		}
	}

	async function onSubmit(event: SubmitEvent) {
		event.preventDefault();
		if (!username || !password || busy) return;
		busy = true;
		message = '';
		const { error } = await signIn();
		busy = false;
		if (!error) return finish();
		if (error.code === 'LEGACY_ENROLLMENT_REQUIRED') {
			mode = 'enroll';
		} else if (error.code === 'EMAIL_NOT_VERIFIED') {
			email = usesEmail ? username.trim() : '';
			mode = 'verify';
		} else {
			message = errorMessage(error);
		}
	}

	async function resend(): Promise<AuthError> {
		const { error } = await signIn();
		if (!error) void finish();
		return error?.code === 'EMAIL_NOT_VERIFIED' ? null : error;
	}

	async function signInWithPasskey() {
		busy = true;
		message = '';
		const { error } = await authClient.signIn.passkey();
		busy = false;
		if (error) message = errorMessage(error, 'Passkey sign-in did not finish.');
		else await finish();
	}

	async function enroll(event: SubmitEvent) {
		event.preventDefault();
		if (
			busy ||
			!password ||
			!email ||
			emailIssue ||
			(needsNewUsername && (!newUsername || newUsernameIssue))
		) {
			return;
		}
		busy = true;
		message = '';
		const replacement = needsNewUsername ? newUsername : undefined;
		const { data, error } = await enrollLegacyAccount({
			username,
			password,
			email: email.trim(),
			newUsername: replacement
		});
		busy = false;
		if (replacement && (!error || error.code === 'EMAIL_DELIVERY_FAILED')) {
			username = replacement;
			renamed = replacement;
			needsNewUsername = false;
		}
		if (data) {
			email = data.email;
			mode = 'verify';
			return;
		}
		if (error?.code === 'USERNAME_REPLACEMENT_REQUIRED') needsNewUsername = true;
		message = errorMessage(error);
	}

	$effect(() => {
		if ($isLoggedIn) {
			const next = returnPath();
			void goto(resolve(...([next] as Parameters<typeof resolve>)), { replace: true });
		}
	});

	onMount(async () => {
		title.set('Login');
	});
</script>

<AuthShell {...view} tabs={mode === 'signin'}>
	{#if mode === 'verify'}
		<VerifyEmail
			bind:email
			username={usesEmail ? '' : username}
			{password}
			{resend}
			onBack={backToSignIn}
		/>
	{:else if mode === 'enroll'}
		<form onsubmit={enroll}>
			<AuthField
				label="Original username"
				autocomplete="username"
				hint="Enter it exactly as before, or leave it empty if your old username was blank."
				bind:value={username}
			/>
			<AuthField
				label="Password"
				type="password"
				autocomplete="current-password"
				bind:value={password}
			/>
			<AuthField
				label="Email"
				type="email"
				autocomplete="email"
				error={emailIssue}
				bind:value={email}
			/>
			{#if needsNewUsername}
				<AuthField
					label="New username"
					autocomplete="username"
					error={newUsernameIssue}
					hint="2-32 letters, digits, dots, dashes or underscores."
					bind:value={newUsername}
				/>
			{/if}
			{#if renamed}<p class="auth-status">Your username is now {renamed}.</p>{/if}
			{#if message}<p class="auth-problem" role="alert">{message}</p>{/if}
			<div class="auth-actions">
				<button type="button" use:press class="ob-btn focus-none" onclick={backToSignIn}>
					Back
				</button>
				<button type="submit" use:press class="ob-btn primary focus-none" disabled={busy}>
					Send link
				</button>
			</div>
		</form>
	{:else}
		<form onsubmit={onSubmit}>
			<AuthField
				label="Email or username"
				autocomplete="username webauthn"
				autocapitalize="none"
				spellcheck={false}
				bind:value={username}
			/>
			<AuthField
				label="Password"
				type="password"
				autocomplete="current-password"
				bind:value={password}
			/>
			{#if message}<p class="auth-problem" role="alert">{message}</p>{/if}
			<div class="auth-actions">
				<button type="submit" use:press class="ob-btn primary focus-none" disabled={busy}>
					Sign in
				</button>
				<button
					type="button"
					use:press
					class="ob-btn focus-none"
					disabled={busy}
					onclick={signInWithPasskey}
				>
					<svg viewBox="0 0 24 24" aria-hidden="true">
						<path fill="currentColor" d={AUTH_ICONS.key} />
					</svg>
					Passkey
				</button>
			</div>
		</form>
		<div class="links">
			<a class="auth-link focus-none" href={resolve('/reset-password')}>Forgot password?</a>
			<button
				type="button"
				class="auth-link focus-none"
				onclick={() => ((mode = 'enroll'), (message = ''))}
			>
				Move an older account
			</button>
		</div>
	{/if}
</AuthShell>

<style>
	.links {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 0.25rem;
	}
</style>
