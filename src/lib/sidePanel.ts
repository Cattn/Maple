import { createContext } from 'svelte';

export const [getSidePanelOpen, setSidePanelOpen] = createContext<() => boolean>();
