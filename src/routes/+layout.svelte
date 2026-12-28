<script lang="ts">
	import '../app.css';
	import '../main.css';
	import SideBar from '#lib/components/SideBar.svelte';
	import BottomBar from '#lib/components/BottomBar.svelte';
	import MobileNowPlaying from '#lib/components/MobileNowPlaying.svelte';
	import MobileBottomNav from '#lib/components/MobileBottomNav.svelte';
	import { title, loadPreferencesStore, appUpdateReady, activeSong } from '#lib/store.ts';
	import { seekBy, togglePlay } from '#lib/player.ts';
	import { loadSession } from '#lib/api/auth.ts';
	import { SERVER } from '#lib/api/urls.ts';
	import { onMount } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { Snackbar } from 'm3-svelte';
	import { initTheme } from '#lib/theme/theme.ts';
	import { initGridColumns } from '#lib/theme/grid.ts';
	import { afterNavigate, goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import '#lib/socketManager.ts';
	import { browser, dev } from '$app/env';
	import Snackbars from '#lib/components/Snackbars.svelte';
	import { createLibrary } from '#lib/library.ts';
	import LibraryImportSheet from '#lib/components/LibraryImportSheet.svelte';
	import PasskeyPrompt from '#lib/components/PasskeyPrompt.svelte';
	import ConfirmDialog from '#lib/components/ConfirmDialog.svelte';
	import TransferDialog from '#lib/components/TransferDialog.svelte';
	import LyricsPanel from '#lib/components/LyricsPanel.svelte';
	import QueuePanel from '#lib/components/QueuePanel.svelte';
	import ConnectPanel from '#lib/components/ConnectPanel.svelte';
	import { hasLyrics } from '#lib/lyrics.ts';
	import { startRadio } from '#lib/radio.ts';
	import { savedSession, startSession, restoreSavedSession } from '#lib/session.ts';
	import { connectTarget } from '#lib/connect.ts';
	import { setSidePanel } from '#lib/sidePanel.ts';

	let { children, data } = $props();
	const initialSession = browser ? loadSession() : null;
	const apiOrigin = (() => {
		try {
			const url = new URL(SERVER);
			return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : null;
		} catch {
			return null;
		}
	})();
	const preconnectApi = $derived(apiOrigin !== null && apiOrigin !== page.url.origin);
	let lyricsOpen = $state(false);
	let queueOpen = $state(false);
	let connectOpen = $state(false);
	const showLyrics = $derived(lyricsOpen && hasLyrics($activeSong));
	const onboarding = $derived(page.url.pathname === '/onboard');
	const showSidePanel = $derived(!onboarding && (queueOpen || showLyrics || connectOpen));
	const immersiveMobile = $derived(onboarding || page.url.pathname === '/wrapped');
	const desktopLayout = new MediaQuery('min-width: 768px');
	let mobilePlayer = $state<MobileNowPlaying>();
	let devicesOffered = false;
	setSidePanel({
		get open() {
			return showSidePanel;
		},
		get docked() {
			return desktopLayout.current;
		},
		showDevices() {
			if (!desktopLayout.current) return mobilePlayer?.showDevices();
			queueOpen = false;
			connectOpen = true;
		},
		offerDevices() {
			if (showSidePanel) return;
			connectOpen = true;
			devicesOffered = true;
		},
		releaseDevices() {
			if (devicesOffered && !$connectTarget) connectOpen = false;
			devicesOffered = false;
		}
	});
	const mobileToastOffset = $derived({
		bottom: immersiveMobile && !onboarding ? '1rem' : '10.25rem'
	});
	const toastOffset = $derived(
		desktopLayout.current ? { bottom: '8rem', right: '2rem' } : mobileToastOffset
	);
	let initialNavigation = true;
	const transientPaths = [
		'/onboard',
		'/login',
		'/register',
		'/verified',
		'/reset-password',
		'/link'
	];

	$effect.pre(() => {
		page.url.pathname;
		queueOpen = false;
	});

	$effect(() => {
		if (!connectOpen) devicesOffered = false;
	});

	function rememberAppRoute(
		url: typeof page.url,
		storage: Storage,
		initial: boolean
	): string | null {
		const routeKey = 'app.lastRoute';
		const current = new URL(url.href);
		const appLaunch = current.searchParams.get('launch') === 'pwa';
		if (appLaunch) current.searchParams.delete('launch');
		const currentPath = current.pathname + current.search + current.hash;
		if (
			initial &&
			['/', '/settings'].includes(current.pathname) &&
			!current.search &&
			!current.hash
		) {
			const saved = storage.getItem(routeKey);
			if (saved?.startsWith('/')) {
				try {
					const target = new URL(saved, url.href);
					if (target.origin === url.origin && !transientPaths.includes(target.pathname)) {
						const path = target.pathname + target.search + target.hash;
						if (path !== currentPath) return path;
					}
				} catch {}
			}
		}
		if (!transientPaths.includes(current.pathname)) {
			storage.setItem(routeKey, currentPath);
		}
		return appLaunch ? currentPath : null;
	}

	function handleKeydown(e: KeyboardEvent) {
		if (e.ctrlKey || e.metaKey || e.altKey || !$activeSong.id) return;
		const target = e.target as HTMLElement;
		if (target.isContentEditable || target.closest('input, textarea, select')) return;
		if (e.key === ' ') {
			e.preventDefault();
			if (!e.repeat) togglePlay();
		} else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
			e.preventDefault();
			seekBy(e.key === 'ArrowRight' ? 1 : -1);
		}
	}

	afterNavigate(() => {
		const initial = initialNavigation;
		initialNavigation = false;
		try {
			const resumePath = rememberAppRoute(page.url, localStorage, initial);
			if (
				!window.matchMedia(
					'(display-mode: standalone), (display-mode: minimal-ui), (display-mode: fullscreen)'
				).matches
			)
				return;
			if (!localStorage.getItem('hasOnboarded')) return;
			if (resumePath) {
				void goto(resolve(...([resumePath] as Parameters<typeof resolve>)), { replace: true });
			}
		} catch {}
	});

	onMount(() => startRadio());

	onMount(() => {
		const stop = startSession();
		void restoreSavedSession($savedSession);
		return stop;
	});

	onMount(() => {
		const refreshSession = () => {
			if (
				document.visibilityState === 'visible' &&
				['/login', '/register', '/verified'].includes(page.url.pathname)
			) {
				void loadSession();
			}
		};
		window.addEventListener('focus', refreshSession);
		window.addEventListener('pageshow', refreshSession);
		document.addEventListener('visibilitychange', refreshSession);
		return () => {
			window.removeEventListener('focus', refreshSession);
			window.removeEventListener('pageshow', refreshSession);
			document.removeEventListener('visibilitychange', refreshSession);
		};
	});

	onMount(async () => {
		if (!dev && 'serviceWorker' in navigator) {
			void navigator.serviceWorker
				.register(`${resolve('/')}sw.js`, {
					scope: resolve('/'),
					updateViaCache: 'none'
				})
				.then((registration) => {
					const checkUpdate = () => {
						if (registration.waiting && navigator.serviceWorker.controller) {
							appUpdateReady.set(registration);
						} else {
							appUpdateReady.set(null);
						}
					};
					checkUpdate();
					registration.addEventListener('updatefound', () => {
						registration.installing?.addEventListener('statechange', checkUpdate);
					});
				})
				.catch((error) => console.error('Unable to register the app service worker:', error));
		}
		initTheme();
		initGridColumns();
		loadPreferencesStore.load();

		const hasOnboarded = localStorage.getItem('hasOnboarded');
		const currentPath = page.url.pathname;
		if (!hasOnboarded && !transientPaths.includes(currentPath)) {
			goto(resolve('/onboard'));
		}

		await (initialSession ?? loadSession());
	});
</script>

<input
	id="library-files"
	type="file"
	multiple
	accept="audio/*,.mp3,.flac,.m4a,.aac,.ogg,.opus,.wav,.wma"
	class="hidden"
	onchange={async (e) => {
		const input = e.currentTarget as HTMLInputElement;
		const files = input.files ? Array.from(input.files) : [];
		input.value = '';
		if (files.length > 0) {
			await createLibrary(files);
		}
	}}
/>

<LibraryImportSheet />

<PasskeyPrompt />

<ConfirmDialog />

<TransferDialog />

<Snackbars
	bottom={toastOffset.bottom}
	right={'right' in toastOffset ? toastOffset.right : undefined}
/>

<svelte:window onkeydown={handleKeydown} />

<svelte:head>
	{#if preconnectApi && apiOrigin}
		<link rel="preconnect" href={apiOrigin} crossorigin="anonymous" />
		<link rel="dns-prefetch" href={apiOrigin} />
	{/if}
	<link rel="manifest" href={`${resolve('/')}${dev ? 'manifest.json' : 'manifest.webmanifest'}`} />
	<title>{$title}</title>
</svelte:head>

<div class={onboarding ? 'hidden' : 'contents'}>
	<SideBar />
</div>
<div
	class={[
		'fixed inset-0 md:grid',
		!onboarding && 'md:bottom-28 md:left-23',
		immersiveMobile ? 'bottom-0' : 'bottom-[calc(10rem+env(safe-area-inset-bottom))]',
		showSidePanel &&
			'md:bg-surface md:grid-cols-[minmax(0,1fr)_minmax(15rem,32%)] md:grid-rows-1 md:gap-4 md:p-4 md:pb-0'
	]}
>
	<div
		class={[
			'h-full min-h-0 min-w-0',
			showSidePanel && 'md:overflow-clip md:rounded-3xl',
			(queueOpen || connectOpen) && showLyrics && 'md:hidden'
		]}
	>
		<div
			class={[
				'@container h-full overflow-x-hidden overflow-y-auto overscroll-y-contain',
				showSidePanel && 'inset-scrollbar'
			]}
		>
			<div>
				{@render children()}
			</div>
		</div>
	</div>
	<div class={['hidden', !onboarding && 'md:contents']}>
		{#if showLyrics}
			<LyricsPanel onClose={() => (lyricsOpen = false)} />
		{/if}
		{#if connectOpen}
			<ConnectPanel onClose={() => (connectOpen = false)} />
		{:else if queueOpen}
			<QueuePanel onClose={() => (queueOpen = false)} />
		{/if}
	</div>
</div>

<div class={['hidden', !onboarding && 'md:block']}>
	<BottomBar bind:lyricsOpen bind:queueOpen bind:connectOpen />
</div>

<div class={[immersiveMobile ? 'hidden' : 'block', 'md:hidden']}>
	<MobileNowPlaying bind:this={mobilePlayer} />
	<MobileBottomNav />
</div>
<Snackbar />
