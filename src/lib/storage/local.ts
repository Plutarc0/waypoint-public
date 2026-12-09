import type { ProcessMap, ProcessSummary } from '$lib/types';
import { summary } from '$lib/util';
import type { ProcessStore } from './adapter';

const PREFIX = 'waypoint:map:';
const ARCHIVE = 'waypoint:archive:';

export class LocalStore implements ProcessStore {
	readonly kind = 'local' as const;
	readonly name = 'this browser';

	async list(): Promise<ProcessSummary[]> {
		const out: ProcessSummary[] = [];
		for (let i = 0; i < localStorage.length; i++) {
			const key = localStorage.key(i);
			if (!key?.startsWith(PREFIX)) continue;
			try {
				out.push(summary(JSON.parse(localStorage.getItem(key) ?? '') as ProcessMap));
			} catch {
				/* skip unreadable entries */
			}
		}
		return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
	}

	async get(id: string) {
		const raw = localStorage.getItem(PREFIX + id);
		return raw ? (JSON.parse(raw) as ProcessMap) : null;
	}

	async save(map: ProcessMap) {
		localStorage.setItem(PREFIX + map.id, JSON.stringify(map));
	}

	async remove(id: string) {
		localStorage.removeItem(PREFIX + id);
	}

	/** Archive (B28): copy under its own prefix, read it back, compare, then remove the original. */
	async archive(id: string) {
		const raw = localStorage.getItem(PREFIX + id);
		if (raw === null) throw new Error('the map is no longer in this browser');
		let key = ARCHIVE + id;
		for (let i = 2; localStorage.getItem(key) !== null; i++) key = `${ARCHIVE}${id}:${i}`;
		try {
			localStorage.setItem(key, raw);
		} catch (e) {
			localStorage.removeItem(key);
			throw e;
		}
		if (localStorage.getItem(key) !== raw) {
			localStorage.removeItem(key);
			throw new Error('the archived copy did not match the original, so the map was left where it is');
		}
		localStorage.removeItem(PREFIX + id);
		return 'the archive in this browser';
	}
}
