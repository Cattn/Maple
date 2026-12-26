import type { Database } from '../storage/sqlite.js';
import type { ConnectDeviceState, ConnectQueryReply, ConnectReply, ConnectState } from '../types/connect.js';
import type { OwnDevice } from '../types/peer.js';
import { field, isRecord } from '../types/record.js';
import type { MapleServer, MapleSocket } from '../types/socket.js';
import type { PeerManager } from './peers.js';
import { activeSession } from '../auth/session.js';
import { transferCommands } from './apps.js';
import { audience } from './io.js';
import {
	connectCommandRequestSchema,
	connectQueryRequestSchema,
	connectStateSchema,
	continueResultSchema
} from '../validation/connect.js';

const COMMAND_TIMEOUT_MS = 6_000;
const QUERY_TIMEOUT_MS = 10_000;
const MAX_QUERY_BYTES = 900_000;

interface StoredState {
	state: ConnectState;
	receivedAt: number;
}

type Target =
	| { ok: true; sender: OwnDevice; target: OwnDevice; socket: MapleSocket }
	| { ok: false; error: string };

export class ConnectManager {
	private states = new Map<string, Map<string, StoredState>>();

	constructor(
		private io: MapleServer,
		private db: Database,
		private peers: PeerManager
	) {
		peers.onDeviceChange((accountId, deviceId, device) => {
			if (!device?.capabilities.control) this.clear(accountId, deviceId);
		});
	}

	private clear(accountId: string, deviceId: string): void {
		const account = this.states.get(accountId);
		if (!account?.delete(deviceId)) return;
		if (!account.size) this.states.delete(accountId);
		this.io.to(audience(accountId, 'connect:remote')).emit('connect:state', { deviceId, state: null, age: 0 });
	}

	private resolve(client: MapleSocket, targetDeviceId: string): Target {
		const accountId = client.data.user.id;
		const sender = this.peers.deviceOf(client);
		if (!sender) return { ok: false, error: 'Register this device first.' };
		if (sender.id === targetDeviceId) return { ok: false, error: 'Choose another device.' };
		const found = this.peers.device(accountId, targetDeviceId);
		const socket = found?.socketId === undefined ? undefined : this.io.sockets.sockets.get(found.socketId);
		if (!found || !socket) return { ok: false, error: 'That device is offline.' };
		if (!found.device.capabilities.control) {
			return { ok: false, error: 'That device does not allow remote control.' };
		}
		return { ok: true, sender, target: found.device, socket };
	}

	private sessionValid(client: MapleSocket): boolean {
		if (activeSession(this.db, client.data.user) !== undefined) return true;
		client.disconnect(true);
		return false;
	}

	private parseState(accountId: string, deviceId: string, value: unknown): ConnectState | null | undefined {
		const artwork = this.states.get(accountId)?.get(deviceId)?.state.track?.artwork;
		const track = field(value, 'track');
		if (artwork === undefined || !isRecord(value) || !isRecord(track) || track.artwork !== artwork) {
			return connectStateSchema.safeParse(value).data;
		}
		const state = connectStateSchema.safeParse({ ...value, track: { ...track, artwork: undefined } }).data;
		if (state?.track) state.track.artwork = artwork;
		return state;
	}

	connect(client: MapleSocket) {
		const accountId = client.data.user.id;

		client.on('connect:state', (value) => {
			if (!this.sessionValid(client)) return;
			const device = this.peers.deviceOf(client);
			if (!device?.capabilities.control) return;
			const state = this.parseState(accountId, device.id, value);
			if (state === undefined) return;
			if (state === null) return this.clear(accountId, device.id);
			let account = this.states.get(accountId);
			if (!account) this.states.set(accountId, (account = new Map()));
			account.set(device.id, { state, receivedAt: Date.now() });
			const update: ConnectDeviceState = { deviceId: device.id, state, age: 0 };
			client.to(audience(accountId, 'connect:remote')).emit('connect:state', update);
		});

		client.on('connect:sync', (reply) => {
			if (typeof reply !== 'function') return;
			if (!this.sessionValid(client)) return reply([]);
			const now = Date.now();
			const account = this.states.get(accountId);
			reply(
				account
					? [...account].map(([deviceId, { state, receivedAt }]) => ({
							deviceId,
							state,
							age: now - receivedAt
						}))
					: []
			);
		});

		client.on('connect:command', async (request, reply) => {
			if (typeof reply !== 'function') return;
			if (!this.sessionValid(client)) return reply({ ok: false, error: 'Your session has expired.' });
			const parsed = connectCommandRequestSchema.safeParse(request);
			if (!parsed.success) return reply({ ok: false, error: 'Invalid command.' });
			if (client.data.user.kind === 'app' && transferCommands.includes(parsed.data.command.type)) {
				return reply({ ok: false, error: 'Apps cannot start transfers.' });
			}
			const route = this.resolve(client, parsed.data.targetDeviceId);
			if (!route.ok) return reply(route);
			const { commands } = route.target.capabilities;
			if (commands && !commands.includes(parsed.data.command.type)) {
				return reply({ ok: false, error: `${route.target.name} can't do that.` });
			}
			if (client.data.user.kind === 'web') {
				this.peers.shareQueue(route.sender, route.target, parsed.data.command);
			}
			try {
				const answer: ConnectReply = await route.socket
					.timeout(COMMAND_TIMEOUT_MS)
					.emitWithAck('connect:command', {
						from: { id: route.sender.id, name: route.sender.name },
						command: parsed.data.command
					});
				if (answer?.ok === true) {
					const result = continueResultSchema.safeParse(answer.result);
					return reply(result.success ? { ok: true, result: result.data } : { ok: true });
				}
				const error = typeof answer?.error === 'string' ? answer.error.slice(0, 200) : 'The device refused.';
				reply({ ok: false, error });
			} catch {
				reply({ ok: false, error: `${route.target.name} didn't answer.` });
			}
		});

		client.on('connect:query', async (request, reply) => {
			if (typeof reply !== 'function') return;
			if (!this.sessionValid(client)) return reply({ ok: false, error: 'Your session has expired.' });
			const parsed = connectQueryRequestSchema.safeParse(request);
			if (!parsed.success) return reply({ ok: false, error: 'Invalid request.' });
			const route = this.resolve(client, parsed.data.targetDeviceId);
			if (!route.ok) return reply(route);
			if (route.target.capabilities.library === false) {
				return reply({ ok: false, error: `${route.target.name} has no library to show.` });
			}
			let answer: ConnectQueryReply;
			try {
				answer = await route.socket.timeout(QUERY_TIMEOUT_MS).emitWithAck('connect:query', {
					from: { id: route.sender.id, name: route.sender.name },
					query: parsed.data.query
				});
			} catch {
				return reply({ ok: false, error: `${route.target.name} didn't answer.` });
			}
			if (!answer || typeof answer !== 'object' || answer.ok !== true || typeof answer.result !== 'object') {
				return reply({ ok: false, error: `${route.target.name} couldn't load its library.` });
			}
			if (JSON.stringify(answer).length > MAX_QUERY_BYTES) {
				return reply({ ok: false, error: 'That library is too large to show.' });
			}
			reply({ ok: true, result: answer.result });
		});
	}
}
