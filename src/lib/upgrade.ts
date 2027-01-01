import { readArtists } from '#lib/artists.ts';
import { refreshLibrary } from '#lib/global.svelte.ts';
import { IFS } from '#lib/ifs.ts';
import { parseMetadataFast } from '#lib/library.ts';
import { OPFS } from '#lib/opfs.ts';
import type { Song } from '#lib/types/index.ts';

type Tags = Pick<Song, 'artists' | 'albumArtist'>;

const BATCH = 200;
const READERS = 3;
const unreadable = new Set<string>();
let running = false;

async function readTags(song: Song): Promise<Tags | undefined> {
	const linked = song.source?.kind === 'linked-folder';
	try {
		const file =
			song.source?.kind === 'linked-folder'
				? await IFS.openIfAllowed(song.source)
				: await OPFS.getSong(song);
		if (!file && linked) return;
		const metadata = file && (await parseMetadataFast(file));
		return metadata ? readArtists(metadata) : { albumArtist: '' };
	} catch {
		unreadable.add(song.id);
	}
}

export async function upgradeLibrary() {
	if (running) return;
	running = true;
	try {
		const waiting = (await OPFS.get().tracks()).filter(
			({ id, albumArtist }) => albumArtist === undefined && !unreadable.has(id)
		);
		for (let at = 0; at < waiting.length; at += BATCH) {
			const batch = waiting.slice(at, at + BATCH);
			const found = new Map<string, Tags>();
			await Promise.all(
				Array.from({ length: READERS }, async () => {
					for (let song = batch.shift(); song; song = batch.shift()) {
						const tags = await readTags(song);
						if (tags) found.set(song.id, tags);
					}
				})
			);
			if (await OPFS.saveArtistTags(found)) await refreshLibrary();
		}
	} catch (error) {
		console.error('Unable to group the library by artist and album:', error);
	} finally {
		running = false;
	}
}
