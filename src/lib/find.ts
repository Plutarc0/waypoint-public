/**
 * Find step (B14b): matches a typed step number or part of a step name. Numbers and names only,
 * not descriptions or roles. Best first: the exact number ("9a"), then the lettered alternatives
 * of a plain number ("9" finds 9a and 9b), then names that start with the text, then names with a
 * word that starts with it, then names that contain it; ties in flow order.
 */
import { labelRank } from '$lib/graph';

export interface FindItem {
	id: string;
	number?: string;
	label: string;
}

export function findSteps(items: FindItem[], query: string, max = 8): FindItem[] {
	const q = query.trim().toLowerCase().replace(/\s+/g, ' ');
	if (!q) return [];
	const scored: { it: FindItem; score: number }[] = [];
	for (const it of items) {
		const num = (it.number ?? '').toLowerCase();
		const name = it.label.trim().toLowerCase().replace(/\s+/g, ' ');
		let score = -1;
		if (num && num === q) score = 0;
		else if (num && /^\d+$/.test(q) && new RegExp(`^${q}[a-z]+$`).test(num)) score = 1;
		else if (name.startsWith(q)) score = 2;
		else if (name.split(/[\s/(-]+/).some((w) => w.startsWith(q))) score = 3;
		else if (name.includes(q)) score = 4;
		if (score >= 0) scored.push({ it, score });
	}
	const rank = (it: FindItem) => (it.number ? labelRank(it.number) : Infinity);
	return scored
		.sort((a, b) => a.score - b.score || rank(a.it) - rank(b.it) || a.it.label.localeCompare(b.it.label))
		.slice(0, max)
		.map((s) => s.it);
}
