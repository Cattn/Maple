import { createHash } from 'node:crypto';

export function hashPicture(picture: unknown) {
	if (!(picture instanceof Uint8Array) || picture.byteLength === 0) return null;
	return createHash('sha256').update(picture).digest('hex').slice(0, 16);
}
