import type { RO_Sitemap } from 'sveltekit-sitemap';

export const sitemap = (<const>{
   "/": true,
   "/albums": true,
   "/albums/album/[slug]": false,
   "/albums/album": true,
   "/artists": true,
   "/artists/artist/[slug]": false,
   "/artists/artist": true,
   "/developers": true,
   "/developers/[app]": false,
   "/friends": false,
   "/link": false,
   "/login": false,
   "/onboard": false,
   "/playlists": true,
   "/playlists/create": false,
   "/playlists/mix/[slug]": false,
   "/playlists/mix": true,
   "/playlists/playlist/[slug]": false,
   "/playlists/playlist": true,
   "/register": false,
   "/reset-password": false,
   "/settings": false,
   "/tracks": false,
   "/verified": false,
   "/wrapped": false
}) satisfies RO_Sitemap

export type Sitemap = typeof sitemap
