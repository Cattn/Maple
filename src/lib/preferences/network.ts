import {
	connectEnabled,
	p2pEnabled,
	socketEnabled,
	switchMode,
	switchToasts
} from '#lib/store.ts';
import { clearTransferHistory } from '#lib/transferHistory.ts';
import { Settings } from './fetch';
import UserSettings from './usersettings';

const preferences = new Settings('preferences');

export type NetworkSettings = Pick<
	typeof UserSettings.preferences,
	| 'socket'
	| 'connect'
	| 'switchMode'
	| 'missingOnSwitch'
	| 'missingInQueue'
	| 'switchToasts'
	| 'p2p'
	| 'transferLocation'
	| 'sendToApps'
	| 'addFromApps'
>;

export function networkSettings(): NetworkSettings {
	const {
		socket,
		connect,
		switchMode,
		missingOnSwitch,
		missingInQueue,
		switchToasts,
		p2p,
		transferLocation,
		sendToApps,
		addFromApps
	} = UserSettings.preferences;
	return {
		socket,
		connect,
		switchMode,
		missingOnSwitch,
		missingInQueue,
		switchToasts,
		p2p,
		transferLocation,
		sendToApps,
		addFromApps
	};
}

export function changedSettings(next: NetworkSettings, saved: NetworkSettings) {
	return (Object.keys(saved) as (keyof NetworkSettings)[]).filter((key) => next[key] !== saved[key]);
}

export function saveNetworkSettings(next: NetworkSettings) {
	const changed = changedSettings(next, networkSettings());
	for (const key of changed) preferences.set(key, next[key]);
	Object.assign(UserSettings.preferences, next);
	socketEnabled.set(next.socket);
	connectEnabled.set(next.connect);
	switchMode.set(next.switchMode);
	switchToasts.set(next.switchToasts);
	p2pEnabled.set(next.p2p);
	if (changed.includes('p2p') && !next.p2p) clearTransferHistory();
}
