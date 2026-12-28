import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
//import adapter from '@sveltejs/adapter-auto';
import adapter from '@sveltejs/adapter-node';
//import adapter from '@sveltejs/adapter-cloudflare';
import devtoolsJson from 'vite-plugin-devtools-json';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import { withPwa } from '@vite-pwa/sveltekit';
import type { ManifestOptions } from '@unplugin-pwa/core';
import { sitemapPlugin } from 'sveltekit-sitemap/dist/plugin.js';
import rawManifest from './static/manifest.json' with { type: 'json' };

const manifest = rawManifest as Partial<ManifestOptions>;
const usePolling =
	(globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
		?.CHOKIDAR_USEPOLLING === 'true';

const DEPRECATED_SYNTAX = [
	'action_deprecated',
	'class_directive_deprecated',
	'const_tag_deprecated',
	'event_directive_deprecated'
];

const kit: Parameters<typeof sveltekit>[0] = {
	// adapter-auto only supports some environments, see https://kit.svelte.dev/docs/adapter-auto for a list.
	// If your environment is not supported or you settled on a specific environment, switch out the adapter.
	// See https://kit.svelte.dev/docs/adapters for more information about adapters.
	/* adapter: adapter({
		// See below for an explanation of these options
		routes: {
			include: ['/*'],
			exclude: ['<all>']
		}
	}) */
	adapter: adapter(),
	preprocess: [vitePreprocess({})],
	compilerOptions: {
		experimental: {
			async: true
		},
		warningFilter: ({ code }) => !DEPRECATED_SYNTAX.includes(code)
	}
};

export default defineConfig(({ mode }) => {
	const isDevelopment = mode === 'development';
	return {
		resolve: {
			dedupe: ['svelte', 'zod']
		},
		plugins: [
			tailwindcss(),
			// Disable PWA in dev to avoid SW interfering with HMR
			isDevelopment
				? sveltekit(kit)
				: withPwa(kit, {
						strategies: 'generateSW',
						registerType: 'prompt',
						injectRegister: false,
						manifest,
						generateSW: {
							cleanupOutdatedCaches: true,
							navigateFallback: null,
							globStrict: false,
							globPatterns: ['client/**/*.{js,css,html,ico,png,svg,jpg,jpeg,gif,webp,woff,woff2,ttf,eot}'],
							runtimeCaching: [
								{
									urlPattern: ({ request, url }) =>
										request.mode === 'navigate' &&
										url.origin === self.location.origin &&
										!url.searchParams.has('token'),
									handler: 'NetworkFirst',
									options: {
										cacheName: 'api-cache',
										networkTimeoutSeconds: 2,
										matchOptions: { ignoreSearch: true },
										expiration: {
											maxEntries: 50,
											maxAgeSeconds: 60 * 60 * 24 * 30
										},
										cacheableResponse: { statuses: [0, 200] }
									}
								},
								{
									urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
									handler: 'StaleWhileRevalidate',
									options: {
										cacheName: 'google-fonts-stylesheets',
										expiration: {
											maxEntries: 10,
											maxAgeSeconds: 60 * 60 * 24 * 365
										},
										cacheableResponse: { statuses: [0, 200] }
									}
								},
								{
									urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
									handler: 'CacheFirst',
									options: {
										cacheName: 'google-fonts-webfonts',
										expiration: {
											maxEntries: 30,
											maxAgeSeconds: 60 * 60 * 24 * 365
										},
										cacheableResponse: { statuses: [0, 200] }
									}
								}
							]
						},
						devOptions: { enabled: false }
					}),
			!isDevelopment &&
				sitemapPlugin({
					routesDir: './src/routes',
					sitemapFile: './src/sitemap.ts'
				}),
			!isDevelopment && devtoolsJson()
		].filter(Boolean),
		optimizeDeps: {
			include: ['peerjs', 'hash-wasm', 'socket.io-client', 'zod', 'uuid'],
			exclude: ['svelte']
		},
		server: {
			// IPv4 only. On Windows "localhost" otherwise binds to ::1, and Firefox can't gather
			// WebRTC candidates on a page loaded over IPv6 loopback, so device transfers fail there.
			// `npm run dev -- --host` still overrides this for testing from other devices.
			host: '127.0.0.1',
			warmup: {
				ssrFiles: ['./src/routes/+layout.svelte', './src/routes/+page.svelte'],
				clientFiles: ['./src/routes/+layout.svelte', './src/routes/+page.svelte']
			},
			watch: {
				usePolling,
				ignored: ['**/api/node_modules/**', '**/benchmarks/results*.json']
			}
		}
	};
});
