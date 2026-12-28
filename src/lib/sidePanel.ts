import { createContext } from 'svelte';

export type SidePanel = {
	readonly open: boolean;
	readonly docked: boolean;
	showDevices: () => void;
	offerDevices: () => void;
	releaseDevices: () => void;
};

export const [getSidePanel, setSidePanel] = createContext<SidePanel>();
