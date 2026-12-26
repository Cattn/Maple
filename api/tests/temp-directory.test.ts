import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTempDirectory } from '../storage/temp-directory.js';

const api = fileURLToPath(new URL('..', import.meta.url));

async function run(prefix: string, ending: string) {
	const script = `
		import path from 'node:path';
		import { DatabaseSync } from 'node:sqlite';
		import { createTempDirectory } from './storage/temp-directory.ts';
		let db;
		const { directory } = createTempDirectory(${JSON.stringify(prefix)}, () => db?.close());
		db = new DatabaseSync(path.join(directory, 'test.sqlite'));
		db.exec('PRAGMA journal_mode = WAL; CREATE TABLE t (x); INSERT INTO t VALUES (1)');
		process.stdout.write(directory, () => { ${ending} });
	`;
	const child = spawn(
		process.execPath,
		['--import', 'tsx', '--input-type=module', '--eval', script],
		{ cwd: api, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }
	);
	let directory = '';
	child.stdout.on('data', (data) => (directory += String(data)));
	await once(child, 'close');
	assert.ok(path.basename(directory).startsWith(prefix));
	return directory;
}

test('temporary directories are removed when the process exits or crashes', async () => {
	const prefix = `maple-temp-test-${randomUUID()}-`;
	const endings = ['process.exit(0)', 'setImmediate(() => { throw new Error("crash") })'];
	const directories = await Promise.all(endings.map((ending) => run(prefix, ending)));
	for (const directory of directories) assert.equal(fs.existsSync(directory), false);
});

test('temporary directories of killed processes are removed on the next start', async () => {
	const prefix = `maple-temp-test-${randomUUID()}-`;
	const running = createTempDirectory(prefix);
	const unowned = fs.mkdtempSync(path.join(path.dirname(running.directory), prefix));
	try {
		const killed = await run(prefix, "process.kill(process.pid, 'SIGKILL')");
		assert.equal(fs.existsSync(killed), true);
		const next = createTempDirectory(prefix);
		assert.equal(fs.existsSync(killed), false);
		assert.equal(fs.existsSync(running.directory), true);
		assert.equal(fs.existsSync(unowned), true);
		next.remove();
		assert.equal(fs.existsSync(next.directory), false);
	} finally {
		running.remove();
		fs.rmdirSync(unowned);
	}
});
