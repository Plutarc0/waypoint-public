/**
 * Saving only on purpose (B28). Pure rules shared by the editor and the tests.
 */
import type { ProcessMap } from '$lib/types';

const clean = (s: unknown) => String(s ?? '').trim().replace(/\s+/g, ' ');
const labelOf = (n: { data?: Record<string, unknown> }) => clean(n.data?.label);

/**
 * Has a new, not yet saved map had its first real change? Counts: a different title
 * (not empty), description or owner; a step, lane, phase or arrow added, or a starting
 * one deleted; a starting card or role renamed. Moving, resizing, selecting, zooming,
 * switching view and turning the grid on or off do not count.
 */
export function isRealChange(start: ProcessMap, now: ProcessMap): boolean {
	const title = clean(now.title);
	if (title && title !== clean(start.title)) return true;
	if (clean(now.description) !== clean(start.description)) return true;
	if (clean(now.owner) !== clean(start.owner)) return true;
	if (now.edges.length !== start.edges.length) return true;
	const before = new Map(start.nodes.map((n) => [n.id, n]));
	if (now.nodes.length !== start.nodes.length) return true;
	for (const n of now.nodes) {
		const was = before.get(n.id);
		if (!was) return true; // added (and so another was deleted)
		if (labelOf(n) !== labelOf(was)) return true;
	}
	return false;
}

/**
 * Connecting a folder offers to copy the browser's maps into it. The worked example, never
 * really changed, is left out, so a new folder does not start with a file nobody made.
 */
export function mapsWorthCopying<T extends { title: string }>(maps: { summary: T; map: ProcessMap | null }[], sample: ProcessMap): T[] {
	return maps.filter((x) => x.map && isRealChange(sample, x.map)).map((x) => x.summary);
}

/** The question asked before copying: names the maps, at most five, then "and N more". */
export function copyQuestion(titles: string[], folder: string): string {
	const names = titles.map((t) => `• ${t || 'Untitled process'}`);
	const shown = names.length > 5 ? [...names.slice(0, 5), `• and ${names.length - 5} more`] : names;
	const what = titles.length === 1 ? 'this process' : `these ${titles.length} processes`;
	return `Copy ${what} from this browser into “${folder}”?\n\n${shown.join('\n')}\n\nMaps already in the folder are kept. The browser copies stay as a backup.`;
}

/** "Keep both" on import: the same map under a new id, with " (copy)" added to its title. */
export function asCopy(map: ProcessMap, id: string): ProcessMap {
	return { ...map, id, title: `${map.title || 'Untitled process'} (copy)` };
}

/** Byte-for-byte comparison, used to check an archived copy before removing the original. */
export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
	if (a.length !== b.length) return false;
	for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
	return true;
}

/** A free name in a folder: "x.waypoint.json", then "x (2).waypoint.json", "x (3)…" */
export function freeName(name: string, taken: (n: string) => boolean, ext = '.waypoint.json'): string {
	if (!taken(name)) return name;
	const base = name.toLowerCase().endsWith(ext) ? name.slice(0, -ext.length) : name;
	const tail = name.toLowerCase().endsWith(ext) ? name.slice(-ext.length) : '';
	for (let i = 2; ; i++) {
		const n = `${base} (${i})${tail}`;
		if (!taken(n)) return n;
	}
}

/** Archive: the copy was checked, but the original could not be removed, so the map is in both places. */
export class ArchiveLeftCopyError extends Error {
	/** copy: where the checked copy is; file and folder: the original still to delete */
	constructor(readonly copy: string, readonly file: string, readonly folder: string) {
		super('the original could not be removed');
		this.name = 'ArchiveLeftCopyError';
	}
}

/** The message after a failed archive: says whether a copy was left behind and what to delete (B28 fix-ups). */
export function archiveFailText(err: unknown, reason: string): string {
	return err instanceof ArchiveLeftCopyError
		? `The process could not be fully archived: it is still in the folder, and an identical copy is in ${err.copy}. To finish archiving, delete ${err.file} from ${err.folder} by hand.`
		: `The process could not be archived: ${reason}. Nothing was removed.`;
}

/**
 * Two files in the folder hold one map: neither is overwritten or removed (B28 fix-up 2, B36).
 * With the same name twice, one file is in the way that does not hold the map.
 */
export class TwoFilesError extends Error {
	readonly files: string[];
	constructor(readonly a: string, readonly b: string, ...more: string[]) {
		super(twoFilesText([a, b, ...more]));
		this.files = a === b ? [a] : [a, b, ...more];
		this.name = 'TwoFilesError';
	}
	/** From a list of at least two names */
	static of(files: string[]) {
		return new TwoFilesError(files[0], files[1] ?? files[0], ...files.slice(2));
	}
}

/** The message for files that hold one map; "Two files …" as agreed, the rare third file named too */
export function twoFilesText(files: string[]): string {
	if (files.length < 2 || files[0] === files[1]) return `A file called ${files[0]} is already in the folder and does not hold this map. Move it out of the folder.`;
	if (files.length === 2) return `Two files hold this map: ${files[0]} and ${files[1]}. Move one of them out of the folder.`;
	return `${files.length} files hold this map: ${files.slice(0, -1).join(', ')} and ${files[files.length - 1]}. Move all but one of them out of the folder.`;
}

/**
 * A map's content in one fixed form, whatever order its keys came in (a file read back, or the
 * map as the editor holds it). The save date is left out. Used to tell whether the one file left
 * after two held a map is the one Waypoint had open (B36).
 */
export function canonical(m: ProcessMap): string {
	const sorted = (v: unknown): unknown =>
		Array.isArray(v)
			? v.map(sorted)
			: v && typeof v === 'object'
				? Object.fromEntries(Object.keys(v as object).sort().filter((k) => (v as Record<string, unknown>)[k] !== undefined).map((k) => [k, sorted((v as Record<string, unknown>)[k])]))
				: v;
	const { id, title, description, owner, status, version, paths, grid, nodes, edges } = m;
	return JSON.stringify(sorted({ id, title, description, owner, status, version, paths: paths ?? null, grid: grid ?? null, nodes, edges }));
}

/** Thrown by a store when the open map's file is no longer where Waypoint saved it. */
export class MovedAwayError extends Error {
	constructor() {
		super('the file was moved or deleted outside Waypoint');
		this.name = 'MovedAwayError';
	}
}
