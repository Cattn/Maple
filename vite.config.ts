import devtoolsJson from 'vite-plugin-devtools-json';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import { SvelteKitPWA } from '@vite-pwa/sveltekit';
import type { ManifestOptions } from 'vite-plugin-pwa';
import { sitemapPlugin } from 'sveltekit-sitemap/dist/plugin.js';
import rawManifest from './static/manifest.json';

const manifest = rawManifest as Partial<ManifestOptions>;
const usePolling =
	(globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
		?.CHOKIDAR_USEPOLLING === 'true';

export default defineConfig(({ mode }) => {
	const isDevelopment = mode === 'development';
	return {
		resolve: {
			dedupe: ['svelte', 'zod']
		},
		plugins: [
			tailwindcss(),
			sveltekit(),
			// Disable PWA in dev to avoid SW interfering with HMR
			!isDevelopment &&
				SvelteKitPWA({
					registerType: 'prompt',
					injectRegister: false,
					manifest,
					workbox: {
						cleanupOutdatedCaches: true,
						navigateFallback: null,
						globPatterns: ['**/*.{js,css,html,ico,png,svg,jpg,jpeg,gif,webp,woff,woff2,ttf,eot}'],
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
