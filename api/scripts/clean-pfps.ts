import { parseArgs } from 'node:util';
import { loadEnv } from '../config.js';
import { databasePath } from '../storage/config.js';
import { openDatabase } from '../storage/sqlite.js';
import { imageFormat } from '../validation/image.js';

type Sharp = typeof import('sharp').default;

const size = 256;

const colorTableSize = (packed = 0) => (packed & 0x80 ? 3 << ((packed & 7) + 1) : 0);

function stripGif(bytes: Buffer) {
	const skipSubBlocks = (start: number) => {
		let i = start;
		while (i < bytes.length && bytes[i]) i += (bytes[i] ?? 0) + 1;
		return i + 1;
	};
	let i = 13 + colorTableSize(bytes[10]);
	const parts: Buffer[] = [bytes.subarray(0, i)];
	while (i < bytes.length) {
		const start = i;
		if (bytes[i] === 0x2c) {
			i = skipSubBlocks(i + 11 + colorTableSize(bytes[i + 9]));
			parts.push(bytes.subarray(start, i));
		} else if (bytes[i] === 0x21) {
			const label = bytes[i + 1];
			i = skipSubBlocks(i + 2);
			const app = label === 0xff ? bytes.toString('latin1', start + 3, start + 14) : '';
			if (label === 0xf9 || app === 'NETSCAPE2.0' || app === 'ANIMEXTS1.0') {
				parts.push(bytes.subarray(start, i));
			}
		} else break;
	}
	parts.push(Buffer.of(0x3b));
	return Buffer.concat(parts);
}

async function cleanPicture(sharp: Sharp, picture: Buffer) {
	const format = imageFormat(picture);
	if (!format) return;
	if (format.type === 'image/gif') {
		const stripped = stripGif(picture);
		return stripped.length < picture.length ? stripped : undefined;
	}
	const image = sharp(picture);
	const { width = 0, height = 0, exif, xmp, iptc, comments } = await image.metadata();
	const side = Math.min(width, height);
	if (width === height && side <= size && !exif && !xmp && !iptc && !comments?.length) return;
	const target = Math.min(size, side);
	const resized = image.rotate().resize(target, target, { fit: 'cover' });
	return format.type === 'image/jpeg'
		? resized.jpeg({ quality: 90 }).toBuffer()
		: resized.png().toBuffer();
}

async function main() {
	loadEnv();
	const { values } = parseArgs({ options: { 'dry-run': { type: 'boolean' } } });
	const sharp = await import('sharp').then(
		(module) => module.default,
		() => {
			throw new Error('sharp is not installed. Run `npm i sharp` in api/ first.');
		}
	);
	const db = openDatabase(databasePath(process.env.SQLITE_PATH));
	const counts = { cleaned: 0, unchanged: 0, failed: 0 };
	try {
		const ids = db.all('SELECT id FROM users WHERE pfp IS NOT NULL').map((row) => String(row.id));
		for (const id of ids) {
			const picture = db.all('SELECT pfp FROM users WHERE id = ?', [id])[0]?.pfp;
			if (!(picture instanceof Buffer)) continue;
			try {
				const cleaned = await cleanPicture(sharp, picture);
				if (!cleaned) {
					counts.unchanged++;
					continue;
				}
				if (!values['dry-run']) {
					db.run('UPDATE users SET pfp = ? WHERE id = ? AND pfp = ?', [cleaned, id, picture]);
				}
				counts.cleaned++;
			} catch (error) {
				counts.failed++;
				console.error(`Skipped ${id}: ${error instanceof Error ? error.message : String(error)}`);
			}
		}
	} finally {
		db.close();
	}
	console.log(JSON.stringify({ dryRun: Boolean(values['dry-run']), ...counts }, null, 2));
}

main().catch((error: unknown) => {
	console.error(`Cleanup failed: ${error instanceof Error ? error.message : String(error)}`);
	process.exitCode = 1;
});
