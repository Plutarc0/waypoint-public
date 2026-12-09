import type { ProcessMap, ProcessStatus, SavedPath } from '$lib/types';

/** Keeps only well-formed saved paths from a file. */
export function readPaths(raw: unknown): SavedPath[] | undefined {
	if (!Array.isArray(raw)) return undefined;
	const out = raw.filter(
		(p): p is SavedPath =>
			!!p && typeof p.id === 'string' && typeof p.name === 'string' && !!p.choices && typeof p.choices === 'object'
	);
	return out.length ? out : undefined;
}
import { uid } from '$lib/util';

export function toProcessJson(m: ProcessMap) {
	return JSON.stringify({ format: 'waypoint', ...m }, null, 2);
}

const STATUSES: ProcessStatus[] = ['draft', 'review', 'published'];

/**
 * Reads a Waypoint file. Keeps the file's id (B28), so importing a map that is already in the
 * library is noticed and the user chooses Replace, Keep both or Cancel; a file without an id
 * gets a new one.
 */
export function parseProcessJson(text: string): ProcessMap {
	let raw: Record<string, unknown>;
	try {
		raw = JSON.parse(text);
	} catch {
		throw new Error('the file is not valid JSON');
	}
	if (!raw || !Array.isArray(raw.nodes) || !Array.isArray(raw.edges)) {
		throw new Error('it is not a Waypoint process file');
	}
	const now = new Date().toISOString();
	return {
		schema: 1,
		id: typeof raw.id === 'string' && raw.id.trim() ? raw.id : uid('map-'),
		title: String(raw.title ?? 'Imported process'),
		description: String(raw.description ?? ''),
		owner: String(raw.owner ?? ''),
		status: STATUSES.includes(raw.status as ProcessStatus) ? (raw.status as ProcessStatus) : 'draft',
		version: Number(raw.version) || 1,
		createdAt: now,
		updatedAt: now,
		paths: readPaths(raw.paths),
		grid: raw.grid === true ? true : undefined,
		nodes: raw.nodes as ProcessMap['nodes'],
		edges: raw.edges as ProcessMap['edges']
	};
}
