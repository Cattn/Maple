import type { Handle } from '@sveltejs/kit/hooks';
import { sitemapHook } from 'sveltekit-sitemap';
import { sitemap } from './sitemap';

const handleSitemap = sitemapHook(sitemap);

export const handle: Handle = ({ event, resolve }) => {
	const { pathname } = event.url;
	if (pathname === '/sitemap.xml' || pathname === '/robots.txt') {
		return handleSitemap({ event, resolve });
	}
	return resolve(event);
};
