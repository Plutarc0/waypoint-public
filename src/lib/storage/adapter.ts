import type { ProcessMap, ProcessSummary } from '$lib/types';

/**
 * Every storage back end implements this. The editor only talks to this
 * interface, so adding Azure SQL, Cosmos DB or Dataverse later means writing
 * one new class, not touching the UI.
 */
export interface ProcessStore {
	readonly kind: 'local' | 'sharepoint' | 'folder';
	/** Shown to users after "Saved to", e.g. "this browser" */
	readonly name: string;
	list(): Promise<ProcessSummary[]>;
	get(id: string): Promise<ProcessMap | null>;
	/**
	 * Saves a map. A store that keeps files (folder) writes only over the file that holds this
	 * map's id; if there is none it throws MovedAwayError (from $lib/newmap), unless `create` is
	 * set. Only a new map's first save, an import, "Keep both" and "Save it again" set it (B28).
	 */
	save(map: ProcessMap, opts?: { create?: boolean }): Promise<void>;
	remove(id: string): Promise<void>;
	/**
	 * Moves a map out of the list (B28): copies it, reads the copy back and compares it, and only
	 * then removes the original. Returns where the copy is. Not every store has it.
	 */
	archive?(id: string): Promise<string>;
}
