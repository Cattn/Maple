import { get } from 'svelte/store';
import { accountRevision, friends, pendingRequests, SavedUser } from '#lib/store.ts';
import { UserManager } from './api/UserManager';

type PendingRefresh = {
	account: string;
	accountRev: number;
	promise: Promise<void>;
};

function createRefresher<T>(load: () => Promise<T | undefined>, apply: (value: T) => void) {
	let revision = 0;
	let pending: PendingRefresh | undefined;

	const invalidate = () => {
		revision++;
	};

	const refresh = (): Promise<void> => {
		const account = get(SavedUser)?.id;
		const accountRev = accountRevision;
		if (!account) return Promise.resolve();
		if (pending?.account === account && pending.accountRev === accountRev) {
			return pending.promise;
		}
		let promise!: Promise<void>;
		promise = (async () => {
			try {
				while (true) {
					const startRevision = revision;
					const value = await load();
					if (get(SavedUser)?.id !== account || accountRevision !== accountRev) return;
					if (startRevision !== revision) {
						if (!value) return;
						continue;
					}
					if (value) apply(value);
					return;
				}
			} finally {
				if (pending?.promise === promise) pending = undefined;
			}
		})();
		pending = { account, accountRev, promise };
		return promise;
	};

	return { invalidate, refresh };
}

const requestsRefresher = createRefresher(UserManager.getRequests, (requests) =>
	pendingRequests.set(requests)
);
const friendsRefresher = createRefresher(UserManager.getFriends, (list) => friends.set(list));

export const invalidateRequests = requestsRefresher.invalidate;
export const refreshRequests = requestsRefresher.refresh;
export const invalidateFriends = friendsRefresher.invalidate;
export const refreshFriends = friendsRefresher.refresh;
