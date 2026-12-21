import { get, writable } from 'svelte/store';
import type { Component } from 'svelte';

type AnyComponent = Component<any>;
export type ToastContent = string | AnyComponent;
export type ToastKind = 'default' | 'success' | 'error' | 'info' | 'warning';
export type ToastId = string | number;

export interface ToastAction {
	label: string;
	onClick: (event: MouseEvent) => void;
	quiet?: boolean;
}

export interface ToastOptions {
	id?: ToastId;
	description?: ToastContent;
	duration?: number;
	action?: ToastAction;
	cancel?: ToastAction;
	actions?: ToastAction[];
	componentProps?: Record<string, unknown>;
	dismissable?: boolean;
	onDismiss?: (toast: ToastItem) => void;
	onAutoClose?: (toast: ToastItem) => void;
}

export interface ToastItem extends ToastOptions {
	id: ToastId;
	kind: ToastKind;
	title: ToastContent;
	version: number;
}

const DEFAULT_DURATION = 4_000;
const LONGEST_TIMER = 2 ** 31 - 1;

export const toasts = writable<ToastItem[]>([]);

const timers = new Map<ToastId, { handle?: ReturnType<typeof setTimeout>; remaining: number; startedAt: number }>();
let counter = 0;

function clearTimer(id: ToastId) {
	const timer = timers.get(id);
	if (timer?.handle) clearTimeout(timer.handle);
	timers.delete(id);
}

function startTimer(item: ToastItem, remaining = item.duration ?? DEFAULT_DURATION) {
	clearTimer(item.id);
	if (!Number.isFinite(remaining) || remaining >= LONGEST_TIMER) {
		timers.set(item.id, { remaining: Infinity, startedAt: Date.now() });
		return;
	}
	const handle = setTimeout(() => close(item.id, 'auto'), Math.max(0, remaining));
	timers.set(item.id, { handle, remaining, startedAt: Date.now() });
}

function close(id: ToastId, reason: 'auto' | 'dismiss') {
	const item = get(toasts).find((entry) => entry.id === id);
	clearTimer(id);
	if (!item) return;
	toasts.update((all) => all.filter((entry) => entry.id !== id));
	if (reason === 'auto') item.onAutoClose?.(item);
	else item.onDismiss?.(item);
}

function show(kind: ToastKind, title: ToastContent, options: ToastOptions = {}): ToastId {
	const id = options.id ?? `toast-${++counter}`;
	const existing = get(toasts).find((entry) => entry.id === id);
	const item: ToastItem = existing
		? { ...existing, ...options, kind, title, id, version: existing.version + 1 }
		: { ...options, kind, title, id, version: 0 };
	toasts.update((all) =>
		existing ? all.map((entry) => (entry.id === id ? item : entry)) : [...all, item]
	);
	startTimer(item);
	return id;
}

export function pauseToast(id: ToastId) {
	const timer = timers.get(id);
	if (!timer?.handle) return;
	clearTimeout(timer.handle);
	timers.set(id, { remaining: timer.remaining - (Date.now() - timer.startedAt), startedAt: Date.now() });
}

export function resumeToast(id: ToastId) {
	const timer = timers.get(id);
	const item = get(toasts).find((entry) => entry.id === id);
	if (!timer || timer.handle || !item || !Number.isFinite(timer.remaining)) return;
	startTimer(item, timer.remaining);
}

export function actionsOf(item: ToastItem): ToastAction[] {
	if (item.actions) return item.actions;
	const list: ToastAction[] = [];
	if (item.cancel) list.push({ ...item.cancel, quiet: true });
	if (item.action) list.push(item.action);
	return list;
}

export const toast = Object.assign(
	(title: ToastContent, options?: ToastOptions) => show('default', title, options),
	{
		success: (title: ToastContent, options?: ToastOptions) => show('success', title, options),
		error: (title: ToastContent, options?: ToastOptions) => show('error', title, options),
		info: (title: ToastContent, options?: ToastOptions) => show('info', title, options),
		warning: (title: ToastContent, options?: ToastOptions) => show('warning', title, options),
		dismiss: (id?: ToastId) => {
			if (id === undefined) {
				for (const item of get(toasts)) close(item.id, 'dismiss');
				return;
			}
			close(id, 'dismiss');
		}
	}
);
