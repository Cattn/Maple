import { browser } from '$app/environment';
import { writable, get } from 'svelte/store';
import { Settings } from '$lib/preferences/fetch';

export const GRID_COLUMN_OPTIONS = [4, 5, 6, 7, 8] as const;
export const DEFAULT_GRID_COLUMNS = 6;

const layoutStorage = new Settings('layout');

const normalizeGridColumns = (value: unknown): number =>
	typeof value === 'number' && (GRID_COLUMN_OPTIONS as readonly number[]).includes(value)
		? value
		: DEFAULT_GRID_COLUMNS;

const getStoredGridColumns = () =>
	browser ? normalizeGridColumns(layoutStorage.get('gridColumns')) : DEFAULT_GRID_COLUMNS;

export const gridColumns = writable<number>(getStoredGridColumns());

const applyGridColumns = (columns: number) => {
	if (!browser) return;
	document.documentElement.style.setProperty('--grid-columns', String(columns));
};

export const persistGridColumns = (columns?: number) => {
	layoutStorage.set('gridColumns', normalizeGridColumns(columns ?? get(gridColumns)));
};

export const setGridColumns = (next: number, options: { persist?: boolean } = {}) => {
	const columns = normalizeGridColumns(next);
	gridColumns.set(columns);
	applyGridColumns(columns);
	if (options.persist) {
		persistGridColumns(columns);
	}
};

let initialized = false;

export const initGridColumns = () => {
	if (!browser || initialized) return;
	initialized = true;
	const columns = getStoredGridColumns();
	gridColumns.set(columns);
	applyGridColumns(columns);
};
