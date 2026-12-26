<script lang="ts">
	import '#lib/components/wrapped/wrapped.css';
	import '#lib/components/onboarding/onboarding.css';
	import { onMount, tick, type Component } from 'svelte';
	import { cubicOut, quintInOut } from 'svelte/easing';
	import { beforeNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Account from '#lib/components/onboarding/Account.svelte';
	import Backdrop from '#lib/components/onboarding/Backdrop.svelte';
	import Dock from '#lib/components/onboarding/Dock.svelte';
	import Look from '#lib/components/onboarding/Look.svelte';
	import Music from '#lib/components/onboarding/Music.svelte';
	import Ready from '#lib/components/onboarding/Ready.svelte';
	import Welcome from '#lib/components/onboarding/Welcome.svelte';
	import { ICONS, STEP_IDS, type StepId } from '#lib/components/onboarding/types.ts';
	import { tracks } from '#lib/global.svelte.ts';
	import { importNotices, importProgress } from '#lib/library.ts';
	import { PLAYER_ICONS } from '#lib/playerUi.ts';
	import { isLoggedIn, title } from '#lib/store.ts';

	type Step = {
		id: StepId;
		label: string;
		theme: string;
		icon: string;
		component: Component<any>;
	};

	const DETAILS: Record<StepId, Omit<Step, 'id'>> = {
		welcome: { label: 'Welcome', theme: 'primary', icon: ICONS.note, component: Welcome },
		look: { label: 'Theme', theme: 'primary-container', icon: ICONS.palette, component: Look },
		music: {
			label: 'Music',
			theme: 'tertiary-container',
			icon: ICONS.folder,
			component: Music
		},
		account: { label: 'Account', theme: 'inverse', icon: ICONS.people, component: Account },
		ready: { label: 'All set', theme: 'primary', icon: PLAYER_ICONS.check, component: Ready }
	};
	const STEPS: Step[] = STEP_IDS.map((id) => ({ id, ...DETAILS[id] }));

	const stepIndex = (url: typeof page.url) =>
		Math.max(
			0,
			STEPS.findIndex((step) => step.id === url.searchParams.get('step'))
		);

	const index = $derived(stepIndex(page.url));
	const current = $derived(STEPS[index]);
	const last = $derived(index === STEPS.length - 1);
	const importing = $derived($importProgress?.running ?? false);
	const status = $derived(
		importing
			? `Adding music, ${$importProgress?.processed.toLocaleString()} so far`
			: `Step ${index + 1} of ${STEPS.length}`
	);
	const action = $derived.by(() => {
		switch (current.id) {
			case 'welcome':
				return 'Get started';
			case 'look':
				return 'Continue';
			case 'music':
				return importing || tracks().length > 0 ? 'Continue' : 'Add music later';
			case 'account':
				return $isLoggedIn ? 'Continue' : 'Not now';
			default:
				return 'Start listening';
		}
	});

	let direction = $state<1 | -1>(1);
	let stage: HTMLElement;

	const navigate = (path: string, replace = false) =>
		goto(resolve(...([path] as Parameters<typeof resolve>)), {
			replace,
			reset: !path.startsWith('/onboard')
		});
	const stepPath = (id: StepId) => (id === 'welcome' ? '/onboard' : `/onboard?step=${id}`);

	beforeNavigate(({ from, to }) => {
		if (!from || to?.url.pathname !== from.url.pathname) return;
		direction = stepIndex(to.url) >= stepIndex(from.url) ? 1 : -1;
	});

	async function go(target: number, replace = false) {
		await navigate(stepPath(STEPS[target].id), replace);
		await tick();
		stage
			.querySelector<HTMLElement>(`[data-step="${STEPS[target].id}"] h1`)
			?.focus({ preventScroll: true });
	}

	const complete = () => localStorage.setItem('hasOnboarded', 'true');

	function finish() {
		complete();
		void navigate(tracks().length > 0 ? '/tracks' : '/', true);
	}

	function onAuth(path: '/login' | '/register', returnTo: StepId) {
		complete();
		void navigate(`${path}?next=${encodeURIComponent(stepPath(returnTo))}`);
	}

	function enter(_node: Element, { dir }: { dir: 1 | -1 }) {
		if (dir > 0) {
			return {
				duration: 850,
				easing: quintInOut,
				css: (t: number) => `z-index: 2; clip-path: circle(${t * 150}% at 50% 100%);`
			};
		}
		return {
			duration: 700,
			easing: cubicOut,
			css: (t: number) => `z-index: 1; transform: scale(${1.08 - 0.08 * t});`
		};
	}

	function leave(_node: Element, { dir }: { dir: 1 | -1 }) {
		if (dir > 0) {
			return {
				duration: 850,
				easing: quintInOut,
				css: (_t: number, u: number) =>
					`z-index: 1; transform: scale(${1 + 0.08 * u}); filter: brightness(${1 - 0.35 * u});`
			};
		}
		return {
			duration: 700,
			easing: quintInOut,
			css: (t: number) => `z-index: 2; clip-path: circle(${t * 150}% at 50% 100%);`
		};
	}

	onMount(() => {
		title.set('Welcome');
		importNotices.set(false);
		return () => importNotices.set(true);
	});
</script>

<div class="onboard">
	<main class="stage" bind:this={stage}>
		{#each [current] as step (step.id)}
			<section
				class="step wt-{step.theme}"
				data-step={step.id}
				aria-label={step.label}
				in:enter={{ dir: direction }}
				out:leave={{ dir: direction }}
			>
				<Backdrop step={step.id} />
				<div class="ob-scroll">
					<step.component {onAuth} />
				</div>
			</section>
		{/each}
	</main>

	<Dock
		{index}
		total={STEPS.length}
		title={current.label}
		{status}
		icon={current.icon}
		{action}
		{last}
		onBack={() => go(index - 1, true)}
		onNext={() => (last ? finish() : go(index + 1))}
		onSkip={finish}
	/>
</div>

<style>
	.onboard {
		--dock-space: calc(12.5rem + env(safe-area-inset-bottom, 0px));
		position: relative;
		height: 100dvh;
		overflow: hidden;
		isolation: isolate;
		background: rgb(var(--m3-scheme-surface));
	}

	.stage,
	.step {
		position: absolute;
		inset: 0;
		overflow: hidden;
	}

	.step {
		background: rgb(var(--bg));
		color: rgb(var(--fg));
	}

	@media (min-width: 48rem) {
		.onboard {
			--dock-space: 8.5rem;
		}
	}
</style>
