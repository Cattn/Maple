import { parseArgs } from 'node:util';
import { loadEnv } from '../config.js';
import { databasePath } from '../storage/config.js';
import { openDatabase } from '../storage/sqlite.js';

const usage =
	'Usage: npm run apps -- list | verify <client ID> | unverify <client ID> | block <client ID> | unblock <client ID>';

const updates: Record<string, string> = {
	verify: `metadata = '{"verified":true}'`,
	unverify: 'metadata = NULL',
	block: 'disabled = 1',
	unblock: 'disabled = NULL'
};

loadEnv();
const { positionals } = parseArgs({ allowPositionals: true });
const [action = '', clientId] = positionals;
const update = updates[action];
if (action !== 'list' && (!update || !clientId)) {
	console.error(usage);
	process.exit(1);
}

const db = openDatabase(databasePath(process.env.SQLITE_PATH));
try {
	if (update && clientId) {
		const changed = db.transaction((transaction) => {
			if (action === 'block') {
				transaction.run('DELETE FROM auth_app_link WHERE "clientId" = ?', [clientId]);
			}
			return transaction.run(`UPDATE auth_oauth_client SET ${update} WHERE "clientId" = ?`, [
				clientId
			]);
		});
		if (!changed) throw new Error(`No app has the client ID ${clientId}.`);
		console.log(`Done: ${action} ${clientId}`);
	} else {
		console.table(
			db.all(
				'SELECT client."clientId", client.name, users.username AS owner, ' +
					'COUNT(DISTINCT link."userId") AS users, ' +
					"IIF(json_extract(client.metadata, '$.verified') = 1, 'yes', '') AS verified, " +
					"IIF(client.disabled = 1, 'yes', '') AS blocked FROM auth_oauth_client client " +
					'LEFT JOIN users ON users.id = client."userId" ' +
					'LEFT JOIN auth_app_link link ON link."clientId" = client."clientId" ' +
					'GROUP BY client.id ORDER BY client."createdAt"'
			)
		);
	}
} catch (error) {
	console.error(error instanceof Error ? error.message : error);
	process.exitCode = 1;
} finally {
	db.close();
}
