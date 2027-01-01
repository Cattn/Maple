import type { Album, Artist, Playlist, Song } from '#lib/types/index.ts';
import type { StatsSnapshot } from '#lib/stats.ts';
import { SERVER } from '#lib/api/urls.ts';
import { dir, file, write } from 'opfs-tools';
import { toast } from '#lib/toast.ts';
import { artistsOf, sameAlbum } from '#lib/artists.ts';

export const IMAGE_CHANGED_EVENT = 'maple:image-changed';
export const LIBRARY_CHANGED_EVENT = 'maple:library-changed';
export const TRACKS_CHANGED_EVENT = 'maple:tracks-changed';

const TRACKS_FILE = '/tracks/tracks.json';
const ALBUMS_FILE = '/albums/albums.json';
const ARTISTS_FILE = '/artists/artists.json';
const PLAYLISTS_FILE = '/playlists/playlists.json';

type TrackCollection = Album | Artist | Playlist;

const hasId = (id: string) => (item: Album | Artist) =>
	item.id === id || !!item.previousIds?.includes(id);

function trackKey(title: string, artist: string) {
	return JSON.stringify([title, artist]);
}

function removeWhere<T>(list: T[], matches: (item: T) => boolean): T[] {
	const removed: T[] = [];
	let kept = 0;
	for (const item of list) {
		if (matches(item)) removed.push(item);
		else list[kept++] = item;
	}
	list.length = kept;
	return removed;
}

export class OPFS {
	private static albumsCache: Album[] | null = null;
	private static artistsCache: Artist[] | null = null;
	private static tracksCache: Song[] | null = null;
	private static playlistsCache: Playlist[] | null = null;
	private static statsCache: StatsSnapshot | null = null;
	private static readonly MAX_IMAGE_URL_CACHE = 450;
	private static imageUrlCache: Map<string, string> = new Map();
	private static SERVER = SERVER;

	private static async getCache<T>(path: string, cache: T[] | null): Promise<T[]> {
		if (cache !== null) return cache;
		try {
			const content = await file(path).text();
			if (!content?.trim()) return (await this.readUnfinished<T>(path)) ?? [];
			const json = JSON.parse(content);
			return Array.isArray(json) ? json : [];
		} catch (error) {
			const unfinished = await this.readUnfinished<T>(path);
			if (unfinished) return unfinished;
			console.error(`OPFS: failed to read ${path}`, error);
			throw error;
		}
	}

	private static async readUnfinished<T>(path: string): Promise<T[] | undefined> {
		try {
			const json = JSON.parse(await file(`${path}.next`).text());
			return Array.isArray(json) ? json : undefined;
		} catch {
			return undefined;
		}
	}

	private static async writeSafely<T>(path: string, items: T[]): Promise<void> {
		await write(`${path}.next`, JSON.stringify(items));
		await this.writeJson(path, items);
		await file(`${path}.next`).remove();
	}

	private static deferJsonWrites = false;
	private static pendingTrackRead: Promise<Song[]> | undefined;
	private static pendingWrites = new Map<string, Promise<void>>();
	private static pendingImport: Promise<void> = Promise.resolve();
	private static pendingImages: Promise<unknown> = Promise.resolve();
	private static imagePaths = new WeakMap<Blob, Promise<string>>();
	private static managedTracks: { tracks: Song[]; byKey: Map<string, Song[]> } | null = null;

	private static async writeJson<T>(path: string, items: T[]): Promise<void> {
		const pending = (this.pendingWrites.get(path) ?? Promise.resolve()).then(() =>
			write(path, JSON.stringify(items))
		);
		this.pendingWrites.set(
			path,
			pending.catch(() => {})
		);
		await pending;
	}

	private static async writeCache<T>(path: string, cache: T[]): Promise<void> {
		if (this.deferJsonWrites && path !== PLAYLISTS_FILE) return;
		await this.writeJson(path, cache);
		if (typeof window !== 'undefined') {
			window.dispatchEvent(new CustomEvent(LIBRARY_CHANGED_EVENT, { detail: path }));
		}
	}

	private static withImages<T>(work: () => Promise<T>): Promise<T> {
		const run = this.pendingImages.then(work);
		this.pendingImages = run.catch(() => {});
		return run;
	}

	private static imagePath(image: Blob): Promise<string> {
		let path = this.imagePaths.get(image);
		if (!path) {
			path = image
				.arrayBuffer()
				.then((buffer) => crypto.subtle.digest('SHA-256', buffer))
				.then((hash) => {
					const hex = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0'));
					return `/images/cover-${hex.join('')}.image`;
				});
			this.imagePaths.set(image, path);
		}
		return path;
	}

	private static async withStoredImage<T>(
		image: Blob,
		reference: (path: string) => T
	): Promise<T> {
		const path = await this.imagePath(image);
		return this.withImages(async () => {
			const stored = await file(path).getOriginFile();
			if (stored?.size !== image.size) {
				try {
					await write(path, await image.arrayBuffer());
				} catch (error) {
					await file(path)
						.remove()
						.catch(() => {});
					throw error;
				}
				this.forgetImage(path);
			}
			return reference(path);
		});
	}

	private static async removeUnusedImages(images: unknown[]): Promise<void> {
		const unused = new Set(
			images.filter(
				(image): image is string => typeof image === 'string' && image.startsWith('/images/')
			)
		);
		if (!unused.size) return;
		try {
			await this.withImages(async () => {
				const collections = await this.readCollections();
				const tracks = await this.readTracksCache();
				for (const list of [
					tracks,
					collections.albums,
					collections.artists,
					collections.playlists
				]) {
					for (const { image } of list) unused.delete(image as string);
				}
				await Promise.all([...unused].map((path) => file(path).remove()));
			});
		} catch (error) {
			console.error('OPFS: failed to remove unused images', error);
		}
	}

	private static async readCollections() {
		const [albums, artists, playlists] = await Promise.all([
			this.getCache<Album>(ALBUMS_FILE, this.albumsCache),
			this.getCache<Artist>(ARTISTS_FILE, this.artistsCache),
			this.getCache<Playlist>(PLAYLISTS_FILE, this.playlistsCache)
		]);
		return {
			albums: (this.albumsCache ??= albums),
			artists: (this.artistsCache ??= artists),
			playlists: (this.playlistsCache ??= playlists)
		};
	}

	private static async readTracksCache(): Promise<Song[]> {
		const cached = this.tracksCache;
		if (cached !== null) return cached;
		this.pendingTrackRead ??= this.getCache<Song>('/tracks/tracks.json', cached)
			.then((tracks) => {
				if (this.tracksCache === cached) this.tracksCache = tracks;
				return this.tracksCache ?? tracks;
			})
			.finally(() => {
				this.pendingTrackRead = undefined;
			});
		return this.pendingTrackRead;
	}

	private static async writeTracksCache(tracks: Song[], flush = false): Promise<void> {
		if (this.deferJsonWrites && !flush) return;
		await this.writeJson(TRACKS_FILE, tracks);
		if (typeof window !== 'undefined') window.dispatchEvent(new Event(TRACKS_CHANGED_EVENT));
	}

	public static async withImportLock<T>(importTracks: () => Promise<T>): Promise<T> {
		const run = async () => {
			await this.initializeLibrary();
			await this.pendingTrackRead;
			await Promise.all(this.pendingWrites.values());
			[this.tracksCache, this.albumsCache, this.artistsCache] = await Promise.all([
				this.getCache<Song>('/tracks/tracks.json', null),
				this.getCache<Album>('/albums/albums.json', null),
				this.getCache<Artist>('/artists/artists.json', null)
			]);
			return importTracks();
		};

		if (typeof navigator !== 'undefined' && navigator.locks) {
			return navigator.locks.request('maple-library-import', run);
		}

		const pending = this.pendingImport.then(run);
		this.pendingImport = pending.then(() => {}, () => {});
		return pending;
	}

	public static async beginImport(): Promise<void> {
		await this.readTracksCache();
		this.albumsCache = await this.getCache('/albums/albums.json', this.albumsCache);
		this.artistsCache = await this.getCache('/artists/artists.json', this.artistsCache);
		this.deferJsonWrites = true;
	}

	public static async flushImport(): Promise<void> {
		await Promise.all([
			this.tracksCache && this.writeTracksCache(this.tracksCache, true),
			this.albumsCache && this.writeJson(ALBUMS_FILE, this.albumsCache),
			this.artistsCache && this.writeJson(ARTISTS_FILE, this.artistsCache)
		]);
	}

	public static async endImport(): Promise<void> {
		this.deferJsonWrites = false;
		await this.regroupLibrary().catch((error) => {
			console.error('OPFS: failed to group albums after an import', error);
		});
		await this.flushImport();
	}

	public static async regroupLibrary(): Promise<boolean> {
		const { regroup } = await import('#lib/regroup.ts');
		const tracks = await this.readTracksCache();
		const before = await this.readCollections();
		const { albums, artists } = regroup({ tracks, ...before });
		if (albums) {
			this.albumsCache = albums;
			await this.writeSafely(ALBUMS_FILE, albums);
		}
		if (artists) {
			this.artistsCache = artists;
			await this.writeSafely(ARTISTS_FILE, artists);
		}
		if (!albums && !artists) return false;
		await this.removeUnusedImages([...before.albums, ...before.artists].map(({ image }) => image));
		return true;
	}

	public static async saveArtistTags(
		found: Map<string, Pick<Song, 'artists' | 'albumArtist'>>
	): Promise<boolean> {
		if (!found.size) {
			const { regroup } = await import('#lib/regroup.ts');
			const tracks = await this.readTracksCache();
			const { albums, artists } = regroup({ tracks, ...(await this.readCollections()) });
			if (!albums && !artists) return false;
		}
		return this.withImportLock(async () => {
			const tracks = await this.readTracksCache();
			for (const track of tracks) Object.assign(track, found.get(track.id));
			await this.regroupLibrary();
			if (found.size) await this.writeSafely(TRACKS_FILE, tracks);
			return true;
		});
	}

	public static async requestPersistentStorage(): Promise<boolean> {
		if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false;
		try {
			if (await navigator.storage.persisted?.()) return true;
			return await navigator.storage.persist();
		} catch (error) {
			console.error('OPFS: persist() failed', error);
			return false;
		}
	}

	public static rememberLibrarySize(count: number) {
		try {
			localStorage.setItem('maple.libraryCount', String(count));
		} catch {
			/* ignore */
		}
	}

	public static expectedLibrarySize(): number {
		try {
			return Number(localStorage.getItem('maple.libraryCount') || 0);
		} catch {
			return 0;
		}
	}

	private static async ensureConfigDir() {
		const exists = await dir('/config').exists();
		if (!exists) {
			await dir('/config').create();
		}
	}

	public static async initializeLibrary() {
		if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory) {
			throw new Error(
				typeof window !== 'undefined' && !window.isSecureContext
					? 'Music storage requires HTTPS. Open Maple using an HTTPS link or localhost.'
					: 'Music storage is unavailable in this browser. Try a supported browser with site storage enabled.'
			);
		}
		const paths = ['albums', 'artists', 'tracks', 'playlists', 'config', 'images'].map(
			(p) => `/${p}`
		);
		const files = [
			{ path: '/playlists/playlists.json', content: '[]' },
			{ path: '/albums/albums.json', content: '[]' },
			{ path: '/artists/artists.json', content: '[]' },
			{ path: '/config/config.json', content: '{}' },
			{ path: '/config/stats.json', content: '{}' },
			{ path: '/tracks/tracks.json', content: '[]' }
		];

		await Promise.all(
			paths.map((p) =>
				dir(p)
					.exists()
					.then(async (exists) => {
						if (!exists) await dir(p).create();
					})
			)
		);

		await Promise.all(
			files.map(async (f) => {
				try {
					if ((await file(f.path).getSize()) > 0) return;
					const unfinished = await this.readUnfinished(f.path);
					await write(f.path, unfinished ? JSON.stringify(unfinished) : f.content);
				} catch (error) {
					console.error(`OPFS: skip init write for ${f.path}`, error);
				}
			})
		);
	}

	public static async ifExists(path: string) {
		const exists = await dir(path).exists();
		return exists;
	}

	public static async ls(path: string) {
		const files = await dir(path).children();
		return files;
	}

	public static async clearLibrary() {
		toast('Clearing library...');
		const paths = ['albums', 'artists', 'tracks', 'playlists', 'images'].map((p) => `/${p}`);
		await Promise.all([
			...paths.map((p) =>
				dir(p)
					.remove()
					.then(() => Promise.resolve())
			),
			file('/config/config.json')
				.remove()
				.catch(() => {})
		]);
		this.resetLibraryCache();
		this.clearImageUrlCache();
		localStorage.removeItem('recentlyPlayed');
		this.rememberLibrarySize(0);
		toast('Library cleared');
	}

	private static resetLibraryCache() {
		this.tracksCache = [];
		this.albumsCache = [];
		this.artistsCache = [];
		this.playlistsCache = [];
	}

	public static invalidateLibraryCache() {
		this.tracksCache = null;
		this.albumsCache = null;
		this.artistsCache = null;
		this.playlistsCache = null;
	}

	private static clearImageUrlCache() {
		for (const url of this.imageUrlCache.values()) {
			URL.revokeObjectURL(url);
		}
		this.imageUrlCache.clear();
	}

	private static touchImageUrl(path: string): string | undefined {
		const url = this.imageUrlCache.get(path);
		if (url === undefined) return undefined;
		this.imageUrlCache.delete(path);
		this.imageUrlCache.set(path, url);
		return url;
	}

	private static storeImageUrl(path: string, url: string): string {
		const existing = this.imageUrlCache.get(path);
		if (existing !== undefined) {
			if (existing !== url) URL.revokeObjectURL(url);
			this.imageUrlCache.delete(path);
			this.imageUrlCache.set(path, existing);
			return existing;
		}
		this.imageUrlCache.set(path, url);
		while (this.imageUrlCache.size > this.MAX_IMAGE_URL_CACHE) {
			const oldestKey = this.imageUrlCache.keys().next().value;
			if (oldestKey === undefined) break;
			const oldestUrl = this.imageUrlCache.get(oldestKey);
			this.imageUrlCache.delete(oldestKey);
			if (oldestUrl) URL.revokeObjectURL(oldestUrl);
		}
		return url;
	}

	public static async libraryExists() {
		const exists = await file('/tracks/tracks.json').exists();
		if (!exists) this.resetLibraryCache();
		return exists;
	}

	public static cachedImageUrl(path: string) {
		return this.touchImageUrl(path);
	}

	public static cacheImageBlob(path: string, blob: Blob): string {
		const existing = this.touchImageUrl(path);
		if (existing) return existing;
		if (blob.size === 0) throw new Error(`Image is empty or missing: ${path}`);
		const url = URL.createObjectURL(blob);
		return this.storeImageUrl(path, url);
	}

	public static forgetImage(path: string) {
		const url = this.imageUrlCache.get(path);
		if (url) URL.revokeObjectURL(url);
		this.imageUrlCache.delete(path);
		if (typeof window !== 'undefined') {
			window.dispatchEvent(new CustomEvent(IMAGE_CHANGED_EVENT, { detail: path }));
		}
	}

	public static async getImageUrl(path: string) {
		const cached = this.touchImageUrl(path);
		if (cached) return cached;
		const originFile = await file(path, 'r').getOriginFile();
		if (!originFile || originFile.size === 0) {
			throw new Error(`Image is empty or missing: ${path}`);
		}
		return this.cacheImageBlob(path, originFile);
	}

	private static saveStatsQueue: Promise<void> = Promise.resolve();

	public static async getStats() {
		if (this.statsCache) return this.statsCache;
		try {
			const content = await file('/config/stats.json').text();
			const parsed = JSON.parse(content || 'null');
			if (parsed && typeof parsed === 'object') {
				this.statsCache = parsed as StatsSnapshot;
				return this.statsCache;
			}
		} catch {
			return null;
		}
		return null;
	}

	public static async saveStats(snapshot: StatsSnapshot) {
		this.statsCache = snapshot;
		const currentQueue = this.saveStatsQueue;
		this.saveStatsQueue = currentQueue
			.then(async () => {
				await this.ensureConfigDir();
				await write('/config/stats.json', JSON.stringify(snapshot));
			})
			.catch(() => {});
		await this.saveStatsQueue;
	}

	public static async addAlbum(album: Album, id: string) {
		this.albumsCache = await this.getCache('/albums/albums.json', this.albumsCache);

		const existingAlbum = this.albumsCache.find((entry) => sameAlbum(entry, album));
		if (existingAlbum) {
			if (!existingAlbum.tracks) {
				existingAlbum.tracks = [];
			}
			existingAlbum.tracks.push(id);
			await this.writeCache('/albums/albums.json', this.albumsCache);
			return;
		}

		if (!album.tracks) {
			album.tracks = [];
		}
		album.tracks.push(id);
		const albums = this.albumsCache;
		const add = (image: Album['image']) => {
			album.image = image;
			this.albumsCache ??= albums;
			this.albumsCache.push(album);
		};
		if (album.image instanceof Blob) await this.withStoredImage(album.image, add);
		else add(album.image);
		await this.writeCache('/albums/albums.json', this.albumsCache);
	}

	public static async addArtist(artist: Artist, id: string, album: string) {
		this.artistsCache = await this.getCache('/artists/artists.json', this.artistsCache);

		const existingArtist = this.artistsCache.find((a) => a.name === artist.name);
		const target = existingArtist ?? artist;
		if (!target.tracks) {
			target.tracks = [];
		}
		target.tracks.push(id);
		target.albums = [...new Set([...(target.albums ?? []), album])];
		if (!existingArtist) this.artistsCache.push(artist);
		await this.writeCache('/artists/artists.json', this.artistsCache);
	}

	public static async removeFile(id: string, ext: string) {
		await file(`/tracks/${id}.${ext}`)
			.remove()
			.catch(() => {});
	}

	public static async addFile(id: string, audio: File) {
		const extension = audio.name.split('.').pop();
		const fileContent = await audio.arrayBuffer();
		await write(`/tracks/${id}.${extension}`, fileContent);
	}

	private static managedByKey(tracks: Song[]): Map<string, Song[]> {
		if (this.managedTracks?.tracks !== tracks) {
			const byKey = new Map<string, Song[]>();
			for (const track of tracks) {
				if (track.source?.kind === 'linked-folder') continue;
				const key = trackKey(track.title, track.artist);
				const existing = byKey.get(key);
				if (existing) existing.push(track);
				else byKey.set(key, [track]);
			}
			this.managedTracks = { tracks, byKey };
		}
		return this.managedTracks.byKey;
	}

	public static async hasTrack(title: string, artist: string): Promise<boolean> {
		return this.managedByKey(await this.readTracksCache()).has(trackKey(title, artist));
	}

	public static async findManagedTracks(title: string, artist: string): Promise<Song[]> {
		return [...(this.managedByKey(await this.readTracksCache()).get(trackKey(title, artist)) ?? [])];
	}

	public static async discardImportedTrack(track: Song): Promise<void> {
		const removed = await this.removeTracks([track.id], true);
		if (!removed.length && track.source?.kind !== 'linked-folder') {
			await this.removeFile(track.id, track.ext);
		}
	}

	/**
	 * Add a track's library entry. Returns false, adding nothing, if Maple already stores a track
	 * with the same title and artist, unless `allowDuplicate` is set.
	 */
	public static async addTrack(track: Song, allowDuplicate = false): Promise<boolean> {
		const tracks = await this.readTracksCache();
		if (
			!allowDuplicate &&
			track.source?.kind !== 'linked-folder' &&
			this.managedByKey(tracks).has(trackKey(track.title, track.artist))
		) {
			return false;
		}

		const add = (image: Song['image']) => {
			const current = this.tracksCache ?? tracks;
			const byKey = this.managedByKey(current);
			const saved = { ...track, image };
			current.push(saved);
			if (track.source?.kind !== 'linked-folder') {
				const key = trackKey(track.title, track.artist);
				const list = byKey.get(key);
				if (list) list.push(saved);
				else byKey.set(key, [saved]);
			}
			return current;
		};
		const updated =
			track.image instanceof Blob
				? await this.withStoredImage(track.image, add)
				: add(track.image);
		await this.writeTracksCache(updated);
		return true;
	}

	public static async replaceTrackInPlace(track: Song, old: Song): Promise<void> {
		if (track.id !== old.id) throw new Error('Only a track with the same ID can be replaced in place.');
		const tracks = await this.readTracksCache();
		if (!tracks.some((t) => t.id === old.id)) {
			throw new Error('The track to replace is no longer in the library.');
		}

		const replace = (image: Song['image']) => {
			const index = tracks.findIndex((t) => t.id === old.id);
			if (index === -1) throw new Error('The track to replace is no longer in the library.');
			tracks[index] = { ...track, image };
			this.managedTracks = null;
		};
		if (track.image instanceof Blob) await this.withStoredImage(track.image, replace);
		else replace(track.image);
		await this.writeTracksCache(tracks);

		const overwritten = track.source?.kind !== 'linked-folder' && track.ext === old.ext;
		if (old.source?.kind !== 'linked-folder' && !overwritten) {
			await file(`/tracks/${old.id}.${old.ext}`)
				.remove()
				.catch(() => {});
		}

		const { albums, artists } = await this.readCollections();
		await Promise.all([
			this.detachTracks(ALBUMS_FILE, albums, new Set([track.id])),
			this.detachTracks(ARTISTS_FILE, artists, new Set([track.id]))
		]);
		await this.removeUnusedImages([old.image, `/images/${old.id}.image`]);
	}

	public static async replaceTrack(old: Song, replacementId: string): Promise<void> {
		for (const playlist of await this.get().playlists()) {
			const index = playlist.tracks?.indexOf(old.id) ?? -1;
			if (index === -1 || !playlist.tracks) continue;
			if (playlist.tracks.includes(replacementId)) playlist.tracks.splice(index, 1);
			else playlist.tracks[index] = replacementId;
			await this.playlist().edit(playlist);
		}
		await this.removeTracks([old.id], true);
	}

	public static async getSong(track: Song) {
		return file(`/tracks/${track.id}.${track.ext}`).getOriginFile();
	}

	public static async addPlaylist(playlist: Playlist) {
		if (!this.playlistsCache) {
			this.playlistsCache = await this.getCache('/playlists/playlists.json', this.playlistsCache);
		}

		const now = Date.now();
		playlist.createdAt ??= now;
		playlist.modifiedAt ??= playlist.createdAt;

		const playlists = this.playlistsCache;
		const add = (image: Playlist['image']) => {
			playlist.image = image;
			this.playlistsCache ??= playlists;
			this.playlistsCache.push(playlist);
		};
		if (playlist.image instanceof Blob) await this.withStoredImage(playlist.image, add);
		else add(playlist.image);
		await this.writeCache('/playlists/playlists.json', this.playlistsCache);
	}

	public static get = () => ({
		tracks: () => this.readTracksCache(),

		track: async (id: string) => {
			const tracks = await this.readTracksCache();
			return tracks.find((t) => t.id === id);
		},

		albums: async () => {
			this.albumsCache = await this.getCache('/albums/albums.json', this.albumsCache);
			return this.albumsCache;
		},

		album: async (id: string) => {
			this.albumsCache = await this.getCache('/albums/albums.json', this.albumsCache);
			return this.albumsCache.find(hasId(id));
		},

		artists: async () => {
			this.artistsCache = await this.getCache('/artists/artists.json', this.artistsCache);
			return this.artistsCache;
		},

		artist: async (id: string) => {
			this.artistsCache = await this.getCache('/artists/artists.json', this.artistsCache);
			return this.artistsCache.find(hasId(id));
		},

		image: async (image: string) => {
			const imageArrayBuffer = await file(`${image}`).arrayBuffer();
			return new Response(imageArrayBuffer);
		},

		playlists: async () => {
			if (!this.playlistsCache) {
				this.playlistsCache = await this.getCache('/playlists/playlists.json', this.playlistsCache);
			}
			let changed = false;
			const now = Date.now();
			for (const p of this.playlistsCache) {
				if (p.createdAt == null) {
					p.createdAt = now;
					changed = true;
				}
				if (p.modifiedAt == null) {
					p.modifiedAt = p.createdAt;
					changed = true;
				}
			}
			if (changed) {
				await this.writeCache('/playlists/playlists.json', this.playlistsCache);
			}
			return this.playlistsCache;
		},

		playlist: async (id: string) => {
			if (!this.playlistsCache) {
				this.playlistsCache = await this.getCache('/playlists/playlists.json', this.playlistsCache);
			}
			const found = this.playlistsCache.find((p) => p.id === id);
			if (found) {
				const now = Date.now();
				let changed = false;
				if (found.createdAt == null) {
					found.createdAt = now;
					changed = true;
				}
				if (found.modifiedAt == null) {
					found.modifiedAt = found.createdAt;
					changed = true;
				}
				if (changed) {
					await this.writeCache('/playlists/playlists.json', this.playlistsCache);
				}
			}
			return found;
		}
	});

	public static album = () => ({
		/** Save changes to an album. Pass `previousId` when the album's ID is changing too. */
		edit: async (album: Album, previousId = album.id) => {
			if (!this.albumsCache) {
				this.albumsCache = await this.getCache('/albums/albums.json', this.albumsCache);
			}
			const index = this.albumsCache.findIndex((a) => a.id === previousId);
			if (index !== -1) {
				const albums = this.albumsCache;
				const previousImage = albums[index].image;
				const save = (image: Album['image']) => {
					album.image = image;
					this.albumsCache ??= albums;
					const at = this.albumsCache.findIndex((entry) => entry.id === previousId);
					if (at !== -1) this.albumsCache[at] = album;
				};
				if (album.image instanceof Blob) await this.withStoredImage(album.image, save);
				else save(album.image);
				await this.writeCache('/albums/albums.json', this.albumsCache);
				if (previousImage !== album.image) {
					await this.removeUnusedImages([previousImage, `/images/${previousId}.image`]);
				}
			}
		},

		delete: async (album: Album) => {
			if (!this.albumsCache) {
				this.albumsCache = await this.getCache('/albums/albums.json', this.albumsCache);
			}
			const index = this.albumsCache.findIndex((a) => a.id === album.id);
			if (index !== -1) {
				this.albumsCache.splice(index, 1);
				await this.writeCache('/albums/albums.json', this.albumsCache);
				await this.removeUnusedImages([album.image, `/images/${album.id}.image`]);
			}
		},

		deleteWithTracks: async (album: Album) => {
			const current = (await this.get().album(album.id)) ?? album;
			return this.deleteTracks(current.tracks ?? []);
		}
	});

	public static async removeFolderTracks(folderId: string) {
		const tracks = await this.get().tracks();
		const removed = new Set(
			tracks.filter(({ source }) => source?.kind === 'linked-folder' && source.folderId === folderId)
				.map(({ id }) => id)
		);
		if (!removed.size) return removed;
		await this.removeTracks(removed, true);
		return removed;
	}

	public static async deleteTracks(ids: Iterable<string>): Promise<string[]> {
		return (await this.removeTracks(ids, true)).map(({ id }) => id);
	}

	private static async detachTracks<T extends TrackCollection>(
		path: string,
		collections: T[],
		ids: Set<string>,
		pruneEmpty = false
	): Promise<T[]> {
		let changed = false;
		for (const collection of collections) {
			if (!collection.tracks?.some((id) => ids.has(id))) continue;
			collection.tracks = collection.tracks.filter((id) => !ids.has(id));
			if (path === PLAYLISTS_FILE) {
				const playlist = collection as Playlist;
				const now = Date.now();
				playlist.createdAt ??= now;
				playlist.modifiedAt = now;
			}
			changed = true;
		}
		const empty = pruneEmpty ? removeWhere(collections, ({ tracks }) => !tracks?.length) : [];
		if (changed || empty.length) await this.writeCache(path, collections);
		return empty;
	}

	private static async removeTracks(ids: Iterable<string>, pruneEmpty: boolean): Promise<Song[]> {
		const wanted = new Set(ids);
		const tracks = await this.readTracksCache();
		const { albums, artists, playlists } = await this.readCollections();
		const removed = removeWhere(tracks, ({ id }) => wanted.has(id));
		if (removed.length) this.managedTracks = null;
		const [, emptyAlbums, emptyArtists] = await Promise.all([
			removed.length ? this.writeTracksCache(tracks) : undefined,
			this.detachTracks(ALBUMS_FILE, albums, wanted, pruneEmpty),
			this.detachTracks(ARTISTS_FILE, artists, wanted, pruneEmpty),
			this.detachTracks(PLAYLISTS_FILE, playlists, wanted)
		]);
		await Promise.all([
			...removed
				.filter(({ source }) => source?.kind !== 'linked-folder')
				.map(({ id, ext }) => this.removeFile(id, ext)),
			this.removeUnusedImages(
				[...removed, ...emptyAlbums, ...emptyArtists].flatMap(({ id, image }) => [
					image,
					`/images/${id}.image`
				])
			)
		]);
		return removed;
	}

	public static async pruneEmptyCollections() {
		await this.removeTracks([], true);
	}

	public static async downloadFile(path: string) {
		const fileArrayBuffer = await file(path).arrayBuffer();
		let fileName = await file(path).name;
		let returnArray = [fileName, new Response(fileArrayBuffer)];
		return returnArray;
	}

	public static artist = () => ({
		edit: async (artist: Artist) => {
			if (!this.artistsCache) {
				this.artistsCache = await this.getCache('/artists/artists.json', this.artistsCache);
			}
			const index = this.artistsCache.findIndex((a) => a.id === artist.id);
			if (index !== -1) {
				if (artist.albums) artist.albums = [...new Set(artist.albums)];
				const artists = this.artistsCache;
				const previousImage = artists[index].image;
				const save = (image: Artist['image']) => {
					artist.image = image;
					this.artistsCache ??= artists;
					const at = this.artistsCache.findIndex((entry) => entry.id === artist.id);
					if (at !== -1) this.artistsCache[at] = artist;
				};
				if (artist.image instanceof Blob) await this.withStoredImage(artist.image, save);
				else save(artist.image);
				await this.writeCache('/artists/artists.json', this.artistsCache);
				if (previousImage !== artist.image) {
					await this.removeUnusedImages([previousImage, `/images/${artist.id}.image`]);
				}
			}
		},

		delete: async (artist: Artist) => {
			if (!this.artistsCache) {
				this.artistsCache = await this.getCache('/artists/artists.json', this.artistsCache);
			}
			const index = this.artistsCache.findIndex((a) => a.id === artist.id);
			if (index !== -1) {
				this.artistsCache.splice(index, 1);
				await this.writeCache('/artists/artists.json', this.artistsCache);
				await this.removeUnusedImages([artist.image, `/images/${artist.id}.image`]);
			}
		},

		deleteWithTracks: async (artist: Artist) => {
			const current = (await this.get().artist(artist.id)) ?? artist;
			const allTracks: Song[] = await this.get().tracks();
			return this.deleteTracks([
				...(current.tracks ?? []),
				...allTracks.filter((t) => artistsOf(t).includes(current.name)).map((t) => t.id)
			]);
		}
	});

	public static playlist = () => ({
		edit: async (playlist: Playlist) => {
			if (!this.playlistsCache) {
				this.playlistsCache = await this.getCache('/playlists/playlists.json', this.playlistsCache);
			}
			const index = this.playlistsCache.findIndex((p) => p.id === playlist.id);
			if (index !== -1) {
				const now = Date.now();
				playlist.createdAt ??= now;
				playlist.modifiedAt = now;
				const playlists = this.playlistsCache;
				const previousImage = playlists[index].image;
				const save = (image: Playlist['image']) => {
					playlist.image = image;
					this.playlistsCache ??= playlists;
					const at = this.playlistsCache.findIndex((entry) => entry.id === playlist.id);
					if (at !== -1) this.playlistsCache[at] = playlist;
				};
				if (playlist.image instanceof Blob) await this.withStoredImage(playlist.image, save);
				else save(playlist.image);
				await this.writeCache('/playlists/playlists.json', this.playlistsCache);
				if (previousImage !== playlist.image) {
					await this.removeUnusedImages([previousImage, `/images/${playlist.id}.image`]);
				}
			}
		},

		delete: async (playlist: Playlist) => {
			if (!this.playlistsCache) {
				this.playlistsCache = await this.getCache('/playlists/playlists.json', this.playlistsCache);
			}
			const index = this.playlistsCache.findIndex((p) => p.id === playlist.id);
			if (index !== -1) {
				this.playlistsCache.splice(index, 1);
				await this.writeCache('/playlists/playlists.json', this.playlistsCache);
				await this.removeUnusedImages([playlist.image, `/images/${playlist.id}.image`]);
			}
		},

		remove: async (playlist: Playlist, trackIndex: number) => {
			if (!this.playlistsCache) {
				this.playlistsCache = await this.getCache('/playlists/playlists.json', this.playlistsCache);
			}
			const playlistIndex = this.playlistsCache.findIndex((p) => p.id === playlist.id);
			if (playlistIndex !== -1) {
				this.playlistsCache[playlistIndex].tracks?.splice(trackIndex, 1);
				const now = Date.now();
				this.playlistsCache[playlistIndex].createdAt ??= now;
				this.playlistsCache[playlistIndex].modifiedAt = now;
				await this.writeCache('/playlists/playlists.json', this.playlistsCache);
			}
		}
	});

	public static async setLyrics(id: string, lyrics: Song['lyrics'], onlyIfMissing = false) {
		const tracks = await this.get().tracks();
		const track = tracks.find((item) => item.id === id);
		if (!track) throw new Error('Track no longer exists');
		if (onlyIfMissing && track.lyrics !== undefined) return track;
		track.lyrics = lyrics ?? [];
		await this.writeTracksCache(tracks);
		return track;
	}

	public static async setDurationIfMissing(
		id: string,
		duration: number
	): Promise<number | undefined> {
		if (!Number.isFinite(duration) || duration <= 0) return;
		const tracks = await this.get().tracks();
		const track = tracks.find((item) => item.id === id);
		if (!track) return;
		if (Number.isFinite(track.duration) && track.duration > 0) return track.duration;
		const previous = track.duration;
		track.duration = duration;
		try {
			await this.writeTracksCache(tracks);
		} catch (error) {
			track.duration = previous;
			throw error;
		}
		return duration;
	}
	public static track = () => ({
		delete: async (track: Song) => {
			await this.removeTracks([track.id], false);
		},

		addToPlaylist: async (track: Song, playlist: Playlist) => {
			if (!this.playlistsCache) {
				this.playlistsCache = await this.getCache('/playlists/playlists.json', this.playlistsCache);
			}
			const playlistIndex = this.playlistsCache.findIndex((p) => p.id === playlist.id);

			if (playlistIndex !== -1) {
				if (this.playlistsCache[playlistIndex].tracks?.includes(track.id)) return;
				if (!this.playlistsCache[playlistIndex].tracks) {
					this.playlistsCache[playlistIndex].tracks = [];
				}
				this.playlistsCache[playlistIndex].tracks?.push(track.id);
				const now = Date.now();
				this.playlistsCache[playlistIndex].createdAt ??= now;
				this.playlistsCache[playlistIndex].modifiedAt = now;
				await this.writeCache('/playlists/playlists.json', this.playlistsCache);
			}
		}
	});
}
