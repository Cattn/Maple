import type { Album, Artist, Playlist, Song } from '$lib/types';
import type { StatsSnapshot } from '$lib/stats';
import { SERVER } from '$lib/api/server';
import { dir, file, write } from 'opfs-tools';
import { toast } from '$lib/toast';

export const IMAGE_CHANGED_EVENT = 'maple:image-changed';
export const LIBRARY_CHANGED_EVENT = 'maple:library-changed';
export const TRACKS_CHANGED_EVENT = 'maple:tracks-changed';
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
			if (!content?.trim()) return [];
			const json = JSON.parse(content);
			return Array.isArray(json) ? json : [];
		} catch (error) {
			console.error(`OPFS: failed to read ${path}`, error);
			throw error;
		}
	}

	private static deferJsonWrites = false;
	private static pendingTrackRead: Promise<Song[]> | undefined;
	private static pendingTrackWrite = Promise.resolve();
	private static pendingImport: Promise<void> = Promise.resolve();

	private static async writeCache<T>(path: string, cache: T[]): Promise<void> {
		if (this.deferJsonWrites) return;
		await write(path, JSON.stringify(cache));
		if (typeof window !== 'undefined') {
			window.dispatchEvent(new CustomEvent(LIBRARY_CHANGED_EVENT, { detail: path }));
		}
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
		const pending = this.pendingTrackWrite.then(() =>
			write('/tracks/tracks.json', JSON.stringify(tracks))
		);
		this.pendingTrackWrite = pending.catch(() => {});
		await pending;
		if (typeof window !== 'undefined') window.dispatchEvent(new Event(TRACKS_CHANGED_EVENT));
	}

	public static async withImportLock<T>(importTracks: () => Promise<T>): Promise<T> {
		const run = async () => {
			await this.initializeLibrary();
			await this.pendingTrackRead;
			await this.pendingTrackWrite;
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
		if (this.tracksCache) await this.writeTracksCache(this.tracksCache, true);
		if (this.albumsCache) await write('/albums/albums.json', JSON.stringify(this.albumsCache));
		if (this.artistsCache) await write('/artists/artists.json', JSON.stringify(this.artistsCache));
	}

	public static async endImport(): Promise<void> {
		this.deferJsonWrites = false;
		await this.flushImport();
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
					const exists = await file(f.path).exists();
					if (exists) {
						const content = await file(f.path).text();
						if (content?.trim()) return;
					}
					await write(f.path, f.content);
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

		const existingAlbum = this.albumsCache.find(
			(entry) => entry.name === album.name && entry.artist === album.artist
		);
		if (existingAlbum) {
			if (!existingAlbum.tracks) {
				existingAlbum.tracks = [];
			}
			existingAlbum.tracks.push(id);
			await this.writeCache('/albums/albums.json', this.albumsCache);
			return;
		}

		if (album.image instanceof Blob) {
			const imageFileName = `${album.id}.image`;
			await write(`/images/${imageFileName}`, await album.image.arrayBuffer());
			album.image = `/images/${imageFileName}`;
		}

		if (!album.tracks) {
			album.tracks = [];
		}
		album.tracks.push(id);
		this.albumsCache.push(album);
		await this.writeCache('/albums/albums.json', this.albumsCache);
	}

	public static async addArtist(artist: Artist, id: string, album: string) {
		this.artistsCache = await this.getCache('/artists/artists.json', this.artistsCache);

		if (!artist.tracks) {
			artist.tracks = [];
		}
		artist.tracks.push(id);

		if (!artist.albums) {
			artist.albums = [];
		}
		artist.albums.push(album);

		if (!this.artistsCache.some((a) => a.name === artist.name)) {
			this.artistsCache.push(artist);
			await this.writeCache('/artists/artists.json', this.artistsCache);
		} else {
			const existingArtist = this.artistsCache.find((a) => a.name === artist.name);
			if (existingArtist) {
				if (!existingArtist.tracks) {
					existingArtist.tracks = [];
				}
				existingArtist.tracks.push(id);
				if (!existingArtist.albums) {
					existingArtist.albums = [];
				}
				existingArtist.albums.push(album);
				await this.writeCache('/artists/artists.json', this.artistsCache);
			}
		}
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

	private static hasManagedTrack(tracks: Song[], title: string, artist: string): boolean {
		return tracks.some(
			(t) => t.source?.kind !== 'linked-folder' && t.title === title && t.artist === artist
		);
	}

	public static async hasTrack(title: string, artist: string): Promise<boolean> {
		return this.hasManagedTrack(await this.readTracksCache(), title, artist);
	}

	public static async discardImportedTrack(track: Song): Promise<void> {
		const tracks = await this.readTracksCache();
		if (tracks.some((t) => t.id === track.id)) {
			await this.track().delete(track);
		} else {
			if (track.source?.kind !== 'linked-folder') {
				await file(`/tracks/${track.id}.${track.ext}`)
					.remove()
					.catch(() => {});
			}
			await file(`/images/${track.id}.image`)
				.remove()
				.catch(() => {});
			for (const album of await this.get().albums()) {
				const index = album.tracks?.indexOf(track.id) ?? -1;
				if (index === -1) continue;
				album.tracks?.splice(index, 1);
				await this.album().edit(album);
			}
			for (const artist of await this.get().artists()) {
				const index = artist.tracks?.indexOf(track.id) ?? -1;
				if (index === -1) continue;
				artist.tracks?.splice(index, 1);
				await this.artist().edit(artist);
			}
		}
		await this.pruneEmptyCollections();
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
			this.hasManagedTrack(tracks, track.title, track.artist)
		) {
			return false;
		}

		const trackWithImagePath = { ...track };
		if (track.image instanceof Blob) {
			const imageFileName = `${track.id}.image`;
			await write(`/images/${imageFileName}`, await track.image.arrayBuffer());
			trackWithImagePath.image = `/images/${imageFileName}`;
		}

		tracks.push(trackWithImagePath);
		await this.writeTracksCache(tracks);
		return true;
	}

	public static async replaceTrackInPlace(track: Song, old: Song): Promise<void> {
		if (track.id !== old.id) throw new Error('Only a track with the same ID can be replaced in place.');
		const tracks = await this.readTracksCache();
		const index = tracks.findIndex((t) => t.id === old.id);
		if (index === -1) throw new Error('The track to replace is no longer in the library.');

		const imagePath = `/images/${track.id}.image`;
		const imageArrayBuffer =
			track.image instanceof Blob
				? await track.image.arrayBuffer()
				: await new Response(track.image).arrayBuffer();
		await write(imagePath, imageArrayBuffer);
		this.forgetImage(imagePath);
		tracks[index] = { ...track, image: imagePath };
		await this.writeTracksCache(tracks);

		const overwritten = track.source?.kind !== 'linked-folder' && track.ext === old.ext;
		if (old.source?.kind !== 'linked-folder' && !overwritten) {
			await file(`/tracks/${old.id}.${old.ext}`)
				.remove()
				.catch(() => {});
		}

		for (const album of await this.get().albums()) {
			const at = album.tracks?.indexOf(track.id) ?? -1;
			if (at === -1) continue;
			album.tracks?.splice(at, 1);
			await this.album().edit(album);
		}
		for (const artist of await this.get().artists()) {
			const at = artist.tracks?.indexOf(track.id) ?? -1;
			if (at === -1) continue;
			artist.tracks?.splice(at, 1);
			await this.artist().edit(artist);
		}
	}

	public static async replaceTrack(old: Song, replacementId: string): Promise<void> {
		for (const playlist of await this.get().playlists()) {
			const index = playlist.tracks?.indexOf(old.id) ?? -1;
			if (index === -1 || !playlist.tracks) continue;
			if (playlist.tracks.includes(replacementId)) playlist.tracks.splice(index, 1);
			else playlist.tracks[index] = replacementId;
			await this.playlist().edit(playlist);
		}
		await this.track().delete(old);
		await this.pruneEmptyCollections();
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

		if (playlist.image instanceof Blob) {
			const imageFileName = `${playlist.id}.image`;
			await write(`/images/${imageFileName}`, await playlist.image.arrayBuffer());
			playlist.image = `/images/${imageFileName}`;
		}

		this.playlistsCache.push(playlist);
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
			return this.albumsCache.find((a) => a.id === id);
		},

		artists: async () => {
			this.artistsCache = await this.getCache('/artists/artists.json', this.artistsCache);
			return this.artistsCache;
		},

		artist: async (id: string) => {
			this.artistsCache = await this.getCache('/artists/artists.json', this.artistsCache);
			return this.artistsCache.find((a) => a.id === id);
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
				if (album.image instanceof Blob) {
					const imageFileName = `${album.id}.image`;
					const imageArrayBuffer = await new Response(album.image).arrayBuffer();
					await write(`/images/${imageFileName}`, imageArrayBuffer);
					album.image = `/images/${imageFileName}`;
					this.forgetImage(album.image);
				}
				this.albumsCache[index] = album;
				await this.writeCache('/albums/albums.json', this.albumsCache);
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
			}
		},

		deleteWithTracks: async (album: Album) => {
			const current = (await this.get().album(album.id)) ?? album;
			const deleted = await this.deleteTracksById((current.tracks ?? []) as string[]);
			await this.album().delete(current);
			await this.pruneEmptyCollections();
			return deleted;
		}
	});

	public static async removeFolderTracks(folderId: string) {
		const tracks = await this.get().tracks();
		const removed = new Set(
			tracks.filter(({ source }) => source?.kind === 'linked-folder' && source.folderId === folderId)
				.map(({ id }) => id)
		);
		if (!removed.size) return removed;
		const keep = (id: string) => !removed.has(id);
		const playlists = await this.get().playlists();
		for (const playlist of playlists) {
			if (!playlist.tracks?.some((id) => removed.has(id))) continue;
			playlist.tracks = playlist.tracks.filter(keep);
			playlist.modifiedAt = Date.now();
		}
		await this.writeCache('/playlists/playlists.json', playlists);
		for (const collection of [...(await this.get().albums()), ...(await this.get().artists())]) {
			if (collection.tracks) collection.tracks = collection.tracks.filter(keep);
		}
		this.tracksCache = tracks.filter(({ id }) => keep(id));
		await this.flushImport();
		await this.pruneEmptyCollections();
		for (const id of removed) await file(`/images/${id}.image`).remove().catch(() => {});
		return removed;
	}

	private static async deleteTracksById(ids: string[]) {
		const deleted: string[] = [];
		for (const id of new Set(ids)) {
			const track = await this.get().track(id);
			if (!track) continue;
			await this.track().delete(track);
			deleted.push(id);
		}
		return deleted;
	}

	public static async pruneEmptyCollections() {
		for (const album of [...(await this.get().albums())]) {
			if (!album.tracks?.length) await this.album().delete(album);
		}
		for (const artist of [...(await this.get().artists())]) {
			if (!artist.tracks?.length) await this.artist().delete(artist);
		}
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
				if (artist.image instanceof Blob) {
					const imageFileName = `${artist.id}.image`;
					const imageArrayBuffer = await new Response(artist.image).arrayBuffer();
					await write(`/images/${imageFileName}`, imageArrayBuffer);
					artist.image = `/images/${imageFileName}`;
					this.forgetImage(artist.image);
				}
				this.artistsCache[index] = artist;
				await this.writeCache('/artists/artists.json', this.artistsCache);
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
			}
		},

		deleteWithTracks: async (artist: Artist) => {
			const current = (await this.get().artist(artist.id)) ?? artist;
			const allTracks: Song[] = await this.get().tracks();
			const ids = [
				...((current.tracks ?? []) as string[]),
				...allTracks.filter((t) => t.artist === current.name).map((t) => t.id)
			];
			const deleted = await this.deleteTracksById(ids);
			await this.artist().delete(current);
			await this.pruneEmptyCollections();
			return deleted;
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
				if (playlist.image instanceof Blob) {
					const imageFileName = `${playlist.id}.image`;
					const imageArrayBuffer = await new Response(playlist.image).arrayBuffer();
					await write(`/images/${imageFileName}`, imageArrayBuffer);
					playlist.image = `/images/${imageFileName}`;
					this.forgetImage(playlist.image);
				}
				this.playlistsCache[index] = playlist;
				await this.writeCache('/playlists/playlists.json', this.playlistsCache);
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
			const tracks = this.tracksCache ?? (await this.readTracksCache());
			const index = tracks.findIndex((t) => t.id === track.id);
			if (index !== -1) {
				tracks.splice(index, 1);
				await this.writeTracksCache(tracks);
				if (track.source?.kind !== 'linked-folder') {
					await file(`/tracks/${track.id}.${track.ext}`).remove();
				}
				await file(`/images/${track.id}.image`)
					.remove()
					.catch(() => {});

				async function removeTrackFromCollections<T extends Album | Artist | Playlist>(
					trackId: string,
					collections: T[],
					editFn: (item: T) => Promise<void>
				) {
					for (const item of collections) {
						const index = item.tracks?.findIndex((t) => t === trackId);
						if (index !== undefined && index !== -1) {
							item.tracks?.splice(index, 1);
							await editFn(item);
						}
					}
				}

				const trackId = track.id;

				const albums: Album[] = await this.get().albums();
				await removeTrackFromCollections(trackId, albums, this.album().edit);

				const artists: Artist[] = await this.get().artists();
				await removeTrackFromCollections(trackId, artists, this.artist().edit);

				const playlists: Playlist[] = await this.get().playlists();
				await removeTrackFromCollections(trackId, playlists, this.playlist().edit);
			}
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
