export function sortItems<T>(items: T[], key: keyof T, descending: boolean): T[] {
	return [...items].sort((a, b) => {
		const left = a[key];
		const right = b[key];
		const order =
			typeof left === 'string' && typeof right === 'string'
				? left.localeCompare(right)
				: Number(left ?? 0) - Number(right ?? 0);
		return descending ? -order : order;
	});
}
