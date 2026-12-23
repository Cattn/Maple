import { Settings } from './fetch';
import { browser } from '$app/environment';

/** Maple's own storage on this device, as opposed to a linked (external) folder. */
export const INTERNAL_LOCATION = 'internal';
let webhookEnabled = false;
let webhookURL = '';

let webhookSettings = new Settings('webhook');

webhookEnabled =
	webhookSettings.get('enabled') !== null ? webhookSettings.get('enabled') : webhookEnabled;
webhookURL = webhookSettings.get('url') !== null ? webhookSettings.get('url') : webhookURL;

let discord = false;

let discordSettings = new Settings('discord');
discord = discordSettings.get('enabled') !== null ? discordSettings.get('enabled') : discord;

let p2p = true;
let connect = true;
let devMode = false;
let showLogging = false;
let socket = true;
let jellyfinMode = false;

let preferences = new Settings('preferences');
p2p = preferences.get('p2p') !== null ? preferences.get('p2p') : p2p;
connect = preferences.get('connect') !== null ? preferences.get('connect') : connect;
devMode = preferences.get('devMode') !== null ? preferences.get('devMode') : devMode;
showLogging =
	preferences.get('showLogging') !== null ? preferences.get('showLogging') : showLogging;
socket = preferences.get('socket') !== null ? preferences.get('socket') : socket;
jellyfinMode =
	preferences.get('jellyfinMode') !== null ? preferences.get('jellyfinMode') : jellyfinMode;
let inGameRadio = preferences.get('inGameRadio') === true;
let libraryRadio = preferences.get('libraryRadio') !== false;

let sourceColor = '#8f4a4c';
let isDarkMode = false;
let themeSettings = new Settings('theme');
sourceColor =
	themeSettings.get('sourceColor') !== null ? themeSettings.get('sourceColor') : sourceColor;
isDarkMode =
	themeSettings.get('isDarkMode') !== null ? themeSettings.get('isDarkMode') : isDarkMode;

const UserSettings = {
	webhook: {
		enabled: webhookEnabled,
		url: webhookURL
	},
	preferences: {
		p2p,
		connect,
		switchMode: (preferences.get('switchMode') === 'control' ? 'control' : 'continue') as
			| 'continue'
			| 'control',
		switchToasts: preferences.get('switchToasts') !== false,
		missingOnSwitch: (preferences.get('missingOnSwitch') ?? 'ask') as 'ask' | 'send' | 'never',
		missingInQueue: (preferences.get('missingInQueue') ?? 'send') as 'ask' | 'send' | 'never',
		sendToApps: preferences.get('sendToApps') !== false,
		addFromApps: preferences.get('addFromApps') !== false,
		devMode,
		showLogging,
		socket,
		jellyfinMode,
		inGameRadio,
		libraryRadio,
		addExternalLyrics: preferences.get('addExternalLyrics') ?? false,
		/** Where received transfers are saved: INTERNAL_LOCATION, or a linked folder's ID. */
		transferLocation: (preferences.get('transferLocation') as string | null) ?? INTERNAL_LOCATION
	},
	theme: {
		sourceColor,
		isDarkMode
	},
	discord: {
		get enabled(): boolean {
			return discord;
		},
		set enabled(value: boolean) {
			discord = value;
			if (browser) window.dispatchEvent(new Event('discordSettingsChanged'));
		}
	}
};

export default UserSettings;
