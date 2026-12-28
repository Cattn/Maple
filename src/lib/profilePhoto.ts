const colorTableSize = (packed: number) => (packed & 0x80 ? 3 << ((packed & 7) + 1) : 0);

function stripGif(bytes: Uint8Array<ArrayBuffer>) {
	if (String.fromCharCode(...bytes.subarray(0, 4)) !== 'GIF8') throw new Error('Invalid GIF');
	const skipSubBlocks = (start: number) => {
		let i = start;
		while (i < bytes.length && bytes[i]) i += bytes[i] + 1;
		return i + 1;
	};
	let i = 13 + colorTableSize(bytes[10]);
	const parts: Uint8Array<ArrayBuffer>[] = [bytes.subarray(0, i)];
	while (i < bytes.length) {
		const start = i;
		if (bytes[i] === 0x2c) {
			i = skipSubBlocks(i + 11 + colorTableSize(bytes[i + 9]));
			parts.push(bytes.subarray(start, i));
		} else if (bytes[i] === 0x21) {
			const label = bytes[i + 1];
			i = skipSubBlocks(i + 2);
			const app = label === 0xff ? String.fromCharCode(...bytes.subarray(start + 3, start + 14)) : '';
			if (label === 0xf9 || app === 'NETSCAPE2.0' || app === 'ANIMEXTS1.0') {
				parts.push(bytes.subarray(start, i));
			}
		} else break;
	}
	parts.push(Uint8Array.of(0x3b));
	return new File(parts, 'pfp.gif', { type: 'image/gif' });
}

async function cropToSquare(file: File, size: number) {
	const bitmap = await createImageBitmap(file);
	const side = Math.min(bitmap.width, bitmap.height);
	const canvas = document.createElement('canvas');
	canvas.width = canvas.height = Math.min(size, side);
	canvas
		.getContext('2d')!
		.drawImage(
			bitmap,
			(bitmap.width - side) / 2,
			(bitmap.height - side) / 2,
			side,
			side,
			0,
			0,
			canvas.width,
			canvas.height
		);
	bitmap.close();
	const type = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
	const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.9));
	if (!blob) throw new Error('Could not process image');
	return new File([blob], type === 'image/jpeg' ? 'pfp.jpg' : 'pfp.png', { type });
}

export async function prepareProfilePhoto(file: File, size = 256) {
	if (file.type === 'image/gif') return stripGif(new Uint8Array(await file.arrayBuffer()));
	return cropToSquare(file, size);
}
