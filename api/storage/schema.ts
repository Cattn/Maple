import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { hashPicture } from './pictures.js';

export const schema = readFileSync(new URL('schema.sql', import.meta.url), 'utf8');
export const tables = {
	friends_db: ['user_id', 'friend_id'],
	live_status: ['user_id', 'playing', 'albumArt'],
	pending_requests: ['user_id', 'friend_id'],
	users: ['id', 'username', 'password', 'pfp', 'name', 'creation_date', 'last_login']
};

const upgrades = [
	`DROP INDEX users_id;
	DROP INDEX users_username;
	CREATE UNIQUE INDEX users_id ON users(id COLLATE NOCASE);
	CREATE UNIQUE INDEX users_username ON users(username COLLATE NOCASE);`,
	`CREATE TABLE users_v3 (
		id TEXT COLLATE NOCASE NOT NULL,
		username TEXT COLLATE NOCASE NOT NULL,
		password TEXT,
		pfp BLOB,
		name TEXT,
		creation_date TEXT,
		last_login TEXT
	);
	INSERT INTO users_v3 (rowid, id, username, password, pfp, name, creation_date, last_login)
		SELECT rowid, id, username, password, pfp, name, creation_date, last_login FROM users;
	DROP TABLE users;
	ALTER TABLE users_v3 RENAME TO users;
	CREATE UNIQUE INDEX users_id ON users(id COLLATE NOCASE);
	CREATE UNIQUE INDEX users_username ON users(username COLLATE NOCASE);
	CREATE TABLE auth_user (
		"id" text not null primary key references users ("id") on delete cascade deferrable initially deferred,
		"name" text not null,
		"email" text not null unique,
		"emailVerified" integer not null,
		"image" text,
		"createdAt" date not null,
		"updatedAt" date not null,
		"username" text unique,
		"displayUsername" text
	);
	CREATE TABLE auth_session (
		"id" text not null primary key,
		"expiresAt" date not null,
		"token" text not null unique,
		"createdAt" date not null,
		"updatedAt" date not null,
		"ipAddress" text,
		"userAgent" text,
		"userId" text not null references auth_user ("id") on delete cascade
	);
	CREATE TABLE auth_account (
		"id" text not null primary key,
		"accountId" text not null,
		"providerId" text not null,
		"userId" text not null references auth_user ("id") on delete cascade,
		"accessToken" text,
		"refreshToken" text,
		"idToken" text,
		"accessTokenExpiresAt" date,
		"refreshTokenExpiresAt" date,
		"scope" text,
		"password" text,
		"createdAt" date not null,
		"updatedAt" date not null
	);
	CREATE TABLE auth_verification (
		"id" text not null primary key,
		"identifier" text not null,
		"value" text not null,
		"expiresAt" date not null,
		"createdAt" date not null,
		"updatedAt" date not null
	);
	CREATE TABLE auth_passkey (
		"id" text not null primary key,
		"name" text,
		"publicKey" text not null,
		"userId" text not null references auth_user ("id") on delete cascade,
		"credentialID" text not null,
		"counter" integer not null,
		"deviceType" text not null,
		"backedUp" integer not null,
		"transports" text,
		"createdAt" date,
		"aaguid" text
	);
	CREATE INDEX auth_session_userId_idx ON auth_session ("userId");
	CREATE INDEX auth_account_userId_idx ON auth_account ("userId");
	CREATE UNIQUE INDEX auth_account_credential ON auth_account ("userId") WHERE "providerId" = 'credential';
	CREATE INDEX auth_verification_identifier_idx ON auth_verification ("identifier");
	CREATE INDEX auth_passkey_userId_idx ON auth_passkey ("userId");
	CREATE INDEX auth_passkey_credentialID_idx ON auth_passkey ("credentialID");
	CREATE TRIGGER auth_user_profile AFTER INSERT ON auth_user
	BEGIN
		UPDATE users SET username = NEW."displayUsername" WHERE id = NEW."id";
		INSERT INTO users (id, username, creation_date)
			SELECT NEW."id", NEW."displayUsername", strftime('%Y-%m-%d %H:%M:%S', 'now')
			WHERE NOT EXISTS (SELECT 1 FROM users WHERE id = NEW."id");
	END;
	CREATE TRIGGER auth_account_credential AFTER INSERT ON auth_account
	WHEN NEW."providerId" = 'credential'
	BEGIN
		UPDATE users SET password = NULL WHERE id = NEW."userId";
	END;`,
	`ALTER TABLE users ADD COLUMN listening_visibility TEXT NOT NULL DEFAULT 'public'
		CHECK (listening_visibility IN ('public', 'private'));
	ALTER TABLE live_status ADD COLUMN artwork_id TEXT;`,
	`CREATE TABLE auth_oauth_client (
		"id" text not null primary key,
		"clientId" text not null unique,
		"clientSecret" text,
		"clientDiscoveryId" text,
		"disabled" integer,
		"skipConsent" integer,
		"enableEndSession" integer,
		"subjectType" text,
		"scopes" text,
		"clientCredentialsScopes" text,
		"userId" text references auth_user ("id") on delete cascade,
		"createdAt" date,
		"updatedAt" date,
		"name" text,
		"uri" text,
		"icon" text,
		"contacts" text,
		"tos" text,
		"policy" text,
		"softwareId" text,
		"softwareVersion" text,
		"softwareStatement" text,
		"redirectUris" text not null,
		"postLogoutRedirectUris" text,
		"backchannelLogoutUri" text,
		"backchannelLogoutSessionRequired" integer,
		"tokenEndpointAuthMethod" text,
		"applicationType" text,
		"jwks" text,
		"jwksUri" text,
		"grantTypes" text,
		"responseTypes" text,
		"requirePKCE" integer,
		"dpopBoundAccessTokens" integer,
		"referenceId" text,
		"metadata" text
	);
	CREATE TABLE auth_app_icon (
		"clientId" text not null primary key references auth_oauth_client ("clientId") on delete cascade,
		"image" blob not null
	);
	CREATE TABLE auth_app_link (
		"id" text not null primary key,
		"clientId" text not null references auth_oauth_client ("clientId") on delete cascade,
		"userId" text not null references auth_user ("id") on delete cascade,
		"createdAt" date not null,
		"lastUsedAt" date,
		"tokenHash" text
	);
	CREATE TABLE auth_oauth_resource (
		"id" text not null primary key,
		"identifier" text not null unique,
		"name" text not null,
		"accessTokenTtl" integer,
		"refreshTokenTtl" integer,
		"signingAlgorithm" text,
		"signingKeyId" text,
		"allowedScopes" text,
		"customClaims" text,
		"dpopBoundAccessTokensRequired" integer,
		"disabled" integer,
		"createdAt" date,
		"updatedAt" date,
		"policyVersion" integer,
		"metadata" text
	);
	CREATE TABLE auth_oauth_client_resource (
		"id" text not null primary key,
		"clientId" text not null references auth_oauth_client ("clientId") on delete cascade,
		"resourceId" text not null references auth_oauth_resource ("identifier") on delete cascade,
		"metadata" text,
		"createdAt" date
	);
	CREATE TABLE auth_oauth_refresh_token (
		"id" text not null primary key,
		"token" text not null unique,
		"clientId" text not null references auth_oauth_client ("clientId") on delete cascade,
		"sessionId" text references auth_session ("id") on delete set null,
		"userId" text not null references auth_user ("id") on delete cascade,
		"referenceId" text references auth_app_link ("id") on delete cascade,
		"authorizationCodeId" text,
		"resources" text,
		"requestedUserInfoClaims" text,
		"expiresAt" date not null,
		"createdAt" date not null,
		"revoked" date,
		"rotatedAt" date,
		"rotationReplayResponse" text,
		"rotationReplayExpiresAt" date,
		"authTime" date,
		"confirmation" text,
		"scopes" text not null
	);
	CREATE TABLE auth_oauth_access_token (
		"id" text not null primary key,
		"token" text not null unique,
		"clientId" text not null references auth_oauth_client ("clientId") on delete cascade,
		"sessionId" text references auth_session ("id") on delete set null,
		"userId" text references auth_user ("id") on delete cascade,
		"referenceId" text,
		"authorizationCodeId" text,
		"resources" text,
		"requestedUserInfoClaims" text,
		"refreshId" text references auth_oauth_refresh_token ("id") on delete cascade,
		"expiresAt" date not null,
		"createdAt" date not null,
		"revoked" date,
		"confirmation" text,
		"scopes" text not null
	);
	CREATE TABLE auth_oauth_consent (
		"id" text not null primary key,
		"clientId" text not null references auth_oauth_client ("clientId") on delete cascade,
		"userId" text references auth_user ("id") on delete cascade,
		"referenceId" text,
		"resources" text,
		"requestedUserInfoClaims" text,
		"scopes" text not null,
		"createdAt" date not null,
		"updatedAt" date not null
	);
	CREATE TABLE auth_oauth_client_assertion (
		"id" text not null primary key,
		"expiresAt" date not null
	);
	CREATE TABLE auth_device_code (
		"id" text not null primary key,
		"deviceCode" text not null,
		"userCode" text not null,
		"userId" text references auth_user ("id") on delete cascade,
		"expiresAt" date not null,
		"status" text not null,
		"lastPolledAt" date,
		"pollingInterval" integer,
		"clientId" text,
		"scope" text,
		"resources" text,
		"oauthClientId" text
	);
	CREATE INDEX auth_oauth_client_userId_idx ON auth_oauth_client ("userId");
	CREATE INDEX auth_oauth_client_resource_clientId_idx ON auth_oauth_client_resource ("clientId");
	CREATE INDEX auth_oauth_client_resource_resourceId_idx ON auth_oauth_client_resource ("resourceId");
	CREATE INDEX auth_oauth_refresh_token_clientId_idx ON auth_oauth_refresh_token ("clientId");
	CREATE INDEX auth_oauth_refresh_token_sessionId_idx ON auth_oauth_refresh_token ("sessionId");
	CREATE INDEX auth_oauth_refresh_token_userId_idx ON auth_oauth_refresh_token ("userId");
	CREATE INDEX auth_oauth_refresh_token_authorizationCodeId_idx ON auth_oauth_refresh_token ("authorizationCodeId");
	CREATE INDEX auth_oauth_access_token_clientId_idx ON auth_oauth_access_token ("clientId");
	CREATE INDEX auth_oauth_access_token_sessionId_idx ON auth_oauth_access_token ("sessionId");
	CREATE INDEX auth_oauth_access_token_userId_idx ON auth_oauth_access_token ("userId");
	CREATE INDEX auth_oauth_access_token_authorizationCodeId_idx ON auth_oauth_access_token ("authorizationCodeId");
	CREATE INDEX auth_oauth_access_token_refreshId_idx ON auth_oauth_access_token ("refreshId");
	CREATE INDEX auth_oauth_consent_clientId_idx ON auth_oauth_consent ("clientId");
	CREATE INDEX auth_oauth_consent_userId_idx ON auth_oauth_consent ("userId");
	CREATE UNIQUE INDEX auth_oauth_client_resource_clientId_resourceId_uidx ON auth_oauth_client_resource ("clientId", "resourceId");
	CREATE UNIQUE INDEX auth_device_code_deviceCode_uidx ON auth_device_code ("deviceCode");
	CREATE UNIQUE INDEX auth_device_code_userCode_uidx ON auth_device_code ("userCode");
	CREATE INDEX auth_app_link_clientId_idx ON auth_app_link ("clientId");
	CREATE INDEX auth_app_link_userId_idx ON auth_app_link ("userId");
	CREATE UNIQUE INDEX auth_app_link_tokenHash_uidx ON auth_app_link ("tokenHash");
	CREATE UNIQUE INDEX auth_app_link_personal_uidx ON auth_app_link ("clientId") WHERE "tokenHash" IS NOT NULL;
	CREATE INDEX auth_oauth_refresh_token_referenceId_idx ON auth_oauth_refresh_token ("referenceId");
	CREATE TRIGGER auth_app_link_created AFTER INSERT ON auth_oauth_refresh_token
	WHEN NEW."referenceId" IS NULL
	BEGIN
		INSERT INTO auth_app_link ("id", "clientId", "userId", "createdAt")
			VALUES (NEW."id", NEW."clientId", NEW."userId", NEW."createdAt");
		UPDATE auth_oauth_refresh_token SET "referenceId" = NEW."id" WHERE "id" = NEW."id";
	END;
	CREATE TRIGGER auth_app_link_revoked AFTER UPDATE OF "revoked" ON auth_oauth_refresh_token
	WHEN NEW."revoked" IS NOT NULL AND NEW."rotatedAt" IS NULL
	BEGIN
		DELETE FROM auth_app_link WHERE "id" = NEW."referenceId";
	END;
	CREATE TRIGGER auth_app_link_expired AFTER DELETE ON auth_oauth_refresh_token
	WHEN NOT EXISTS (SELECT 1 FROM auth_oauth_refresh_token WHERE "referenceId" = OLD."referenceId")
	BEGIN
		DELETE FROM auth_app_link WHERE "id" = OLD."referenceId";
	END;`,
	`CREATE TABLE discord_accounts (
		"userId" text not null primary key references auth_user ("id") on delete cascade,
		"name" text not null,
		"tokens" text not null,
		"session" text
	);`,
	`CREATE TABLE discord_accounts_v7 (
		"userId" text not null references auth_user ("id") on delete cascade,
		"discordId" text not null,
		"name" text not null,
		"tokens" text not null,
		"session" text,
		primary key ("userId", "discordId")
	);
	INSERT INTO discord_accounts_v7 (rowid, "userId", "discordId", name, tokens, session)
		SELECT rowid, "userId", name, name, tokens, session FROM discord_accounts;
	DROP TABLE discord_accounts;
	ALTER TABLE discord_accounts_v7 RENAME TO discord_accounts;`,
	`ALTER TABLE users ADD COLUMN pfp_hash TEXT;
	UPDATE users SET pfp_hash = hash_picture(pfp) WHERE pfp IS NOT NULL;
	CREATE INDEX users_profile ON users(id, username, name, listening_visibility, pfp_hash);
	CREATE INDEX live_status_listening ON live_status(user_id, playing, artwork_id);
	CREATE TRIGGER users_pfp_changed AFTER UPDATE OF pfp ON users
	WHEN NEW.pfp_hash IS OLD.pfp_hash AND NEW.pfp IS NOT OLD.pfp
	BEGIN
		UPDATE users SET pfp_hash = NULL WHERE rowid = NEW.rowid;
	END;`
];

export const currentVersion = upgrades.length + 1;

export function readVersion(database: DatabaseSync) {
	return Number(database.prepare('PRAGMA user_version').get()?.user_version);
}

export function upgradeSchema(database: DatabaseSync, from: number, to = currentVersion) {
	database.function('hash_picture', { deterministic: true }, hashPicture);
	for (let version = from + 1; version <= to; version++) {
		const sql = upgrades[version - 2];
		if (!sql) throw new Error(`No SQLite upgrade to schema version ${version}.`);
		database.exec(sql);
		database.exec(`PRAGMA user_version = ${version}`);
	}
}

function tableNames(database: DatabaseSync) {
	return database
		.prepare(
			"SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY rowid"
		)
		.all()
		.map(({ name }) => String(name));
}

function columns(database: DatabaseSync, table: string) {
	return database.prepare(`PRAGMA table_info("${table}")`).all();
}

function shape(database: DatabaseSync) {
	return JSON.stringify({
		objects: database
			.prepare(
				"SELECT type, name, sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' AND type IN ('table', 'view', 'trigger', 'index') ORDER BY type, name"
			)
			.all()
			.map(({ type, name, sql }) => (type === 'table' ? [type, name] : [type, name, sql])),
		tables: tableNames(database)
			.sort()
			.map((table) => ({
				columns: columns(database, table).map(({ name, type, notnull, dflt_value, pk }) => [
					name,
					type,
					notnull,
					dflt_value,
					pk
				]),
				foreignKeys: database
					.prepare(`PRAGMA foreign_key_list("${table}")`)
					.all()
					.map(({ table, from, to, on_delete }) => [table, from, to, on_delete]),
				indexes: database
					.prepare(`PRAGMA index_list("${table}")`)
					.all()
					.map(({ name, unique, partial }) => ({
						name,
						unique,
						partial,
						keys: database
							.prepare(`PRAGMA index_xinfo("${String(name)}")`)
							.all()
							.filter((column) => column.key)
							.map((column) => [column.name, column.coll, column.desc])
					}))
					.sort((a, b) => String(a.name).localeCompare(String(b.name)))
			}))
	});
}

export interface Column {
	name: string;
	integer: boolean;
}

interface Reference {
	shape: string;
	tables: Record<string, Column[]>;
}

const references = new Map<number, Reference>();

function reference(version: number) {
	let expected = references.get(version);
	if (!expected) {
		const database = new DatabaseSync(':memory:');
		try {
			database.exec(schema);
			upgradeSchema(database, 1, version);
			expected = {
				shape: shape(database),
				tables: Object.fromEntries(
					tableNames(database).map((table) => [
						table,
						columns(database, table).map(({ name, type }) => ({
							name: String(name),
							integer: String(type).toLowerCase() === 'integer'
						}))
					])
				)
			};
		} finally {
			database.close();
		}
		references.set(version, expected);
	}
	return expected;
}

export function tablesAt(version: number) {
	return reference(version).tables;
}

export function validateSchema(database: DatabaseSync, version = currentVersion) {
	const actual = readVersion(database);
	if (actual === 0) {
		throw new Error('SQLite database is not initialized. Run db:init or db:migrate:mysql first.');
	}
	if (actual >= 1 && actual < version) {
		throw new Error(
			`SQLite schema version ${actual} is outdated (expected ${version}). Run db:preflight, then db:upgrade into a new file and point SQLITE_PATH at it.`
		);
	}
	if (actual !== version) {
		throw new Error(`Unsupported SQLite schema version ${actual} (expected ${version}).`);
	}
	if (shape(database) !== reference(version).shape) {
		throw new Error(`Unexpected SQLite schema for version ${version}.`);
	}
}

export function validateKnownSchema(database: DatabaseSync) {
	const version = readVersion(database);
	validateSchema(database, version >= 1 && version <= currentVersion ? version : currentVersion);
	return version;
}
