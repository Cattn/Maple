import { createHash } from 'node:crypto';
import type { Scope } from '../auth/scopes.js';
import { activeSession, allows } from '../auth/session.js';
import type { Database } from '../storage/sqlite.js';
import type { AppUser } from '../types/auth.js';
import type { MapleServer, MapleSocket } from '../types/socket.js';

const appEvents = new Map<string, Scope[]>([
	['playbackStart', ['listening:write']],
	['playbackUpdate', ['listening:write']],
	['playbackStop', ['listening:write']],
	['peer:register', ['connect:device', 'connect:remote']],
	['connect:state', ['connect:device']],
	['connect:sync', ['connect:remote']],
	['connect:command', ['connect:remote']],
	['connect:query', ['connect:remote']]
]);

export function guardApp(client: MapleSocket, user: AppUser) {
	client.use(([event, ...args], next) => {
		const scopes = appEvents.get(event);
		if (scopes?.some((scope) => allows(user, scope))) return next();
		const reply: unknown = args.at(-1);
		if (typeof reply !== 'function') return;
		const error = scopes
			? `This app needs the ${scopes.join(' or ')} permission.`
			: 'Apps cannot do that.';
		reply({ ok: false, error });
	});
}

export function appDeviceId({ linkId }: AppUser, id: string) {
	const bytes = createHash('sha256')
		.update(`${linkId}:${id.toLowerCase()}`)
		.digest()
		.subarray(0, 16);
	bytes.writeUInt8((bytes.readUInt8(6) & 0x0f) | 0x80, 6);
	bytes.writeUInt8((bytes.readUInt8(8) & 0x3f) | 0x80, 8);
	return bytes.toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

export function disconnectRemovedApps(io: MapleServer, db: Database) {
	for (const client of io.sockets.sockets.values()) {
		const { user } = client.data;
		if (user.kind === 'app' && activeSession(db, user) === undefined) client.disconnect(true);
	}
}
