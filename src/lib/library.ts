import { embeddedLyrics } from '#lib/lyrics.ts';
import type { IAudioMetadata } from 'music-metadata';
import { IFS, type LinkedFolder } from '#lib/ifs.ts';
import { OPFS } from '#lib/opfs.ts';
import { toast } from '#lib/toast.ts';
import { v4 as uuidv4, validate as isUuid } from 'uuid';
import { get, writable } from 'svelte/store';
import type {
	Song,
	Album,
	Artist,
	Playlist,
	SongSource,
	TransferredAlbumMetadata,
	TransferredPlaylistMetadata,
	TransferredTrackMetadata
} from '#lib/types/index.ts';
import UserSettings, { INTERNAL_LOCATION } from '#lib/preferences/usersettings.ts';
import { refreshLibrary } from '#lib/global.svelte.ts';
import { recentlyPlayedManager } from '#lib/store.ts';
import { statsManager } from '#lib/stats.ts';
import { generatedArtwork } from '#lib/artwork.ts';
import { albumArtistOf, artistsOf, artistText, readArtists } from '#lib/artists.ts';

declare global {
	//prob fixes annoying ts warnings
	interface Window {
		showDirectoryPicker: () => Promise<FileSystemDirectoryHandle>;
	}
}

const AUDIO_EXT = /\.(mp3|flac|m4a|aac|ogg|opus|wav|wma|aiff|alac|webm)$/i;

export const iosImportOpen = writable(false);

export type ImportedTrack = Pick<Song, 'id' | 'title' | 'artist' | 'album' | 'image'>;

export type ImportProgress = {
	running: boolean;
	processed: number;
	total?: number;
	added: number;
	fileName: string;
	recent: ImportedTrack[];
};

const RECENT_IMPORTS = 4;

export const importProgress = writable<ImportProgress | null>(null);
export const importNotices = writable(true);

function updateImport(change: Partial<ImportProgress>) {
	importProgress.update((current) => current && { ...current, ...change });
}

export const IOS_AUDIO_ACCEPT =
	'audio/mpeg,audio/mp3,audio/mp4,audio/x-m4a,audio/aac,audio/wav,audio/x-wav,audio/flac,audio/ogg,audio/opus,audio/webm,.mp3,.m4a,.aac,.wav,.flac,.ogg,.opus';

export function isIOS(): boolean {
	if (typeof window !== 'undefined' && (window as Window & { __mapleIOS?: boolean }).__mapleIOS)
		return true;
	if (typeof navigator === 'undefined') return false;
	if (/iPad|iPhone|iPod/.test(navigator.userAgent)) return true;
	return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
}

export function isDirectoryPickerSupported(): boolean {
	return typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';
}

export function isMobileImportPlatform(): boolean {
	return isIOS() || (typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent));
}

export function isWebkitDirectorySupported(): boolean {
	return typeof document !== 'undefined' && 'webkitdirectory' in document.createElement('input');
}

function isAudioFile(file: File): boolean {
	if (file.type.startsWith('audio/')) return true;
	return AUDIO_EXT.test(file.name);
}

function yieldToUI(): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, 0));
}

const PARSE_HEAD_BYTES = 2 * 1024 * 1024;
const IMPORT_FLUSH_EVERY = 20;
const SMALL_IMPORT_LIMIT = 20;
const IMPORT_TOAST_ID = 'library-import';

function needsOggDuration(file: File) {
	return (
		/\.(opus|ogg|oga)$/i.test(file.name) ||
		/^(?:audio\/(?:ogg|opus)|application\/ogg)(?:;|$)/i.test(file.type)
	);
}

async function parseMetadataWithTimeout(
	file: File,
	timeoutMs: number = 30000
): Promise<IAudioMetadata | null> {
	let timeout: ReturnType<typeof setTimeout> | undefined;
	try {
		const timeoutPromise = new Promise<null>((_, reject) => {
			timeout = setTimeout(() => reject(new Error('Metadata parsing timeout')), timeoutMs);
		});
		const parsePromise = (async () => {
			const ogg = needsOggDuration(file);
			if (ogg) {
				const { readOpusMetadata } = await import('#lib/opus.ts');
				const metadata = await readOpusMetadata(file);
				if (metadata) return metadata;
			}
			const { readBufferedMetadata } = await import('#lib/bufferedMetadata.ts');
			return readBufferedMetadata(file, ogg);
		})();
		return await Promise.race([parsePromise, timeoutPromise]);
	} catch {
		return null;
	} finally {
		clearTimeout(timeout);
	}
}

export async function parseMetadataFast(file: File) {
	const full = await parseMetadataWithTimeout(file);
	if (full) return full;
	try {
		const headBytes = Math.min(file.size, PARSE_HEAD_BYTES);
		const buf = new Uint8Array(await file.slice(0, headBytes).arrayBuffer());
		const { parseBuffer } = await import('music-metadata');
		const parsed = await parseBuffer(
			buf,
			{ mimeType: file.type || undefined, path: file.name, size: file.size },
			{ duration: false, skipPostHeaders: false }
		);
		if (parsed?.common?.title || parsed?.common?.artist) {
			// A partial Ogg stream can report the duration of just the pages we read.
			if (headBytes < file.size && needsOggDuration(file)) {
				return { ...parsed, format: { ...parsed.format, duration: undefined } };
			}
			return parsed;
		}
	} catch {
		return null;
	}
	return null;
}

/**
 * What to do with a transferred track the library already has. keep-both: add it alongside the
 * one already there. replace: add it, then delete the old one (it takes the old one's place in
 * playlists). Replacing a track from a linked folder also deletes its file from the folder. If
 * Maple may not write to that folder, the track is not replaced and nothing is added.
 */
export type DuplicateChoice = 'keep-both' | 'replace';

/**
 * The library track a transferred one would duplicate, wherever it lives (stored by Maple or in a
 * linked folder): one with the same ID, or else one with the same title and artist, preferring a
 * copy Maple stores itself.
 */
function findDuplicate(tracks: Song[], metadata: Pick<Song, 'title' | 'artist'> & { id?: string }) {
	const matches = tracks.filter((t) => t.title === metadata.title && t.artist === metadata.artist);
	return (
		tracks.find((t) => t.id === metadata.id) ??
		matches.find((t) => t.source?.kind !== 'linked-folder') ??
		matches[0]
	);
}

/** The track already in the library that `metadata` would duplicate, if any. */
export async function findDuplicateTrack(
	metadata: Pick<Song, 'id' | 'title' | 'artist'>
): Promise<Song | undefined> {
	return findDuplicate(await OPFS.get().tracks(), metadata);
}

/** The linked folders that hold the copies `tracks` would replace. */
export async function linkedFoldersToReplace(
	tracks: Pick<Song, 'title' | 'artist'>[]
): Promise<string[]> {
	const library = await OPFS.get().tracks();
	const folders = new Set<string>();
	for (const track of tracks) {
		const source = findDuplicate(library, track)?.source;
		if (source?.kind === 'linked-folder') folders.add(source.folderId);
	}
	return [...folders];
}

/**
 * Add a track another device sent. If the library already has it (see findDuplicateTrack),
 * `onDuplicate` says what to do; without it nothing is added and 'already-exists' is returned.
 * `location` is INTERNAL_LOCATION (Maple's own storage) or the ID of a linked folder to write
 * the file into. When the track was sent as part of an album, `album` is that album's metadata
 * and `artwork` its cover: the track is filed under it, and a new album gets that cover rather
 * than the one embedded in the file. Resolves with what happened and the ID the track has in
 * this library: the one it was added under, or for 'already-exists' and 'not-replaced' the copy
 * already there. `oldFileKept` is set when a replaced copy's file couldn't be deleted from its
 * linked folder.
 */
export interface TransferredTrackResult {
	result: 'imported' | 'kept-both' | 'replaced' | 'already-exists' | 'not-replaced';
	id: string;
	oldFileKept?: boolean;
}

export async function importTransferredTrack(
	audio: File,
	metadata: TransferredTrackMetadata,
	onDuplicate?: DuplicateChoice,
	location: string = INTERNAL_LOCATION,
	artwork?: Blob,
	album?: TransferredAlbumMetadata,
	adoptAlbum = false
): Promise<TransferredTrackResult> {
	if (!isUuid(metadata.id) || !/^[a-z0-9]{1,10}$/i.test(metadata.ext)) {
		throw new Error('Invalid track ID or file extension.');
	}

	return OPFS.withImportLock(() =>
		saveTransferredTrack(audio, metadata, onDuplicate, location, artwork, album, adoptAlbum)
	);
}

/**
 * A received album replaces the details of the album in this library with the same name and
 * artist: its ID, year, genre and (if it came with one) cover. The tracks already in that album
 * stay in it, so there's one album, as the sender has it. The ID is kept as it was if another
 * album here already has the sender's. Resolves with whether there was one to update. A failure
 * is only logged: the track itself was handled either way.
 */
async function adoptReceivedAlbum(
	album: TransferredAlbumMetadata,
	artwork: Blob | undefined
): Promise<boolean> {
	try {
		const albums = await OPFS.get().albums();
		const existing = albums.find(
			(entry) => entry.name === album.name && entry.artist === album.artist
		);
		if (!existing) return false;
		const id =
			album.id && !albums.some((entry) => entry.id === album.id && entry !== existing)
				? album.id
				: existing.id;
		await OPFS.album().edit(
			{
				...existing,
				id,
				year: album.year,
				genre: album.genre,
				...(artwork ? { image: artwork } : {})
			},
			existing.id
		);
		return true;
	} catch (error) {
		console.error("Couldn't update the album with the received details:", error);
		return false;
	}
}

async function saveTransferredTrack(
	audio: File,
	metadata: TransferredTrackMetadata,
	onDuplicate: DuplicateChoice | undefined,
	location: string,
	artwork?: Blob,
	album?: TransferredAlbumMetadata,
	adoptAlbum = false
): Promise<TransferredTrackResult> {
	const tracks = await OPFS.get().tracks();
	const duplicate = findDuplicate(tracks, metadata);

	if (duplicate && !onDuplicate) {
		// The track stays as it is, but the album still takes the sender's details.
		if (album && adoptAlbum && (await adoptReceivedAlbum(album, artwork))) await refreshLibrary();
		return { result: 'already-exists', id: duplicate.id };
	}
	const old = onDuplicate === 'replace' ? duplicate : undefined;
	if (old?.source?.kind === 'linked-folder' && !(await IFS.canWrite(old.source.folderId))) {
		return { result: 'not-replaced', id: old.id };
	}

	const tags =
		artwork && metadata.albumArtist !== undefined ? undefined : await parseMetadataFast(audio);
	const picture = artwork ? undefined : tags?.common.picture?.[0];
	const cover = artwork ?? (picture
		? new Blob([picture.data.slice()], { type: picture.format })
		: generatedArtwork(album?.name ?? metadata.album));

	// Replacing the very same track (same ID) swaps it in place, so it keeps its ID. Otherwise the
	// track keeps the sender's ID unless a track here already has it (e.g. keeping both copies).
	const inPlace = !!duplicate && onDuplicate === 'replace' && duplicate.id === metadata.id;
	const id = inPlace || !tracks.some((t) => t.id === metadata.id) ? metadata.id : uuidv4();
	// The old file goes first when the new one goes into the same folder, so the new one can take
	// its name instead of getting a numbered one.
	const setAside =
		old?.source?.kind === 'linked-folder' && old.source.folderId === location
			? await IFS.setAside(old.source)
			: undefined;
	const restoreOld = () =>
		setAside?.restore().catch((error) => console.error("Couldn't restore the old file:", error));
	// Written into the linked folder first, so the track can point at where it landed.
	let saved: Awaited<ReturnType<typeof IFS.saveFile>> | undefined;
	try {
		saved = location === INTERNAL_LOCATION ? undefined : await IFS.saveFile(location, audio);
	} catch (error) {
		await restoreOld();
		throw error;
	}
	const track: Song = {
		...metadata,
		...(tags && metadata.albumArtist === undefined ? readArtists(tags) : {}),
		...(album ? { album: album.name } : {}),
		id,
		image: cover,
		source: saved?.source ?? { kind: 'opfs' }
	};

	let swapped = false;
	try {
		if (!saved) {
			await OPFS.addFile(track.id, new File([audio], `track.${track.ext}`, { type: audio.type }));
		}

		if (inPlace) {
			await OPFS.replaceTrackInPlace(track, duplicate);
			swapped = true;
		} else if (!(await OPFS.addTrack(track, !!duplicate))) {
			throw new Error('A track with this title and artist already exists.');
		}

		// A new album takes the sender's ID, unless another album here already has it. (An album
		// already here with this name and artist is used instead; adoptReceivedAlbum gives it the ID.)
		const albumId =
			album?.id && !(await OPFS.get().album(album.id)) ? album.id : uuidv4();
		await OPFS.addAlbum({
			id: albumId,
			name: track.album,
			artist: album?.artist ?? albumArtistOf(track),
			year: album?.year ?? track.year,
			genre: album ? album.genre : track.genre,
			image: cover
		}, track.id);

		for (const name of artistsOf(track)) {
			await OPFS.addArtist({ id: uuidv4(), name }, track.id, track.album);
		}
		await OPFS.regroupLibrary();
		// Albums and artists the replaced copy was the last track of.
		if (inPlace) await OPFS.pruneEmptyCollections();
	} catch (error) {
		if (!inPlace) {
			await OPFS.discardImportedTrack(track).catch(() => {});
			await saved?.remove().catch(() => {});
			await restoreOld();
		} else if (!swapped) {
			// The old copy is still in place. Remove the new file, unless it was written over the
			// old one (same ID and file type in Maple's storage): that can't be undone.
			await saved?.remove().catch(() => {});
			if (!saved && track.ext !== duplicate.ext) await OPFS.removeFile(track.id, track.ext);
			await restoreOld();
			await refreshLibrary();
		} else {
			// The new copy is in place but may be missing from its album or artist.
			await refreshLibrary();
			const reason = error instanceof Error ? error.message : String(error);
			throw new Error(`It replaced the old copy, but couldn't be filed under its album (${reason}).`);
		}
		throw error;
	}
	if (album && adoptAlbum) await adoptReceivedAlbum(album, artwork);

	statsManager.recordLibraryAdd(track.id);
	if (duplicate && onDuplicate === 'replace' && !inPlace) {
		try {
			await OPFS.replaceTrack(duplicate, track.id);
			recentlyPlayedManager.remove(duplicate.id);
		} catch (error) {
			await refreshLibrary();
			const reason = error instanceof Error ? error.message : String(error);
			throw new Error(`It was added, but the old copy couldn't be removed (${reason}).`);
		}
	}
	await refreshLibrary();
	if (!duplicate) return { result: 'imported', id: track.id };
	if (onDuplicate !== 'replace') return { result: 'kept-both', id: track.id };
	// A set-aside file is already gone, and the new file may now have its path.
	const oldFileKept = !setAside && !(await removeReplacedFile(duplicate));
	return { result: 'replaced', id: track.id, oldFileKept };
}

async function removeReplacedFile(old: Song): Promise<boolean> {
	if (old.source?.kind !== 'linked-folder') return true;
	try {
		await IFS.removeFile(old.source);
		return true;
	} catch (error) {
		console.error("Couldn't delete the replaced track's file:", error);
		return false;
	}
}

/**
 * Add a playlist another device sent ("Send to Device" on a playlist), once its tracks are in
 * the library: `trackIds` are their IDs here, in the playlist's order. It keeps the sender's
 * name, description and dates (any date it lacks, or one in the future, is now). Without a
 * cover it gets the placeholder, as a new playlist does. Resolves with the new playlist's ID.
 */
export async function importTransferredPlaylist(
	metadata: TransferredPlaylistMetadata,
	trackIds: string[],
	artwork?: Blob
): Promise<string> {
	const id = uuidv4();
	await OPFS.withImportLock(async () => {
		// Only tracks still in the library: one could have been replaced or removed meanwhile.
		const present = new Set((await OPFS.get().tracks()).map((t) => t.id));
		const now = Date.now();
		const createdAt = Math.min(metadata.createdAt ?? now, now);
		const modifiedAt = Math.max(createdAt, Math.min(metadata.modifiedAt ?? createdAt, now));
		const name = metadata.name.trim() || 'Untitled playlist';
		const playlist: Playlist = {
			id,
			name,
			description: metadata.description,
			tracks: [...new Set(trackIds)].filter((t) => present.has(t)),
			image: artwork ?? generatedArtwork(name),
			createdAt,
			modifiedAt
		};
		await OPFS.addPlaylist(playlist);
	});
	await refreshLibrary();
	return id;
}

type LibraryFile =
	| { file: File; source: SongSource }
	| { handle: FileSystemFileHandle; source: SongSource };
type FolderAction = { kind: 'refresh' | 'relink'; id: string };

type ImportFile = {
	file: File;
	source: SongSource;
	metadata: ReturnType<typeof parseMetadataFast>;
};

async function* readAhead(
	files: LibraryFile[] | AsyncIterable<LibraryFile>,
	skip: (source: SongSource) => boolean
): AsyncGenerator<ImportFile> {
	let ahead: ImportFile | undefined;
	for await (const entry of files) {
		const { source } = entry;
		if (skip(source)) continue;
		let file: File;
		try {
			file = 'file' in entry ? entry.file : await entry.handle.getFile();
		} catch (error) {
			if (ahead) yield ahead;
			throw error;
		}
		if (!isAudioFile(file)) continue;
		const next = { file, source, metadata: parseMetadataFast(file) };
		if (ahead) yield ahead;
		ahead = next;
	}
	if (ahead) yield ahead;
}

export async function openTrackFile(song: Song): Promise<File | undefined> {
	if (song.source?.kind !== 'linked-folder') return OPFS.getSong(song);
	const file = await IFS.openFile(song.source);
	if (song.albumArtist === undefined) {
		void import('#lib/upgrade.ts').then(({ upgradeLibrary }) => upgradeLibrary());
	}
	return file;
}

export async function createLibrary(
	selection?: FileList | File[] | FileSystemDirectoryHandle
): Promise<void> {
	if (selection === undefined) {
		iosImportOpen.set(true);
		return;
	}
	return queueImport('kind' in selection ? selection : Array.from(selection));
}

export async function refreshLinkedFolder(folder: LinkedFolder): Promise<void> {
	await IFS.requestReadAccess([{ kind: 'linked-folder', folderId: folder.id, path: [] }]);
	return queueImport(folder.handle, { kind: 'refresh', id: folder.id });
}

export async function unlinkFolder(id: string) {
	await OPFS.withImportLock(async () => {
		const removed = await OPFS.removeFolderTracks(id);
		for (const trackId of removed) recentlyPlayedManager.remove(trackId);
		const count = (await OPFS.get().tracks()).length;
		OPFS.rememberLibrarySize(count);
		statsManager.setLibrarySize(count);
		await refreshLibrary();
		await IFS.unlinkFolder(id);
	});
}

export async function relinkFolder(id: string): Promise<void> {
	const handle = await pickLibraryFolder();
	if (handle) await queueImport(handle, { kind: 'relink', id });
}

function queueImport(selection: File[] | FileSystemDirectoryHandle, action?: FolderAction) {
	return OPFS.withImportLock(() => importSelection(selection, action)).catch(reportImportError);
}

function reportImportError(error: unknown) {
	console.error('Error in createLibrary:', error);
	if (error instanceof Error && error.name === 'AbortError') return;
	toast.error(
		error instanceof Error
			? `Could not finish adding music: ${error.message}`
			: 'Could not finish adding music.'
	);
}

async function importSelection(
	selection: File[] | FileSystemDirectoryHandle,
	action?: FolderAction
) {
	importProgress.set({
		running: true,
		processed: 0,
		added: 0,
		fileName: '',
		recent: []
	});
	try {
		let files: LibraryFile[] | AsyncIterable<LibraryFile>;
		let total: number | undefined;
		let linkedFolderId: string | undefined;
		const knownPaths = new Set<string>();
		if ('kind' in selection) {
			let folderId: string;
			if (action) {
				folderId = action.id;
				const paths: string[][] = [];
				for (const { source } of await OPFS.get().tracks()) {
					if (source?.kind === 'linked-folder' && source.folderId === folderId) {
						knownPaths.add(JSON.stringify(source.path));
						if (action.kind === 'relink') paths.push(source.path);
					}
				}
				if (action.kind === 'relink') {
					await IFS.linkFolder(selection, { id: folderId, paths });
				}
			} else {
				folderId = await IFS.linkFolder(selection);
			}
			linkedFolderId = folderId;
			files = IFS.scanFolder(folderId, selection);
		} else {
			files = selection.filter(isAudioFile).map((file) => ({
				file,
				source: { kind: 'opfs' }
			}));
			total = files.length;
			updateImport({ total });
		}

		let processedCount = 0;
		const mobile = isMobileImportPlatform();
		let successCount = 0;
		let skippedCount = 0;
		let replacedCount = 0;
		const linkedDuplicates = UserSettings.preferences.linkedFolderDuplicates;
		const addedIds: string[] = [];
		await OPFS.beginImport();
		try {
			const isKnown = (source: SongSource) => {
				const known =
					source.kind === 'linked-folder' && knownPaths.has(JSON.stringify(source.path));
				if (known) skippedCount++;
				return known;
			};
			for await (const { file, source, metadata: parsing } of readAhead(files, isKnown)) {
				processedCount++;
				updateImport({ processed: processedCount, fileName: file.name });
				const perSong = mobile || (total ?? processedCount) <= SMALL_IMPORT_LIMIT;
				if (
					perSong ||
					processedCount === 1 ||
					processedCount === total ||
					processedCount % 8 === 0
				) {
					const progress = total ? `${processedCount} of ${total}` : processedCount;
					if (get(importNotices)) {
						toast(`${progress} | Processing ${file.name}`, {
							id: IMPORT_TOAST_ID
						});
					}
					await yieldToUI();
				}

				try {
					const metadata = await parsing;
					const duration = metadata?.format.duration ?? 0;
					const picture = metadata?.common.picture?.[0];
					const albumName = metadata?.common.album || 'Unknown Album';
					const cover = picture
						? new Blob([picture.data.slice()], { type: picture.format })
						: generatedArtwork(albumName);
					const track: Song = {
						id: uuidv4(),
						source,
						title: metadata?.common.title || file.name.split('.').slice(0, -1).join('.'),
						artist: metadata?.common.artist || 'Unknown Artist',
						...(metadata ? readArtists(metadata) : { albumArtist: '' }),
						album: metadata?.common.album || 'Unknown Album',
						year: metadata?.common.year || 0,
						genre: metadata?.common.genre
							? Array.isArray(metadata.common.genre)
								? metadata.common.genre[0]
								: metadata.common.genre
							: 'Unknown Genre',
						duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
						image: cover,
						trackNumber: metadata?.common.track?.no ?? 0,
						disk: metadata?.common.disk?.no ?? 0,
						ext: file.name.split('.').pop() || 'mp3',
						fileName: file.name,
						lyrics: metadata ? (embeddedLyrics(metadata.common.lyrics) ?? []) : undefined
					};

					const album: Album = {
						id: uuidv4(),
						name: metadata?.common.album || 'Unknown Album',
						artist: albumArtistOf(track),
						year: metadata?.common.year || 0,
						genre: metadata?.common.genre
							? Array.isArray(metadata.common.genre)
								? metadata.common.genre[0]
								: metadata.common.genre
							: 'Unknown Genre',
						image: cover
					};

					if (source.kind === 'opfs' && (await OPFS.hasTrack(track.title, track.artist))) {
						skippedCount++;
						continue;
					}
					if (
						source.kind === 'linked-folder' &&
						linkedDuplicates === 'skip' &&
						(await OPFS.hasTrack(track.title, track.artist))
					) {
						skippedCount++;
						continue;
					}

					try {
						if (source.kind === 'opfs') await OPFS.addFile(track.id, file);
						if (!(await OPFS.addTrack(track))) {
							await OPFS.discardImportedTrack(track);
							skippedCount++;
							continue;
						}
						await OPFS.addAlbum(album, track.id);
						for (const name of artistsOf(track)) {
							const artist: Artist = { id: uuidv4(), name, image: generatedArtwork(name) };
							await OPFS.addArtist(artist, track.id, track.album);
						}
					} catch (error) {
						await OPFS.discardImportedTrack(track).catch(() => {});
						throw error;
					}
					if (source.kind === 'linked-folder' && linkedDuplicates === 'replace') {
						for (const duplicate of await OPFS.findManagedTracks(track.title, track.artist)) {
							await OPFS.replaceTrack(duplicate, track.id);
							recentlyPlayedManager.remove(duplicate.id);
							replacedCount++;
						}
					}
					if (source.kind === 'linked-folder') knownPaths.add(JSON.stringify(source.path));
					addedIds.push(track.id);
					successCount++;
					const { id, title, album: on } = track;
					importProgress.update(
						(current) =>
							current && {
								...current,
								added: successCount,
								recent: [
									{ id, title, artist: artistText(track), album: on, image: cover },
									...current.recent
								].slice(0, RECENT_IMPORTS)
							}
					);
					if (successCount % IMPORT_FLUSH_EVERY === 0) {
						await OPFS.flushImport();
					}
				} catch (error) {
					console.error(`Error processing file ${file.name}:`, error);
					if (error instanceof DOMException && error.name === 'QuotaExceededError') {
						toast.error('Storage is full. Free space on this device and try again.');
						break;
					}
				}
			}
			if (action && linkedFolderId && linkedDuplicates === 'replace') {
				const existingLinked = (await OPFS.get().tracks()).filter(
					(t) => t.source?.kind === 'linked-folder' && t.source.folderId === linkedFolderId
				);
				for (const linkedTrack of existingLinked) {
					for (const duplicate of await OPFS.findManagedTracks(
						linkedTrack.title,
						linkedTrack.artist
					)) {
						await OPFS.replaceTrack(duplicate, linkedTrack.id);
						recentlyPlayedManager.remove(duplicate.id);
						replacedCount++;
					}
				}
			}
		} finally {
			if (processedCount > 0) toast.dismiss(IMPORT_TOAST_ID);
			await OPFS.endImport();
			statsManager.recordLibraryAddMany(addedIds);
			await refreshLibrary();
			const tracks = await OPFS.get().tracks();
			statsManager.setLibrarySize(tracks.length);
			OPFS.rememberLibrarySize(tracks.length);
		}
		const skippedNote =
			skippedCount > 0 ? `, ${skippedCount} duplicate${skippedCount === 1 ? '' : 's'} skipped` : '';
		const replacedNote =
			replacedCount > 0
				? `, ${replacedCount} internal ${replacedCount === 1 ? 'copy' : 'copies'} replaced`
				: '';
		if (successCount > 0) {
			if (action?.kind === 'relink') {
				toast.success(
					`Folder relinked. Added ${successCount} new ${successCount === 1 ? 'track' : 'tracks'}${replacedNote}.`
				);
			} else if (get(importNotices)) {
				toast.success(
					`Library added successfully! (${successCount} tracks${skippedNote}${replacedNote})`
				);
			}
			await OPFS.requestPersistentStorage();
		} else if (replacedCount > 0) {
			toast.success(
				`Removed ${replacedCount} duplicate ${replacedCount === 1 ? 'track' : 'tracks'} from internal storage.`
			);
		} else if (action?.kind === 'relink' && processedCount === 0) {
			toast.success('Folder relinked.');
		} else if (action && processedCount === 0) {
			toast.info('No new tracks found in this folder.');
		} else if (skippedCount > 0) {
			toast.info(
				`All ${skippedCount} track${skippedCount === 1 ? ' is' : 's are'} already in your library.`
			);
		} else if (processedCount === 0) {
			toast.error('No audio files found.');
		} else {
			toast.error('No tracks could be processed. Please try again.');
		}
	} catch (error) {
		reportImportError(error);
	} finally {
		updateImport({ running: false });
	}
}

async function collectFilesFromDirectoryHandle(
	dirHandle: FileSystemDirectoryHandle
): Promise<File[]> {
	const files: File[] = [];

	if (UserSettings.preferences.jellyfinMode) {
		for await (const entry of dirHandle.values()) {
			if (entry.kind === 'directory') {
				const dir = await dirHandle.getDirectoryHandle(entry.name);

				let isArtistDir = false;
				for await (const subEntry of dir.values()) {
					if (subEntry.kind === 'directory') {
						isArtistDir = true;
						break;
					}
				}

				if (isArtistDir) {
					for await (const albumEntry of dir.values()) {
						if (albumEntry.kind === 'directory') {
							await processAlbumDirectory(dir, albumEntry, files);
						}
					}
				} else {
					await processAlbumDirectory(dirHandle, entry, files);
				}
			}
		}
	} else {
		for await (const entry of dirHandle.values()) {
			if (entry.kind === 'file') {
				const file = await entry.getFile();
				files.push(file);
			}
		}
	}

	return files;
}

export async function pickLibraryFolder(): Promise<FileSystemDirectoryHandle | null> {
	if (!isDirectoryPickerSupported()) return null;
	try {
		return await window.showDirectoryPicker();
	} catch (error) {
		if (error instanceof Error && error.name === 'AbortError') {
			return null;
		}
		console.error('Directory picker failed:', error);
		toast.error('Could not open the folder picker. Try selecting files instead.');
		return null;
	}
}

export async function pickLibraryDirectory(): Promise<File[] | null> {
	const handle = await pickLibraryFolder();
	if (!handle) return null;
	try {
		return await collectFilesFromDirectoryHandle(handle);
	} catch (error) {
		console.error('Could not read music folder:', error);
		toast.error('Could not read the folder. Try selecting files instead.');
		return null;
	}
}

async function processAlbumDirectory(
	parentDir: FileSystemDirectoryHandle,
	albumEntry: FileSystemDirectoryHandle,
	files: File[]
) {
	const albumDir = await parentDir.getDirectoryHandle(albumEntry.name);

	let isMultiDisc = false;
	for await (const subEntry of albumDir.values()) {
		if (subEntry.kind === 'directory' && subEntry.name.toLowerCase().includes('disc')) {
			isMultiDisc = true;
			break;
		}
	}
	if (isMultiDisc) {
		for await (const discEntry of albumDir.values()) {
			if (discEntry.kind === 'directory' && discEntry.name.toLowerCase().includes('disc')) {
				const discDir = await albumDir.getDirectoryHandle(discEntry.name);
				for await (const songEntry of discDir.values()) {
					if (songEntry.kind === 'file') {
						const file = await discDir.getFileHandle(songEntry.name);
						files.push(await file.getFile());
					}
				}
			}
		}
	} else {
		for await (const songEntry of albumDir.values()) {
			if (songEntry.kind === 'file') {
				const file = await albumDir.getFileHandle(songEntry.name);
				files.push(await file.getFile());
			}
		}
	}
}
