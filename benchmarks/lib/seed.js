async ({ tracks, playlist, playable, disposable, credentials, api }) => {
	const root = await navigator.storage.getDirectory();
	const folders = {};
	for (const name of ['tracks', 'albums', 'artists', 'playlists', 'config', 'images'])
		folders[name] = await root.getDirectoryHandle(name, { create: true });
	const write = async (folder, name, data) => {
		const file = await folders[folder].getFileHandle(name, { create: true });
		const writer = await file.createWritable();
		await writer.write(data);
		await writer.close();
	};
	const each = async (count, work) => {
		let next = 0;
		await Promise.all(
			Array.from({ length: 24 }, async () => {
				while (next < count) await work(next++);
			})
		);
	};
	let seed = 42;
	const random = () => {
		seed = (seed * 1664525 + 1013904223) >>> 0;
		return seed / 4294967296;
	};
	const canvas = new OffscreenCanvas(1000, 1000);
	const context = canvas.getContext('2d');
	const covers = [];
	for (let i = 0; i < 8; i++) {
		for (let j = 0; j < 2600; j++) {
			context.fillStyle = `hsl(${(i * 45 + random() * 90) | 0} ${(random() * 100) | 0}% ${(random() * 90) | 0}%)`;
			context.beginPath();
			context.arc(random() * 1000, random() * 1000, 4 + random() * 40, 0, 7);
			context.fill();
		}
		covers.push(await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.82 }));
	}
	const images = Math.min(tracks, 500);
	await each(images, (i) => write('images', `cover-${i}.image`, covers[i % covers.length]));

	const pad = (i) => String(i).padStart(5, '0');
	const cover = (i) => `/images/cover-${i % images}.image`;
	const songs = Array.from({ length: tracks }, (_, i) => ({
		id: crypto.randomUUID(),
		source: { kind: 'opfs' },
		title: `Song ${pad(i)}`,
		artist: `Artist ${pad(Math.floor(i / 20))}`,
		album: `Album ${pad(Math.floor(i / 10))}`,
		year: 1970 + (i % 55),
		genre: ['Rock', 'Pop', 'Jazz', 'Electronic'][i % 4],
		duration: 180,
		image: cover(i),
		trackNumber: (i % 10) + 1,
		disk: 1,
		ext: 'mp3',
		fileName: `${pad(i)}.mp3`,
		lyrics: []
	}));
	const frame = 417;
	const audio = new Uint8Array(frame * 6890);
	for (let i = 0; i < audio.length; i += frame) audio.set([0xff, 0xfb, 0x90, 0x00], i);
	await each(playable, (i) => write('tracks', `${songs[i].id}.mp3`, audio));
	await each(disposable * 10, (i) => write('tracks', `${songs[tracks - 1 - i].id}.mp3`, 'x'));

	const group = (size, make) =>
		Array.from({ length: Math.ceil(tracks / size) }, (_, i) =>
			make(songs.slice(i * size, (i + 1) * size), i)
		);
	const albums = group(10, (list, i) => ({
		id: crypto.randomUUID(),
		name: list[0].album,
		artist: list[0].artist,
		year: list[0].year,
		genre: list[0].genre,
		image: cover(i * 10),
		tracks: list.map(({ id }) => id)
	}));
	const artists = group(20, (list) => ({
		id: crypto.randomUUID(),
		name: list[0].artist,
		image: 'generated:' + list[0].artist,
		tracks: list.map(({ id }) => id),
		albums: list.map(({ album }) => album)
	}));
	const playlists = [
		{
			id: crypto.randomUUID(),
			name: 'Benchmark playlist',
			description: '',
			tracks: songs.slice(0, playlist).map(({ id }) => id),
			image: 'generated:Benchmark playlist',
			createdAt: 1,
			modifiedAt: 1
		}
	];
	const when = new Date(Date.now() - 864e5).toISOString();
	const counts = (names, value) => Object.fromEntries(names.map((name) => [name, value]));
	const songIds = songs.map(({ id }) => id);
	const artistNames = artists.map(({ name }) => name);
	const albumNames = albums.map(({ name }) => name);
	const stats = {
		playCount: tracks * 3,
		secondsListened: tracks * 540,
		uniqueSongsPlayed: tracks,
		librarySize: tracks,
		perSongPlayCount: counts(songIds, 3),
		perArtistPlayCount: counts(artistNames, 60),
		perAlbumPlayCount: counts(albumNames, 30),
		perSourcePlayCount: { tracks: tracks * 3 },
		perSongSeconds: counts(songIds, 540),
		perArtistSeconds: counts(artistNames, 10800),
		perAlbumSeconds: counts(albumNames, 5400),
		perSourceSeconds: { tracks: tracks * 540 },
		songFirstPlayedAt: counts(songIds, when),
		songLastPlayedAt: counts(songIds, when),
		dateAdded: counts(songIds, when),
		uniqueSongIds: songIds
	};
	await Promise.all([
		write('tracks', 'tracks.json', JSON.stringify(songs)),
		write('albums', 'albums.json', JSON.stringify(albums)),
		write('artists', 'artists.json', JSON.stringify(artists)),
		write('playlists', 'playlists.json', JSON.stringify(playlists)),
		write('config', 'stats.json', JSON.stringify(stats)),
		write('config', 'config.json', '{}')
	]);
	localStorage.setItem('hasOnboarded', 'true');
	localStorage.setItem('maple.libraryCount', String(tracks));
	const login = await fetch(api + '/api/auth/sign-in/username', {
		method: 'POST',
		credentials: 'include',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify(credentials)
	});
	if (!login.ok) throw Error('Guest sign in returned HTTP ' + login.status);
	const me = await (await fetch(api + '/get/me', { credentials: 'include' })).json();
	localStorage.setItem('passkeyPrompt.' + me.id, 'dismissed');
	const sample = new Uint8Array(await covers[0].arrayBuffer());
	let binary = '';
	for (const byte of sample) binary += String.fromCharCode(byte);
	return { cover: btoa(binary), coverKB: sample.length / 1024 };
};
