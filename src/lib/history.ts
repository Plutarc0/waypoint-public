/**
 * Undo and redo for a process map. Each committed change is one snapshot of the
 * map's content (steps, arrows, lanes, phases and the title, description, owner,
 * saved paths and the role and task grid switch). Publishing state, dates and on-screen details such as the
 * selection are not part of it.
 */
import type { Edge, Node } from '@xyflow/svelte';
import type { ProcessMeta, SavedPath } from './types';

export const HISTORY_LIMIT = 100;

export interface MapSnapshot {
	meta: { title: string; description: string; owner: string; paths: SavedPath[] | null; grid?: boolean };
	nodes: Node[];
	edges: Edge[];
}

/** Fields Svelte Flow sets while you work; they are not part of the map */
const NODE_TRANSIENT = ['selected', 'dragging', 'measured', 'resizing'];
const EDGE_TRANSIENT = ['selected'];

const without = (o: object, keys: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k)));

/** The map's content as a string: cheap to compare and safe from later changes. */
export function snapshotOf(meta: Pick<ProcessMeta, 'title' | 'description' | 'owner' | 'paths' | 'grid'>, nodes: Node[], edges: Edge[]): string {
	const snap: MapSnapshot = {
		// The grid switch only when on, so maps without it keep their snapshots as before
		meta: { title: meta.title, description: meta.description, owner: meta.owner, paths: meta.paths ?? null, ...(meta.grid ? { grid: true } : {}) },
		nodes: nodes.map((n) => without(n, NODE_TRANSIENT) as Node),
		edges: edges.map((e) => without(e, EDGE_TRANSIENT) as Edge)
	};
	return JSON.stringify(snap);
}

export const readSnapshot = (s: string): MapSnapshot => JSON.parse(s);

/**
 * Nodes from a snapshot, keeping the size each shape was measured at on screen
 * (Svelte Flow re-measures if it changed) and the selection of shapes that still exist.
 */
export function restoreNodes(saved: Node[], current: Node[]): Node[] {
	const now = new Map(current.map((n) => [n.id, n]));
	return saved.map((n) => {
		const c = now.get(n.id);
		if (!c) return n;
		return { ...n, ...(c.measured ? { measured: c.measured } : {}), ...(c.selected ? { selected: true } : {}) };
	});
}

export function restoreEdges(saved: Edge[], current: Edge[]): Edge[] {
	const selected = new Set(current.filter((e) => e.selected).map((e) => e.id));
	return saved.map((e) => (selected.has(e.id) ? { ...e, selected: true } : e));
}

/** A list of snapshots with a position in it. */
export class History {
	private past: string[] = [];
	private future: string[] = [];
	private present: string;

	constructor(
		initial = '',
		private limit = HISTORY_LIMIT
	) {
		this.present = initial;
	}

	get canUndo() {
		return this.past.length > 0;
	}
	get canRedo() {
		return this.future.length > 0;
	}
	get current() {
		return this.present;
	}
	/** Number of steps you can undo */
	get depth() {
		return this.past.length;
	}

	/** Starts again from this state, e.g. when another map is opened. */
	reset(initial: string) {
		this.past = [];
		this.future = [];
		this.present = initial;
	}

	/** Adds a state. Returns false when nothing changed. A new change clears redo. */
	record(next: string): boolean {
		if (next === this.present) return false;
		this.past.push(this.present);
		if (this.past.length > this.limit) this.past.shift();
		this.present = next;
		this.future = [];
		return true;
	}

	undo(): string | null {
		const prev = this.past.pop();
		if (prev === undefined) return null;
		this.future.push(this.present);
		this.present = prev;
		return prev;
	}

	redo(): string | null {
		const next = this.future.pop();
		if (next === undefined) return null;
		this.past.push(this.present);
		this.present = next;
		return next;
	}
}

/**
 * Decides when a change becomes a history entry, so one gesture is one undo step:
 * straight away for a click or key; when the pointer is released for a drag;
 * after a pause in typing, or when the field loses focus, for typing.
 */
export class Recorder {
	private pointer = false;
	private typing = false;
	private dirty = false;
	private held = false;
	private timer: ReturnType<typeof setTimeout> | undefined;

	constructor(
		private commit: () => void,
		private typingPause = 800
	) {}

	/**
	 * A card was just added with its name box open: the add and the name typed
	 * into it become one step, recorded when the box closes (or the next press).
	 */
	hold() {
		this.held = true;
	}

	/** Call whenever the map may have changed. */
	changed() {
		this.dirty = true;
		if (this.pointer || this.held) return;
		clearTimeout(this.timer);
		if (this.typing) this.timer = setTimeout(() => this.settle(), this.typingPause);
		else this.settle();
	}

	pointerDown() {
		this.pointer = true;
		this.typing = false;
		this.held = false;
	}

	/** Waits one turn so changes made as the gesture ends (drop, snap, tidy-up) join it. */
	pointerUp() {
		if (!this.pointer) return;
		setTimeout(() => {
			this.pointer = false;
			if (!this.held) this.settle();
		}, 0);
	}

	/** Typing in a field: changes wait for a pause. */
	input() {
		this.typing = true;
	}

	focusOut() {
		this.typing = false;
		this.held = false;
		this.settle();
	}

	/** Commits anything waiting, e.g. before an undo. */
	settle() {
		clearTimeout(this.timer);
		this.held = false;
		if (!this.dirty) return;
		this.dirty = false;
		this.typing = false;
		this.commit();
	}

	/** Drops anything waiting, e.g. when another map is opened. */
	cancel() {
		clearTimeout(this.timer);
		this.dirty = false;
		this.typing = false;
		this.pointer = false;
		this.held = false;
	}
}
