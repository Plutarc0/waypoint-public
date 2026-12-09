/**
 * Stores each process map as a `.waypoint.json` file in a folder the user picks,
 * using the browser's File System Access API (Edge and Chrome).
 *
 * Point it at a OneDrive or SharePoint-synced folder and the maps sync like any
 * other document. If two people edit the same map at the same time, the last
 * save wins.
 */
import type { ProcessMap, ProcessSummary, ProcessStatus } from '$lib/types';
import { slug } from '$lib/util';
import { readPaths, toProcessJson } from '$lib/export/json';
import type { ProcessStore } from './adapter';
import { ArchiveLeftCopyError, MovedAwayError, TwoFilesError, freeName, sameBytes } from '$lib/newmap';

const EXT = '.waypoint.json';
const EXPORTS = 'Exports';
const ARCHIVE = 'Archive';
const STATUSES: ProcessStatus[] = ['draft', 'review', 'published'];

export const folderSupported = () =>
	typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function';

export class FolderStore implements ProcessStore {
	readonly kind = 'folder' as const;
	/** Map id to file name, filled by list() */
	private files = new Map<string, string>();
	/** Map id to every file holding it, for ids that more than one file holds (B36), filled by list() */
	private dupes = new Map<string, string[]>();

	constructor(readonly dir: FileSystemDirectoryHandle) {}

	get name() {
		return `the “${this.dir.name}” folder`;
	}

	private async read(name: string): Promise<ProcessMap | null> {
		try {
			const file = await (await this.dir.getFileHandle(name)).getFile();
			const raw = JSON.parse(await file.text());
			if (!raw || typeof raw.id !== 'string' || !Array.isArray(raw.nodes) || !Array.isArray(raw.edges)) {
				return null;
			}
			return {
				schema: 1,
				id: raw.id,
				title: String(raw.title ?? 'Untitled process'),
				description: String(raw.description ?? ''),
				owner: String(raw.owner ?? ''),
				status: STATUSES.includes(raw.status) ? raw.status : 'draft',
				version: Number(raw.version) || 1,
				createdAt: String(raw.createdAt ?? new Date(file.lastModified).toISOString()),
				updatedAt: String(raw.updatedAt ?? new Date(file.lastModified).toISOString()),
				paths: readPaths(raw.paths),
				grid: raw.grid === true ? true : undefined,
				nodes: raw.nodes,
				edges: raw.edges
			};
		} catch {
			return null; // not a Waypoint file, or still syncing
		}
	}

	async list(): Promise<ProcessSummary[]> {
		// Built aside and swapped in at the end, so a save during the read never sees half a list (B36)
		const files = new Map<string, string>();
		const dupes = new Map<string, string[]>();
		const out: ProcessSummary[] = [];
		const holders = new Map<string, string[]>();
		for await (const entry of this.dir.values()) {
			if (entry.kind !== 'file' || !entry.name.toLowerCase().endsWith(EXT)) continue;
			const m = await this.read(entry.name);
			if (!m) continue;
			holders.set(m.id, [...(holders.get(m.id) ?? []), entry.name]);
			if (files.has(m.id)) continue;
			files.set(m.id, entry.name);
			out.push({
				id: m.id,
				title: m.title,
				status: m.status,
				version: m.version,
				owner: m.owner,
				updatedAt: m.updatedAt
			});
		}
		for (const [id, names] of holders) if (names.length > 1) dupes.set(id, names.sort());
		this.files = files;
		this.dupes = dupes;
		return out.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
	}

	/** Ids that more than one file held at the last list() (B36): the process list marks them */
	twoFileIds(): string[] {
		return [...this.dupes.keys()];
	}

	/**
	 * Every file that held this map's id at the last list() (B36). More than one means Waypoint
	 * cannot tell which is the map's file, so it writes neither and says so.
	 */
	holders(id: string): string[] {
		return this.dupes.get(id) ?? (this.files.has(id) ? [this.files.get(id)!] : []);
	}

	async get(id: string) {
		if (!this.files.has(id)) await this.list();
		// Two files with this id: opening one of them by chance would make the next edit go there (B36)
		const dupes = this.dupes.get(id);
		if (dupes) throw TwoFilesError.of(dupes);
		const name = this.files.get(id);
		return name ? this.read(name) : null;
	}

	/**
	 * The file in the folder that holds this map's id, looked up on disk rather than trusted from
	 * the cache: the cached name if that file is still there and still has the id, otherwise any
	 * file with the id (renamed in File Explorer), otherwise null.
	 */
	private async locate(id: string): Promise<string | null> {
		const cached = this.files.get(id);
		// The last list() saw more than one file with this id: look again rather than trust the cache (B36)
		if (cached && !this.dupes.has(id) && (await hasFile(this.dir, cached)) && (await this.read(cached))?.id === id) return cached;
		this.files.delete(id);
		const found: string[] = [];
		for await (const entry of this.dir.values()) {
			if (entry.kind !== 'file' || !entry.name.toLowerCase().endsWith(EXT)) continue;
			if ((await this.read(entry.name))?.id === id) found.push(entry.name);
		}
		// More than one file holds the map: write neither, and say which (B36)
		if (found.length > 1) {
			found.sort();
			this.dupes.set(id, found);
			this.files.set(id, found[0]);
			throw TwoFilesError.of(found);
		}
		this.dupes.delete(id);
		if (!found.length) return null;
		this.files.set(id, found[0]);
		return found[0];
	}

	async save(map: ProcessMap, opts: { create?: boolean } = {}) {
		const name = `${slug(map.title)}.${map.id}${EXT}`;
		// Write only over the file that has this id. Without one, only a new map, an import,
		// "Keep both" or "Save it again" may create a file; anything else was moved away (B28)
		const old = await this.locate(map.id);
		if (!old && !opts.create) throw new MovedAwayError();
		// Names that differ only in letter case are one file on Windows: write into it, remove nothing
		if (old && old.toLowerCase() === name.toLowerCase()) {
			await writeFile(this.dir, old, toProcessJson(map));
			this.files.set(map.id, old);
			return;
		}
		// Never overwrite a file that was not located as this map's (B28 fix-up 2). If that file holds
		// this map too, two files hold it (B36: the editor keeps saying so until one is moved out)
		if (await hasFile(this.dir, name)) {
			const there = old ? await this.read(name) : null;
			if (old && there?.id === map.id) this.dupes.set(map.id, [old, name]);
			throw new TwoFilesError(old && there?.id === map.id ? old : name, name);
		}
		await writeFile(this.dir, name, toProcessJson(map));
		this.files.set(map.id, name);
		// The title changed, so the file name did too: remove the old file
		if (old) await this.dir.removeEntry(old).catch(() => {});
	}

	/** Archive (B28): copy into "Archive", read the copy back, compare byte for byte, then remove the original. */
	async archive(id: string) {
		if (!this.files.has(id)) await this.list();
		// Archiving one of two files by chance would leave the other in the list (B36)
		const dupes = this.dupes.get(id);
		if (dupes) throw TwoFilesError.of(dupes);
		const name = this.files.get(id);
		if (!name) throw new Error('the file is no longer in the folder');
		const original = new Uint8Array(await (await (await this.dir.getFileHandle(name)).getFile()).arrayBuffer());
		const sub = await this.dir.getDirectoryHandle(ARCHIVE, { create: true });
		const taken = new Set<string>();
		for await (const e of sub.values()) taken.add(e.name.toLowerCase());
		const target = freeName(name, (n) => taken.has(n.toLowerCase()));
		await writeFile(sub, target, new Blob([original]));
		let same = false;
		try {
			same = sameBytes(new Uint8Array(await (await (await sub.getFileHandle(target)).getFile()).arrayBuffer()), original);
		} catch {
			same = false;
		}
		if (!same) {
			// Only the copy just written is removed; the original stays where it is
			await sub.removeEntry(target).catch(() => {});
			throw new Error('the copy in the Archive folder did not match the original, so the map was left where it is');
		}
		try {
			await this.dir.removeEntry(name);
		} catch {
			// The checked copy stays: say so, as the map is now in both places
			throw new ArchiveLeftCopyError(`${this.dir.name}/${ARCHIVE}/${target}`, name, this.dir.name);
		}
		this.files.delete(id);
		return `${this.dir.name}/${ARCHIVE}/${target}`;
	}

	async remove(id: string) {
		if (!this.files.has(id)) await this.list();
		const dupes = this.dupes.get(id);
		if (dupes) throw TwoFilesError.of(dupes);
		const name = this.files.get(id);
		if (!name) return;
		await this.dir.removeEntry(name);
		this.files.delete(id);
	}

	/** Saves an exported file (SVG, PNG, HTML) into an "Exports" subfolder. */
	async saveExport(name: string, data: string | Blob) {
		const sub = await this.dir.getDirectoryHandle(EXPORTS, { create: true });
		await writeFile(sub, name, data);
		return `${this.dir.name}/${EXPORTS}/${name}`;
	}
}

async function hasFile(dir: FileSystemDirectoryHandle, name: string) {
	try {
		await dir.getFileHandle(name);
		return true;
	} catch (e) {
		if (e instanceof DOMException && (e.name === 'NotFoundError' || e.name === 'TypeMismatchError')) return false;
		throw e;
	}
}

async function writeFile(dir: FileSystemDirectoryHandle, name: string, data: string | Blob) {
	const handle = await dir.getFileHandle(name, { create: true });
	const w = await handle.createWritable();
	try {
		await w.write(data);
	} finally {
		await w.close();
	}
}

// Remembering the folder between visits -------------------------------------
// Folder handles can be kept in IndexedDB (not localStorage).

const DB = 'waypoint';
const STORE = 'handles';
const KEY = 'folder';

function db(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const req = indexedDB.open(DB, 1);
		req.onupgradeneeded = () => req.result.createObjectStore(STORE);
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error);
	});
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
	const d = await db();
	try {
		return await new Promise<T>((resolve, reject) => {
			const req = run(d.transaction(STORE, mode).objectStore(STORE));
			req.onsuccess = () => resolve(req.result);
			req.onerror = () => reject(req.error);
		});
	} finally {
		d.close();
	}
}

export async function rememberedFolder(): Promise<FileSystemDirectoryHandle | null> {
	try {
		return ((await tx('readonly', (s) => s.get(KEY))) as FileSystemDirectoryHandle) ?? null;
	} catch {
		return null;
	}
}

export async function rememberFolder(handle: FileSystemDirectoryHandle) {
	await tx('readwrite', (s) => s.put(handle, KEY));
}

export async function forgetFolder() {
	await tx('readwrite', (s) => s.delete(KEY)).catch(() => {});
}

export async function pickFolder(): Promise<FileSystemDirectoryHandle | null> {
	if (!window.showDirectoryPicker) return null;
	try {
		return await window.showDirectoryPicker({ id: 'waypoint', mode: 'readwrite' });
	} catch (e) {
		if (e instanceof DOMException && e.name === 'AbortError') return null; // user cancelled
		throw e;
	}
}
