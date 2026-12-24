import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import path from 'node:path';
import type { AddressInfo, Socket as Connection } from 'node:net';
import { io as connect, type Socket } from 'socket.io-client';
import { WebSocket } from 'ws';
import { createMaple } from '../app.js';
import type { Email } from '../auth/email.js';
import { loadConfig, type Config } from '../config.js';
import { createFile } from '../storage/create-file.js';
import { openDatabase } from '../storage/sqlite.js';
import { createTempDirectory } from '../storage/temp-directory.js';
import { isRecord } from '../types/record.js';

export const origin = 'https://play.maple.music';
export const strongPassword = 'MapleSecret';

export const testEnv = {
	EMAIL_DELIVERY_ENABLED: 'true',
	BETTER_AUTH_SECRET: 'test-secret-that-is-long-enough-for-better-auth',
	RESEND_API_KEY: 're_test_never_used',
	EMAIL_FROM: 'Maple <noreply@example.test>'
};

export const turnEnv = {
	TURN_URLS: 'turn:turn.example.test:3478?transport=udp, turns:turn.example.test:5349',
	TURN_SECRET: 'test-turn-secret-that-is-long-enough'
};

export class Mailbox {
	messages: Email[] = [];
	failing = false;

	send = async (email: Email) => {
		if (this.failing) throw new Error('Synthetic delivery failure');
		this.messages.push(email);
	};

	link(to: string) {
		const message = this.messages.findLast((email) => email.to === to);
		const url = message?.text.match(/https?:\/\/\S+/)?.[0];
		assert.ok(url, `No link sent to ${to}`);
		return new URL(url);
	}
}

export class Client {
	private readonly cookies = new Map<string, string>();

	constructor(private readonly base: string) {}

	get cookie() {
		return [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
	}

	setCookie(name: string, value: string) {
		this.cookies.set(name, value);
	}

	async request(target: string | URL, init: RequestInit = {}) {
		const url = new URL(target, this.base);
		const response = await fetch(new URL(url.pathname + url.search, this.base), {
			redirect: 'manual',
			...init,
			headers: { origin, cookie: this.cookie, ...init.headers }
		});
		for (const header of response.headers.getSetCookie()) {
			const [pair = '', ...attributes] = header.split(';');
			const index = pair.indexOf('=');
			const name = pair.slice(0, index).trim();
			const value = pair.slice(index + 1).trim();
			const expired = attributes.some((attribute) => /^\s*max-age=0\s*$/i.test(attribute));
			if (!value || expired) this.cookies.delete(name);
			else this.cookies.set(name, value);
		}
		return response;
	}

	post(target: string, body: unknown = {}) {
		return this.request(target, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body)
		});
	}

	socket() {
		return connect(this.base, {
			reconnection: false,
			extraHeaders: { cookie: this.cookie, origin }
		});
	}
}

export async function json(response: Response) {
	const body: unknown = await response.json();
	assert.ok(isRecord(body));
	return body;
}

export function next(socket: Socket, event: string) {
	return new Promise<unknown>((resolve) => socket.once(event, resolve));
}

export async function openPeer(base: string, id: string, headers: Record<string, string> = {}) {
	const url = `${base.replace(/^http/, 'ws')}/peerjs/peerjs?key=peerjs&id=${id}&token=${randomUUID()}`;
	const peer = new WebSocket(url, { headers });
	const type = await new Promise<string>((resolve) => {
		peer.once('message', (data) => resolve((JSON.parse(String(data)) as { type: string }).type));
		peer.once('error', (error) => resolve(error.message));
	});
	return { peer, type };
}

export async function startMaple(
	adjust: (config: Config) => Config = (config) => config,
	populate: (db: ReturnType<typeof openDatabase>) => void = () => {}
) {
	let opened: ReturnType<typeof openDatabase> | undefined;
	const { directory, remove } = createTempDirectory('maple-auth-test-', () => {
		opened?.close();
		opened = undefined;
	});
	try {
		const file = path.join(directory, 'maple.sqlite');
		await createFile(file, () => undefined);
		const db = (opened = openDatabase(file));
		populate(db);
		const mailbox = new Mailbox();
		const config = adjust(loadConfig({ ...testEnv, SQLITE_PATH: file }, false));
		const maple = createMaple(config, db, mailbox.send);
		const connections = new Set<Connection>();
		maple.server.on('connection', (connection) => {
			connections.add(connection);
			connection.once('close', () => connections.delete(connection));
		});
		maple.server.listen(0, '127.0.0.1');
		await once(maple.server, 'listening');
		const address: AddressInfo | string | null = maple.server.address();
		assert.ok(address && typeof address === 'object');
		const base = `http://127.0.0.1:${address.port}`;
		return {
			base,
			db,
			mailbox,
			maple,
			client: () => new Client(base),
			close: async () => {
				try {
					const closed = once(maple.server, 'close');
					await maple.io.close();
					for (const connection of connections) connection.destroy();
					await closed;
				} finally {
					remove();
				}
			}
		};
	} catch (error) {
		remove();
		throw error;
	}
}

export type Harness = Awaited<ReturnType<typeof startMaple>>;

export async function verifiedAccount(harness: Harness, username: string, email: string) {
	const client = harness.client();
	const signup = await client.post('/api/auth/sign-up/email', {
		username,
		email,
		password: strongPassword,
		name: username
	});
	assert.equal(signup.status, 200, JSON.stringify(await signup.clone().json()));
	const verified = await client.request(harness.mailbox.link(email));
	assert.equal(verified.status, 302);
	const id = harness.db.all('SELECT id FROM users WHERE username = ?', [username])[0]?.id;
	assert.equal(typeof id, 'string');
	return { client, id: String(id) };
}
