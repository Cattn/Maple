import type { Database } from "../storage/sqlite.js";
import type { ConnectCommand } from "../types/connect.js";
import { senderPeerId } from "../types/peer.js";
import type { DeviceRegistration, IceServer, OwnDevice, ManifestTrack, RegisterReply, TrackRequestReply, TransferOffer, TransferEnded, TransferFile } from "../types/peer.js";
import type { SessionUser } from "../types/auth.js";
import type { TurnConfig } from "../config.js";
import type { MapleServer, MapleSocket } from "../types/socket.js";
import type { FriendshipManager } from "../user/friendships.js";
import type { ProfileManager } from "../user/profiles.js";
import { activeSession, allows } from "../auth/session.js";
import { toAppDevice } from "./apps.js";
import { createIceServers } from "./ice.js";
import { accountRoom, audience } from "./io.js";
import { randomUUID } from "node:crypto";
import { isRecord } from "../types/record.js";
import { transferRequestSchema, deviceRegistrationSchema, transferDecisionSchema, transferCancelSchema, transferFinishSchema, manifestRequestSchema, trackRequestSchema } from "../validation/peer.js";

const UUID_LENGTH = 36;
const OFFER_EXPIRY_MS = 300_000; // 5 minutes until expiration
const MANIFEST_TIMEOUT_MS = 10_000; // 10 seconds until timeout
const REQUEST_TIMEOUT_MS = 75_000;
const SHARED_QUEUE_MS = 24 * 60 * 60_000;
const MAX_TRACK_ID_LENGTH = 128;

interface ConnectedDevice {
	device: OwnDevice;
	socketIds: Set<string>;
}

interface PendingOffer {
	senderAccountId: string;
	targetAccountId: string;
	offer: TransferOffer;
	senderSocketId: string;
	targetSocketIds: string[];
	connected?: boolean;
	status: 'pending' | 'accepted';
	expiryTimer: ReturnType<typeof setTimeout>;
}

interface SharedQueue {
	senderId: string;
	trackIds: Set<string>;
	expiresAt: number;
}

interface ApprovedBatch {
	senderSocketId: string;
	targetSocketId: string;
	files: TransferFile[];
	nextIndex: number;
	remainingBytes: number;
	timer?: ReturnType<typeof setTimeout>;
}

function toDevice(user: SessionUser, registration: DeviceRegistration): OwnDevice {
	if (user.kind === 'app') return toAppDevice(user, registration);
	const { id, name, deviceType, trackCount, protocol = 0 } = registration;
	const capabilities = registration.capabilities ?? { receive: true, control: false };
	return { id, name, deviceType, trackCount, capabilities, protocol };
}

function newestSocket(device: ConnectedDevice): string | undefined {
	let newest: string | undefined;
	for (const id of device.socketIds) newest = id;
	return newest;
}

function validTrackId(id: unknown): id is string {
	if (typeof id !== 'string' || id.length === 0) return false;
	if (id.length <= MAX_TRACK_ID_LENGTH) return true;
	return id.length <= MAX_TRACK_ID_LENGTH * 2 && [...id].length <= MAX_TRACK_ID_LENGTH;
}

function parseManifest(value: unknown): ManifestTrack[] | undefined {
	if (!Array.isArray(value)) return undefined;
	const tracks: ManifestTrack[] = [];
	for (const track of value as unknown[]) {
		if (!isRecord(track)) return undefined;
		const { id, title, artist } = track;
		if (!validTrackId(id) || typeof title !== 'string' || typeof artist !== 'string') return undefined;
		tracks.push({ id, title, artist });
	}
	return tracks;
}

function batchKey(senderSocketId: string, batchId: string): string {
	return `${senderSocketId}:${batchId}`;
}

function sameFile(expected: TransferFile | undefined, offered: TransferFile): boolean {
	if (!expected) return false;
	return expected.name === offered.name && expected.size === offered.size && expected.type === offered.type;
}

export class PeerManager {
	private accounts = new Map<string, Map<string, ConnectedDevice>>();
	private socketDevices = new Map<string, string>();
	private deviceListeners: ((accountId: string, deviceId: string, device: OwnDevice | undefined) => void)[] = [];
	private offers = new Map<string, PendingOffer>();
	private approvedBatches = new Map<string, ApprovedBatch>();
	private sharedQueues = new Map<string, SharedQueue>();

	constructor(
		private io: MapleServer,
		private db: Database,
		private friendships: FriendshipManager,
		private profiles: ProfileManager,
		private turn?: TurnConfig
	) {}

	private iceServers(accountId: string): { iceServers?: IceServer[] } {
		return this.turn ? { iceServers: createIceServers(this.turn, accountId) } : {};
	}

	onDeviceChange(listener: (accountId: string, deviceId: string, device: OwnDevice | undefined) => void): void {
		this.deviceListeners.push(listener);
	}

	device(accountId: string, deviceId: string): { device: OwnDevice; socketId: string | undefined } | undefined {
		const entry = this.accounts.get(accountId)?.get(deviceId);
		return entry && { device: entry.device, socketId: newestSocket(entry) };
	}

	deviceOf(client: MapleSocket): OwnDevice | undefined {
		const deviceId = this.socketDevices.get(client.id);
		return deviceId === undefined ? undefined : this.accounts.get(client.data.user.id)?.get(deviceId)?.device;
	}

	shareQueue(sender: OwnDevice, target: OwnDevice, command: ConnectCommand): void {
		if (command.type !== 'continue' && command.type !== 'enqueue') return;
		const now = Date.now();
		for (const [id, { expiresAt }] of this.sharedQueues) {
			if (expiresAt <= now) this.sharedQueues.delete(id);
		}
		if (!target.app || !target.capabilities.receive) return;
		const trackIds = new Set<string>();
		if (command.type === 'continue') {
			const { before = [], current, queue } = command.snapshot;
			for (const { id } of [...before, current, ...queue]) trackIds.add(id);
		} else {
			for (const id of this.queueFor(target.id)?.trackIds ?? []) trackIds.add(id);
			for (const { id } of command.tracks) trackIds.add(id);
		}
		this.sharedQueues.set(target.id, { senderId: sender.id, trackIds, expiresAt: now + SHARED_QUEUE_MS });
	}

	private queueFor(deviceId: string): SharedQueue | undefined {
		const shared = this.sharedQueues.get(deviceId);
		return shared && shared.expiresAt > Date.now() ? shared : undefined;
	}

	private songSources(accountId: string, senderId?: string): MapleSocket[] {
		const devices = [...(this.accounts.get(accountId)?.values() ?? [])]
			.filter(({ device }) => !device.app && device.capabilities.receive)
			.reverse()
			.sort((a, b) => Number(b.device.id === senderId) - Number(a.device.id === senderId));
		return devices.flatMap((entry) => {
			const socketId = newestSocket(entry);
			const socket = socketId === undefined ? undefined : this.io.sockets.sockets.get(socketId);
			return socket ? [socket] : [];
		});
	}

	private changed(accountId: string, deviceId: string, device: OwnDevice | undefined): void {
		for (const listener of this.deviceListeners) listener(accountId, deviceId, device);
	}

	private onlineFriends(id: string): string[] {
		return this.friendships.friendIds(id).filter((friendId) => this.accounts.has(friendId));
	}

	private publishPresence(id: string): void {
		this.refreshFriends(...this.onlineFriends(id));
	}

	refreshFriends(...ids: string[]): void {
		for (const id of ids) {
			if (this.accounts.has(id)) this.io.to(accountRoom(id)).emit('peer:friends', this.onlineFriends(id));
		}
	}

	acceptsPeer(peerId: string): boolean {
		const transferId = peerId.slice(0, UUID_LENGTH);
		const known = peerId === transferId || peerId === senderPeerId(transferId);
		return known && this.offers.get(transferId)?.status === 'accepted';
	}

	peerOpened(peerId: string): void {
		const pending = this.offers.get(peerId);
		if (pending?.status !== 'accepted' || pending.connected) return;

		const sender = this.io.sockets.sockets.get(pending.senderSocketId);
		if (!sender?.connected) {
			this.endTransfer(peerId, 'disconnected');
			return;
		}

		if (sender.data.user.id !== pending.senderAccountId || activeSession(this.db, sender.data.user) === undefined) {
			this.endTransfer(peerId, 'unauthorized');
			return;
		}

		pending.connected = true;
		sender.emit('peer:connect', { transferId: peerId });
	}

	private involves(pending: PendingOffer, id: string): boolean {
		return pending.senderAccountId === id || pending.targetAccountId === id;
	}

	private clearBatch(key: string): void {
		clearTimeout(this.approvedBatches.get(key)?.timer);
		this.approvedBatches.delete(key);
	}

	private finishBatchItem(pending: PendingOffer, reason: TransferEnded['reason']): void {
		const { batch, file } = pending.offer;
		if (!batch) return;

		const key = batchKey(pending.senderSocketId, batch.id);
		const approved = this.approvedBatches.get(key);
		if (!approved) return;

		const nextIndex = batch.index + 1;
		const canContinue = pending.status === 'accepted' && (reason === 'completed' || reason === 'failed');
		if (!canContinue || nextIndex === approved.files.length) {
			this.clearBatch(key);
			return;
		}

		approved.nextIndex = nextIndex;
		approved.remainingBytes -= file.size;
		approved.timer = setTimeout(() => this.clearBatch(key), OFFER_EXPIRY_MS);
	}

	private endTransfer(transferId: string, reason: TransferEnded['reason']): void {
		const pending = this.offers.get(transferId);
		if (!pending) {
			return;
		}

		clearTimeout(pending.expiryTimer);
		this.offers.delete(transferId);
		this.finishBatchItem(pending, reason);

		this.io
			.to(pending.senderSocketId)
			.to(pending.targetSocketIds)
			.emit('peer:ended', { transferId, reason });
	}

    connect(client: MapleSocket) {
		const user = client.data.user;
		let registeredDeviceId: string | undefined;

		const publish = () => {
			const accountDevices = this.accounts.get(user.id);
			let devices: OwnDevice[] = [];

			if (accountDevices) {
				devices = Array.from(
					accountDevices.values(),
					(entry) => entry.device
				);
			}

			this.io.to(audience(user.id, 'connect:remote')).emit('peer:devices', devices);
		};

		// Sent before registering, so a device that has transfers turned off still sees who's online.
		if (user.kind === 'web') client.emit('peer:friends', this.onlineFriends(user.id));

        client.on('peer:register', (registration, reply) => {
			const respond = (result: RegisterReply) => {
				if (typeof reply === 'function') reply(result);
			};
			const sessionExpiresAt = activeSession(this.db, user);
			// if the session has expired, disconnect the client
			if (sessionExpiresAt === undefined) {
				client.disconnect(true);
				return;
			}

			// validate the data
			const parsed = deviceRegistrationSchema.safeParse(registration);
			if (!parsed.success) {
				respond({ ok: false, error: 'Invalid device registration.' });
				return;
			}

			const device = toDevice(user, parsed.data);
			const { id } = device;

			if (registeredDeviceId !== undefined && registeredDeviceId !== id) {
				respond({ ok: false, error: 'This connection already registered another device.' });
				return;
			}

			let accountDevices = this.accounts.get(user.id);
			const cameOnline = !accountDevices;
			// if the account has no devices, create a new map
			if (!accountDevices) {
				accountDevices = new Map();
				this.accounts.set(user.id, accountDevices);
			}

			let entry = accountDevices.get(id);
			// if this device isn't registered, then register it
			if (!entry) {
				entry = {
					device,
					socketIds: new Set()
				};

				accountDevices.set(id, entry);
				// update the info on both re-registrations and fast reconnects before the old socket drops
			} else {
				entry.device = device;
			}

			entry.socketIds.add(client.id);
			registeredDeviceId = id;
			this.socketDevices.set(client.id, id);
			this.changed(user.id, id, entry.device);
			publish();
			if (cameOnline) this.publishPresence(user.id);
			respond({ ok: true, id });
		});

		client.on('peer:manifest', async (request, reply) => {
			if (typeof reply !== 'function') {
				return;
			}

			const sessionExpiresAt = activeSession(this.db, user);
			if (sessionExpiresAt === undefined) {
				reply({ ok: false, error: 'Your session has expired.' });
				client.disconnect(true);
				return;
			}

			const parsed = manifestRequestSchema.safeParse(request);
			if (!parsed.success) {
				reply({ ok: false, error: 'Invalid library request.' });
				return;
			}

			if (registeredDeviceId === undefined) {
				reply({ ok: false, error: 'Register this device first.' });
				return;
			}

			// get the target device (own device)
			const target = this.accounts.get(user.id)?.get(parsed.data.targetDeviceId);
			const targetSocketId = target && newestSocket(target);
			const targetSocket =
				targetSocketId === undefined ? undefined : this.io.sockets.sockets.get(targetSocketId);

			if (!target || !targetSocket || !target.device.capabilities.receive) {
				reply({ ok: false, error: 'The target device is unavailable.' });
				return;
			}

			if (target.device.id === registeredDeviceId) {
				reply({ ok: false, error: 'Choose another device' });
				return;
			}

			let answer: unknown;
			try {
				answer = await targetSocket.timeout(MANIFEST_TIMEOUT_MS).emitWithAck('peer:manifest');
			} catch {
				reply({ ok: false, error: "The other device didn't answer." });
				return;
			}

			// a device will refuse to send it's list if something is wrong with it, so we error if nothing is sent
			if (answer === null) {
				reply({ ok: false, error: 'The other device did not send a library list.' });
				return;
			}

			// validate the data
			const tracks = parseManifest(answer);
			if (!tracks) {
				reply({ ok: false, error: 'The other device sent an invalid library list.' });
				return;
			}

			reply({ ok: true, tracks });
		});

		client.on('peer:request', async (request, reply) => {
			if (typeof reply !== 'function') {
				return;
			}

			if (activeSession(this.db, user) === undefined) {
				reply({ ok: false, error: 'Your session has expired.' });
				client.disconnect(true);
				return;
			}

			const parsed = trackRequestSchema.safeParse(request);
			if (!parsed.success) {
				reply({ ok: false, error: 'Invalid song request.' });
				return;
			}

			const device = this.deviceOf(client);
			if (!device) {
				reply({ ok: false, error: 'Register this device first.' });
				return;
			}

			if (!device.capabilities.receive) {
				reply({ ok: false, error: 'Register this device with receive turned on.' });
				return;
			}

			const { trackIds } = parsed.data;
			const shared = this.queueFor(device.id);
			const automatic =
				allows(user, 'transfer:automatic') && !!shared && trackIds.every((id) => shared.trackIds.has(id));

			for (const source of this.songSources(user.id, shared?.senderId)) {
				let answer: TrackRequestReply;
				try {
					answer = await source
						.timeout(REQUEST_TIMEOUT_MS)
						.emitWithAck('peer:request', { targetDeviceId: device.id, trackIds, automatic });
				} catch {
					reply({ ok: false, error: "The other device didn't answer." });
					return;
				}

				if (answer?.ok === true) {
					reply({ ok: true });
					return;
				}

				if (answer?.missing !== true) {
					const error = typeof answer?.error === 'string' ? answer.error.slice(0, 200) : 'The device refused.';
					reply({ ok: false, error });
					return;
				}
			}

			reply({ ok: false, error: 'No device with these songs is online.' });
		});

        client.on('peer:offer', (request, reply) => {
			if (typeof reply !== 'function') {
				return;
			}

			const sessionExpiresAt = activeSession(this.db, user);
			if (sessionExpiresAt === undefined) {
				reply({ ok: false, error: 'Your session has expired.' });
				client.disconnect(true);
				return;
			}

            const parsed = transferRequestSchema.safeParse(request);
		    if (!parsed.success) {
				reply({ ok: false, error: 'Invalid transfer request.' });
				return;
			}

			if (registeredDeviceId === undefined) {
				reply({ ok: false, error: 'Register this device first.' });
				return;
			}

			const { file, batch, friendId, targetDeviceId } = parsed.data;
			const fromApp = user.kind === 'app';
			if (fromApp && friendId) {
				reply({ ok: false, error: 'Apps cannot send songs to friends.' });
				return;
			}

			if (friendId && !this.friendships.friendIds(user.id).includes(friendId)) {
				reply({ ok: false, error: 'You can only send tracks to friends.' });
				return;
			}

			const sender = this.accounts.get(user.id)?.get(registeredDeviceId);
			if (!sender) {
				reply({ ok: false, error: 'Register this device first.' });
				return;
			}

			if (!fromApp && !sender.device.capabilities.receive) {
				reply({ ok: false, error: 'Turn on peer-to-peer transfers first.' });
				return;
			}

			const targetAccountId = friendId ?? user.id;
			const targetDevices = this.accounts.get(targetAccountId);
			const target = friendId ? undefined : targetDevices?.get(targetDeviceId ?? '');

			const anyDevice = !!friendId || (fromApp && !targetDeviceId);
			if (fromApp && target?.device.app) {
				reply({ ok: false, error: 'Apps can only send songs to Maple.' });
				return;
			}

			if (!targetDevices || (!anyDevice && !target?.device.capabilities.receive)) {
				reply({ ok: false, error: friendId ? 'Your friend is offline.' : 'The target device is unavailable.' });
				return;
			}

			if (sender.device.id === target?.device.id) {
				reply({ ok: false, error: 'Choose another device' });
				return;
			}

			for (const pending of this.offers.values()) {
				if (
					pending.senderAccountId === user.id &&
					pending.offer.sender.id === sender.device.id
				) {
					reply({ ok: false, error: 'You already have a pending offer.' });
					return;
				}
			}

			const receivers = target
				? [target]
				: [...targetDevices.values()].filter(({ device }) => !device.app && device.capabilities.receive);
			let targetSocketIds = receivers.map(newestSocket).filter((id) => id !== undefined);
			const automatic = fromApp && allows(user, 'transfer:add');
			if (automatic) targetSocketIds = targetSocketIds.slice(-1);

			if (batch?.index === 0) {
				if (this.approvedBatches.has(batchKey(client.id, batch.id))) {
					reply({ ok: false, error: 'This batch has already been accepted.' });
					return;
				}

				const { tracks } = batch;
				if (!tracks || tracks.length !== batch.count) {
					reply({ ok: false, error: 'The first offer must include every file in the batch.' });
					return;
				}

				const totalBytes = tracks.reduce((total, track) => total + track.file.size, 0);
				if (totalBytes !== batch.remainingBytes || !sameFile(tracks[0]?.file, file)) {
					reply({ ok: false, error: 'The first offer does not match the batch file list.' });
					return;
				}
			} else if (batch) {
				const approved = this.approvedBatches.get(batchKey(client.id, batch.id));
				if (!approved || !receivers.some((device) => device.socketIds.has(approved.targetSocketId))) {
					reply({ ok: false, error: 'This batch was not accepted by the receiving tab.' });
					return;
				}

				if (batch.tracks !== undefined || batch.index !== approved.nextIndex) {
					reply({ ok: false, error: 'Expected the next file in the batch.' });
					return;
				}

				if (batch.count !== approved.files.length || batch.remainingBytes !== approved.remainingBytes) {
					reply({ ok: false, error: 'The batch details have changed.' });
					return;
				}

				if (!sameFile(approved.files[batch.index], file)) {
					reply({ ok: false, error: 'This file does not match the approved batch.' });
					return;
				}

				targetSocketIds = [approved.targetSocketId];
				clearTimeout(approved.timer);
				approved.timer = undefined;
			}

			if (!targetSocketIds.length) {
				reply({ ok: false, error: 'The target device is unavailable.' });
				return;
			}

			const profile = friendId ? this.profiles.byId(user.id) : undefined;
			const offer: TransferOffer = {
				id: randomUUID(),
				sender: profile
					? { ...sender.device, name: profile.name?.trim() || profile.username }
					: { ...sender.device },
				...(target ? { targetDeviceId: target.device.id } : {}),
				...(friendId ? { friendId: user.id } : {}),
				file,
				...(batch ? { batch } : {}),
				...(automatic ? { automatic } : {})
			};

			const expiryTimer = setTimeout(() => {
				if (this.offers.get(offer.id)?.status === 'pending') {
					this.endTransfer(offer.id, 'expired');
				}
			}, OFFER_EXPIRY_MS);
			
			this.offers.set(offer.id, {
				senderAccountId: user.id,
				targetAccountId,
				offer,
				senderSocketId: client.id,
				targetSocketIds,
				status: 'pending',
				expiryTimer
			});

			this.io.to(targetSocketIds).emit('peer:incoming', offer);
			reply({ ok: true, transferId: offer.id });
		});

		client.on('peer:respond', (decision, reply) => {
			if (typeof reply !== 'function') {
				return;
			}

			const sessionExpiresAt = activeSession(this.db, user);
			if (sessionExpiresAt === undefined) {
				reply({ ok: false, error: 'Your session has expired.' });
				client.disconnect(true);
				return;
			}
		
			const parsed = transferDecisionSchema.safeParse(decision);
			if (!parsed.success) {
				reply({ ok: false, error: 'Invalid transfer decision.' });
				return;
			}

			const { transferId, accepted } = parsed.data;
			const pending = this.offers.get(transferId);

			if (!pending || !this.involves(pending, user.id)) {
				reply({ ok: false, error: 'Transfer offer not found.' });
				return;
			}
		
			if (!pending.targetSocketIds.includes(client.id)) {
				reply({ ok: false, error: 'This offer belongs to another tab.' });
				return;
			}

			if (pending.status !== 'pending') {
				reply({ ok: false, error: 'This offer has already been accepted.' });
				return;
			}

			const others = pending.targetSocketIds.filter((id) => id !== client.id);
			if (others.length) this.io.to(others).emit('peer:answered', { transferId });
			pending.targetSocketIds = [client.id];

			const batch = pending.offer.batch;
			if (accepted) {
				const sender = this.io.sockets.sockets.get(pending.senderSocketId);
		
				if (!sender || !sender.connected || !client.connected) {
					this.endTransfer(transferId, 'disconnected');
					reply({ ok: false, error: 'A transfer participant is offline.' });
					return;
				}
		
				const senderSessionExpiresAt = activeSession(this.db, sender.data.user);
				const unfriended =
					pending.senderAccountId !== pending.targetAccountId &&
					!this.friendships.friendIds(user.id).includes(pending.senderAccountId);
				if (sender.data.user.id !== pending.senderAccountId || senderSessionExpiresAt === undefined || unfriended) {
					this.endTransfer(transferId, 'unauthorized');
					reply({ ok: false, error: 'The sender is no longer authorized.' });
					return;
				}
		
				clearTimeout(pending.expiryTimer);
				pending.status = 'accepted';
				if (batch?.index === 0 && batch.tracks) {
					this.approvedBatches.set(batchKey(pending.senderSocketId, batch.id), {
						senderSocketId: pending.senderSocketId,
						targetSocketId: client.id,
						files: batch.tracks.map((track) => track.file),
						nextIndex: 0,
						remainingBytes: batch.remainingBytes
					});
				}
			} else {
				clearTimeout(pending.expiryTimer);
				this.offers.delete(transferId);
				if (batch) this.clearBatch(batchKey(pending.senderSocketId, batch.id));
			}

			this.io.to(pending.senderSocketId).emit('peer:decision', {
				transferId,
				accepted,
				...(accepted ? this.iceServers(pending.senderAccountId) : {})
			});

			reply({ ok: true, transferId, ...(accepted ? this.iceServers(user.id) : {}) });
		})

		client.on('peer:finish', (request, reply) => {
			if (typeof reply !== 'function') {
				return;
			}
		
			if (activeSession(this.db, user) === undefined) {
				reply({ ok: false, error: 'Your session has expired.' });
				client.disconnect(true);
				return;
			}
		
			const parsed = transferFinishSchema.safeParse(request);
			if (!parsed.success) {
				reply({ ok: false, error: 'Invalid transfer outcome.' });
				return;
			}

			const { transferId, outcome } = parsed.data;
			const pending = this.offers.get(transferId);

			if (!pending || !this.involves(pending, user.id)) {
				reply({ ok: false, error: 'Transfer not found.' });
				return;
			}
		
			const isRecipient = pending.targetSocketIds.includes(client.id);
			const isSender = pending.senderSocketId === client.id;
		
			if (!isRecipient && !isSender) {
				reply({ ok: false, error: 'This transfer belongs to another tab.' });
				return;
			}
		
			if (pending.status !== 'accepted') {
				reply({ ok: false, error: 'This offer has not been accepted.' });
				return;
			}

			if (outcome === 'completed' && (!isRecipient || !pending.connected)) {
				reply({ ok: false, error: 'Only the connected receiving tab can report completion.' });
				return;
			}

			this.endTransfer(transferId, outcome);
			reply({ ok: true, transferId });
		});

		client.on('peer:cancel', (request, reply) => {
			if (typeof reply !== 'function') {
				return;
			}
		
			if (activeSession(this.db, user) === undefined) {
				reply({ ok: false, error: 'Your session has expired.' });
				client.disconnect(true);
				return;
			}
		
			const parsed = transferCancelSchema.safeParse(request);
			if (!parsed.success) {
				reply({ ok: false, error: 'Invalid cancellation request.' });
				return;
			}

			const { transferId } = parsed.data;
			const pending = this.offers.get(transferId);

			if (!pending || !this.involves(pending, user.id)) {
				reply({ ok: false, error: 'Transfer offer not found.' });
				return;
			}

			const isParticipant = pending.senderSocketId === client.id || pending.targetSocketIds.includes(client.id);
			if (!isParticipant) {
				reply({ ok: false, error: 'This offer belongs to another tab.' });
				return;
			}

			this.endTransfer(transferId, 'cancelled');
			reply({ ok: true, transferId });
		})

        client.on('disconnect', () => {
			for (const [transferId, pending] of this.offers) {
				if (pending.senderSocketId === client.id) {
					this.endTransfer(transferId, 'disconnected');
					continue;
				}

				if (!pending.targetSocketIds.includes(client.id)) {
					continue;
				}

				pending.targetSocketIds = pending.targetSocketIds.filter((id) => id !== client.id);
				if (pending.status === 'accepted' || !pending.targetSocketIds.length) {
					this.endTransfer(transferId, 'disconnected');
				}
			}
			for (const [key, batch] of this.approvedBatches) {
				if (batch.senderSocketId === client.id || batch.targetSocketId === client.id) {
					this.clearBatch(key);
				}
			}

			this.socketDevices.delete(client.id);

			if (registeredDeviceId === undefined) {
				return;
			}

			const accountDevices = this.accounts.get(user.id);
			const entry = accountDevices?.get(registeredDeviceId);

			if (!accountDevices || !entry) {
				return;
			}

			entry.socketIds.delete(client.id);

			if (entry.socketIds.size > 0) {
				return;
			}

			accountDevices.delete(registeredDeviceId);
			this.changed(user.id, registeredDeviceId, undefined);

			if (accountDevices.size === 0) {
				this.accounts.delete(user.id);
				this.publishPresence(user.id);
			}

			publish();
		});
    }
}
