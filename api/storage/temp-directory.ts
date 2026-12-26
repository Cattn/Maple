import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function isRunning(pid: number) {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return !(error instanceof Error && 'code' in error && error.code === 'ESRCH');
	}
}

function removeOwned(directory: string, prefix: string) {
	const stats = fs.lstatSync(directory, { throwIfNoEntry: false });
	if (!stats) return;
	const owned =
		stats.isDirectory() &&
		!stats.isSymbolicLink() &&
		path.basename(directory).startsWith(prefix) &&
		path.dirname(fs.realpathSync(directory)) === fs.realpathSync(os.tmpdir());
	if (!owned) throw new Error(`Refusing to remove unexpected path: ${directory}`);
	fs.rmSync(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
}

function removeAbandoned(prefix: string) {
	for (const name of fs.readdirSync(os.tmpdir())) {
		if (!name.startsWith(prefix)) continue;
		const pid = /^(\d+)-[A-Za-z0-9]{6}$/.exec(name.slice(prefix.length))?.[1];
		if (!pid || isRunning(Number(pid))) continue;
		try {
			removeOwned(path.join(os.tmpdir(), name), prefix);
		} catch (error) {
			console.warn(`Could not remove ${name}: ${String(error)}`);
		}
	}
}

export function createTempDirectory(prefix: string, release: () => void = () => {}) {
	removeAbandoned(prefix);
	const directory = fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}${process.pid}-`));
	const remove = () => {
		try {
			release();
		} finally {
			removeOwned(directory, prefix);
		}
		process.off('exit', remove);
	};
	process.on('exit', remove);
	return { directory, remove };
}
