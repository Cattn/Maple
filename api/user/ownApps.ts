import { createHash, randomBytes } from 'node:crypto';
import { clientColumns } from '../auth/clients.js';
import { createPersonalToken, removePersonalToken } from '../auth/links.js';
import { refreshScope, toScopes, type Scope } from '../auth/scopes.js';
import type { Database, Row, Statements } from '../storage/sqlite.js';
import type { OwnApp } from '../types/app.js';
import { MAX_APPS, type AppInput } from '../validation/app.js';

const listSql =
	'SELECT client."clientId", client.name, client.icon, client.uri, client.scopes, client.disabled, ' +
	'client."createdAt", COUNT(DISTINCT link."userId") AS users, ' +
	'personal."createdAt" AS "tokenCreatedAt", personal."lastUsedAt" AS "tokenUsedAt" ' +
	'FROM auth_oauth_client client ' +
	'LEFT JOIN auth_app_link link ON link."clientId" = client."clientId" AND link."tokenHash" IS NULL ' +
	'LEFT JOIN auth_app_link personal ON personal."clientId" = client."clientId" ' +
	'AND personal."tokenHash" IS NOT NULL WHERE client."userId" = ?';

function toOwnApp(row: Row): OwnApp {
	return {
		clientId: String(row.clientId),
		name: String(row.name),
		icon: typeof row.icon === 'string' ? row.icon : null,
		website: typeof row.uri === 'string' ? row.uri : null,
		scopes: [...toScopes(row.scopes)],
		users: Number(row.users),
		blocked: row.disabled === 1,
		createdAt: String(row.createdAt),
		token:
			typeof row.tokenCreatedAt === 'string'
				? {
						createdAt: row.tokenCreatedAt,
						lastUsedAt: typeof row.tokenUsedAt === 'string' ? row.tokenUsedAt : null
					}
				: null
	};
}

function narrowTokens(transaction: Statements, clientId: string, scopes: Scope[]) {
	const allowed: string[] = [refreshScope, ...scopes];
	for (const table of ['auth_oauth_access_token', 'auth_oauth_refresh_token']) {
		for (const row of transaction.all(`SELECT id, scopes FROM ${table} WHERE "clientId" = ?`, [
			clientId
		])) {
			const granted: unknown = JSON.parse(String(row.scopes));
			const kept = Array.isArray(granted) ? granted.filter((scope) => allowed.includes(scope)) : [];
			transaction.run(`UPDATE ${table} SET scopes = ? WHERE id = ?`, [
				JSON.stringify(kept),
				String(row.id)
			]);
		}
	}
}

export class OwnAppManager {
	constructor(private readonly db: Database) {}

	list(userId: string) {
		return this.db
			.all(`${listSql} GROUP BY client.id ORDER BY client."createdAt"`, [userId])
			.map(toOwnApp);
	}

	get(userId: string, clientId: string) {
		const row = this.db.all(`${listSql} AND client."clientId" = ? GROUP BY client.id`, [
			userId,
			clientId
		])[0];
		return row && toOwnApp(row);
	}

	create(userId: string, { name, website, scopes }: AppInput) {
		const clientId = randomBytes(16).toString('hex');
		const now = new Date().toISOString();
		const created = this.db.transaction((transaction) => {
			const owned = transaction.all('SELECT id FROM auth_oauth_client WHERE "userId" = ?', [
				userId
			]);
			if (owned.length >= MAX_APPS) return false;
			const columns = clientColumns({ clientId, name, scopes });
			transaction.run(
				'INSERT INTO auth_oauth_client (id, "clientId", name, scopes, "grantTypes", "redirectUris", ' +
					'"tokenEndpointAuthMethod", "applicationType", uri, "userId", "createdAt", "updatedAt") ' +
					'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
				[...columns, website, userId, now, now]
			);
			return true;
		});
		return created ? this.get(userId, clientId) : undefined;
	}

	update(userId: string, clientId: string, { name, website, scopes }: AppInput) {
		const previous = this.get(userId, clientId);
		if (!previous) return undefined;
		const narrowed = previous.scopes.some((scope) => !scopes.includes(scope));
		this.db.transaction((transaction) => {
			transaction.run(
				'UPDATE auth_oauth_client SET name = ?, uri = ?, scopes = ?, "updatedAt" = ? WHERE "clientId" = ?',
				[
					name,
					website,
					JSON.stringify([refreshScope, ...scopes]),
					new Date().toISOString(),
					clientId
				]
			);
			if (narrowed) narrowTokens(transaction, clientId, scopes);
		});
		return { app: this.get(userId, clientId), narrowed };
	}

	remove(userId: string, clientId: string) {
		return (
			this.db.run('DELETE FROM auth_oauth_client WHERE "clientId" = ? AND "userId" = ?', [
				clientId,
				userId
			]) > 0
		);
	}

	createToken(userId: string, clientId: string) {
		if (!this.get(userId, clientId)) return undefined;
		return this.db.transaction((transaction) => createPersonalToken(transaction, userId, clientId));
	}

	removeToken(userId: string, clientId: string) {
		return removePersonalToken(this.db, userId, clientId);
	}

	setIcon(userId: string, clientId: string, image: Buffer | null) {
		if (!this.get(userId, clientId)) return false;
		const version = image && createHash('sha256').update(image).digest('hex').slice(0, 16);
		this.db.transaction((transaction) => {
			if (image) {
				transaction.run(
					'INSERT INTO auth_app_icon ("clientId", image) VALUES (?, ?) ' +
						'ON CONFLICT ("clientId") DO UPDATE SET image = excluded.image',
					[clientId, image]
				);
			} else transaction.run('DELETE FROM auth_app_icon WHERE "clientId" = ?', [clientId]);
			transaction.run('UPDATE auth_oauth_client SET icon = ? WHERE "clientId" = ?', [
				version && `/public/get/app/${clientId}/icon/${version}`,
				clientId
			]);
		});
		return true;
	}

	icon(clientId: string) {
		const image = this.db.all('SELECT image FROM auth_app_icon WHERE "clientId" = ?', [clientId])[0]
			?.image;
		return image instanceof Buffer ? image : undefined;
	}
}
