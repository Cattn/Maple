import { randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const { directory, port, host, origin, friends, others, photoKB } = JSON.parse(process.argv[2]);
process.on('disconnect', () => process.exit());

const requireAPI = createRequire(new URL('../../api/package.json', import.meta.url));
requireAPI('tsx/cjs');
const { createMaple } = requireAPI('./app.ts');
const { loadConfig } = requireAPI('./config.ts');
const { password } = requireAPI('./auth/password.ts');
const { createFile } = requireAPI('./storage/create-file.ts');
const { openDatabase } = requireAPI('./storage/sqlite.ts');

const file = join(directory, 'guest.sqlite');
await createFile(file, () => {});
let db = openDatabase(file);
const config = loadConfig(
	{
		PORT: String(port),
		API_URL: `http://${host}:${port}`,
		FRONTEND_URL: origin,
		SQLITE_PATH: file,
		BETTER_AUTH_SECRET: randomBytes(32).toString('hex')
	},
	true
);
const icon = readFileSync(new URL('../../static/web-app-manifest-512x512.png', import.meta.url));
const image = (kilobytes) =>
	Buffer.concat([icon, randomBytes(Math.max(0, kilobytes * 1024 - icon.length))]);
const now = new Date().toISOString();
const hash = await password.hash('guest');
const names = [
	'guest',
	...Array.from({ length: others }, (_, i) => 'other' + i),
	...Array.from({ length: friends }, (_, i) => 'friend' + i)
];
const ids = names.map(() => randomUUID());
db.transaction((tx) => {
	names.forEach((name, i) => {
		tx.run(
			'INSERT INTO auth_user (id,name,email,emailVerified,createdAt,updatedAt,username,displayUsername) VALUES (?,?,?,1,?,?,?,?)',
			[ids[i], name, name + '@example.test', now, now, name, name]
		);
		tx.run(
			"INSERT INTO auth_account (id,accountId,providerId,userId,password,createdAt,updatedAt) VALUES (?,?,'credential',?,?,?,?)",
			[randomUUID(), ids[i], ids[i], hash, now, now]
		);
		tx.run('UPDATE users SET name = ?, pfp = ? WHERE id = ?', [
			name,
			image(i ? 60 : photoKB),
			ids[i]
		]);
		tx.run('INSERT INTO live_status (user_id, playing, albumArt, artwork_id) VALUES (?, ?, ?, ?)', [
			ids[i],
			JSON.stringify({
				title: 'Track ' + i,
				artist: 'Artist',
				album: 'Album',
				duration: 180,
				playedAt: now
			}),
			image(200),
			randomUUID()
		]);
		if (name.startsWith('friend'))
			tx.run('INSERT INTO friends_db (user_id, friend_id) VALUES (?, ?)', [ids[0], ids[i]]);
	});
});
db.close();
db = openDatabase(file);
const maple = createMaple(config, db, async () => {});
maple.server.listen(port, host);
await once(maple.server, 'listening');
process.send({ ids });
