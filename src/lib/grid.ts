/**
 * Role and task grid (B24): capture a process the way people do on a whiteboard.
 * Lanes are the rows (the role cards); an invisible table of columns runs to the
 * right, and each card sits in one cell (one role, one column). With the grid on,
 * a step's number is its column, so a process is numbered before any arrow is drawn.
 *
 * Pure functions on nodes and edges, shared by the editor, the exporters, the map
 * check and the measure script. The grid is on for a map when `ProcessMeta.grid`
 * is true; new maps start with it on, existing maps keep it off until switched on.
 *
 * Columns are worked out from positions, never stored: a step is in the column
 * its horizontal centre falls in. Column c spans GRID_X0 + c * COL_W to the next
 * column; the first column starts just right of the lane names.
 */
import type { Edge, Node } from '@xyflow/svelte';
import type { StepData } from './types';
import { LANE_H, MIN_PHASE_W, laneAt, lanesOf, makeEdge, phasesOf, sizeOf, uid } from './util';
import { alternativesOf, backEdges, letter } from './graph';

/** Left edge of column 0: just right of the 52 px lane name strip */
export const GRID_X0 = 60;
/** Column width: the widest card (232 px in the infographic view) plus room for arrows */
export const COL_W = 280;

export const colLeft = (c: number) => GRID_X0 + c * COL_W;
export const colCentre = (c: number) => colLeft(c) + COL_W / 2;

const isStep = (n: Node) => n.type === 'step';
const centreX = (n: Node) => n.position.x + sizeOf(n).w / 2;
const centreY = (n: Node) => n.position.y + sizeOf(n).h / 2;

/** Fewest columns a lane shows with the grid on: the start's column and one for the next task (B49) */
export const MIN_COLUMNS = 2;

/**
 * A lane's width with the grid on (B49): exactly the columns that hold tasks, never fewer than
 * MIN_COLUMNS. Lanes shrink as well as grow; for "grow only" return Math.max(current, fit).
 */
export const laneWidthFor = (_current: number, fit: number) => fit;

/**
 * Lanes fit the task columns and the last phase ends where they end (B49). A last phase that
 * starts beyond them (no tasks yet) keeps its width, and the lanes reach it (syncFrame).
 */
export function fitGridFrame(list: Node[]): Node[] {
	const st = list.filter(isStep);
	if (!st.length) return list;
	const right = colLeft(Math.max(Math.max(...st.map(columnOf)) + 1, MIN_COLUMNS));
	const ps = phasesOf(list);
	const last = ps[ps.length - 1];
	return list.map((n) => {
		if (n === last && n.position.x + MIN_PHASE_W <= right && n.position.x + (n.width ?? 0) !== right) return { ...n, width: right - n.position.x };
		if (n.type === 'lane') {
			const w = laneWidthFor(n.width ?? 0, right);
			return w === n.width ? n : { ...n, width: w };
		}
		return n;
	});
}

/** The column a map position falls in (never below 0) */
export const columnAtX = (x: number) => Math.max(0, Math.floor((x - GRID_X0) / COL_W));

/** The column a step sits in, judged by its horizontal centre */
export const columnOf = (n: Node) => columnAtX(centreX(n));

/** Nearest column boundary to a map position, as a boundary index (0 = left edge of column 0) */
export const boundaryAtX = (x: number) => Math.max(0, Math.round((x - GRID_X0) / COL_W));

/** Top-left position that centres a step in a cell (a lane, or its own height when it has none) */
export function cellPosition(n: Node, col: number, lane: Node | null): { x: number; y: number } {
	const { w, h } = sizeOf(n);
	const y = lane ? lane.position.y + (lane.height ?? LANE_H) / 2 - h / 2 : n.position.y;
	return { x: Math.round(colCentre(col) - w / 2), y: Math.round(y) };
}

/** The step in a cell, if any (`except` is left out, e.g. the step being moved) */
export function occupant(nodes: Node[], col: number, laneId: string | null, except?: string): Node | null {
	const lanes = lanesOf(nodes);
	return (
		nodes.find(
			(n) => isStep(n) && n.id !== except && columnOf(n) === col && (laneAt(lanes, n)?.id ?? null) === laneId
		) ?? null
	);
}

/** Nearest free column in a lane, trying col, col + 1, col - 1, col + 2, ... */
export function nearestFreeColumn(nodes: Node[], col: number, laneId: string | null, except?: string): number {
	for (let d = 0; ; d++) {
		if (!occupant(nodes, col + d, laneId, except)) return col + d;
		if (d && col - d >= 0 && !occupant(nodes, col - d, laneId, except)) return col - d;
	}
}

/** Steps whose centres are this close, left to right, are lined up: they share a column when the grid is turned on */
export const ALIGNED = 60;

/**
 * Turning the grid on: every step goes to the column its centre is in, and the
 * middle of its lane, without changing its lane or phase. The left-to-right
 * order is kept: only steps lined up one above the other (see ALIGNED) end up
 * in one column, as they already looked simultaneous; a step further right
 * than another always gets a later column, even where maps were drawn with
 * steps closer than a column apart. Two steps that would share a cell, or a
 * column across a phase boundary, are kept apart by moving the later ones, and
 * everything to their right, along by a column. Phase boundaries move to column
 * boundaries; the first phase keeps its left edge.
 *
 * Arrows count too: within a lined-up group, a step that an arrow from another
 * step of the group leads to goes to a later column, so a step never shares a
 * number with the step before it. Loops back (graph.ts) are left out.
 */
export function snapToGrid(nodes: Node[], edges: Edge[] = []): Node[] {
	const { col, rightBoundary, lanes, phases } = gridLayout(nodes, edges);
	return nodes.map((n) => {
		if (isStep(n)) {
			const lane = laneAt(lanes, n);
			const pos = cellPosition(n, col.get(n.id)!, lane);
			return pos.x === n.position.x && pos.y === n.position.y ? n : { ...n, position: pos };
		}
		if (n.type === 'phase') {
			const i = phases.indexOf(n);
			const left = i === 0 ? n.position.x : colLeft(rightBoundary[i - 1]);
			const width = colLeft(rightBoundary[i]) - left;
			return left === n.position.x && width === n.width ? n : { ...n, position: { ...n.position, x: left }, width };
		}
		return n;
	});
}

/**
 * Turning the grid on: how many steps share a role at the same point (lined up,
 * in one lane, with no arrow between them to order them) and so would be spread
 * along the row, one column each. The editor asks before doing that.
 */
export function spreadAlongRow(nodes: Node[], edges: Edge[] = []): number {
	return gridLayout(nodes, edges).spread;
}

/** The columns snapToGrid gives every step, the phases' right boundaries, and how many steps get spread along a row */
function gridLayout(nodes: Node[], edges: Edge[]) {
	const back = backEdges(nodes, edges);
	const forward = edges.filter((e) => !back.has(e.id) && e.source !== e.target);
	const lanes = lanesOf(nodes);
	const phases = phasesOf(nodes);
	const steps = nodes.filter(isStep).sort((a, b) => centreX(a) - centreX(b) || centreY(a) - centreY(b));
	const phaseIndex = (n: Node) => {
		let i = 0;
		phases.forEach((p, j) => {
			if (centreX(n) >= p.position.x) i = j;
		});
		return i;
	};
	const laneKey = (n: Node) => laneAt(lanes, n)?.id ?? '';
	const col = new Map<string, number>();
	const rightBoundary: number[] = [];
	let spread = 0;
	let cursor = 0;
	let shift = 0;
	const groups = Math.max(1, phases.length);
	for (let p = 0; p < groups; p++) {
		const inPhase = steps.filter((s) => !phases.length || phaseIndex(s) === p);
		const phaseStart = cursor;
		// Steps lined up one above the other (centres within ALIGNED) share a column;
		// any other step comes after them, so the left-to-right order never changes
		const clusters: Node[][] = [];
		for (const s of inPhase) {
			const last = clusters[clusters.length - 1];
			if (last && centreX(s) - centreX(last[0]) <= ALIGNED) last.push(s);
			else clusters.push([s]);
		}
		for (const cluster of clusters) {
			const d = columnOf(cluster[0]);
			const start = Math.max(d + shift, cursor);
			// Step within the group: one more than the latest step of the group with an arrow into it
			const ids = new Set(cluster.map((s) => s.id));
			const inner = forward.filter((e) => ids.has(e.source) && ids.has(e.target));
			const level = new Map(cluster.map((s) => [s.id, 0]));
			for (let pass = 0; pass < cluster.length; pass++) {
				let changed = false;
				for (const e of inner) {
					const l = Math.min(level.get(e.source)! + 1, cluster.length - 1);
					if (l > level.get(e.target)!) {
						level.set(e.target, l);
						changed = true;
					}
				}
				if (!changed) break;
			}
			// Each level takes as many columns as it has steps in one lane
			let width = 0;
			const levels = [...new Set(level.values())].sort((a, b) => a - b);
			for (const lv of levels) {
				const used = new Map<string, number>();
				for (const s of cluster.filter((x) => level.get(x.id) === lv)) {
					const k = laneKey(s);
					const i = used.get(k) ?? 0;
					used.set(k, i + 1);
					col.set(s.id, start + width + i);
				}
				width += Math.max(...used.values());
				for (const n of used.values()) if (n > 1) spread += n;
			}
			cursor = start + width;
			shift = cursor - 1 - d;
		}
		if (phases.length) {
			const ph = phases[p];
			const right = boundaryAtX(ph.position.x + (ph.width ?? 0));
			const b = Math.max(right + shift, cursor, phaseStart + 1);
			shift = b - right;
			cursor = b;
			rightBoundary.push(b);
		}
	}
	return { col, rightBoundary, lanes, phases, spread };
}

/**
 * Numbers from columns: a step's number is the order of its column among the
 * columns that hold numbered steps (no gaps). Steps in one column share the
 * number: they happen at the same time. Steps in a column that are alternatives
 * (different answers of one decision, see graph.ts) get letters, top to bottom
 * (9a, 9b); the others keep the plain number.
 */
export function gridNumbers(nodes: Node[], edges: Edge[], numbered: (n: Node) => boolean): Record<string, string> {
	const steps = nodes.filter((n) => isStep(n) && numbered(n));
	const byCol = new Map<number, Node[]>();
	for (const s of steps) byCol.set(columnOf(s), [...(byCol.get(columnOf(s)) ?? []), s]);
	const alternatives = alternativesOf(nodes, edges);
	const out: Record<string, string> = {};
	[...byCol.keys()]
		.sort((a, b) => a - b)
		.forEach((c, i) => {
			const inCol = byCol.get(c)!.sort((a, b) => centreY(a) - centreY(b));
			const lettered = inCol.filter((s) => inCol.some((o) => o !== s && alternatives(s.id, o.id)));
			for (const s of inCol) {
				const j = lettered.indexOf(s);
				out[s.id] = j < 0 ? `${i + 1}` : `${i + 1}${letter(j)}`;
			}
		});
	return out;
}

/**
 * "Link in order": arrows from each column that holds cards to the next one, as
 * a starting point to correct. Within a role, a card links to the card in the
 * same role in the next column; where a column has one card, it links to every
 * card in the next column (a split), and every card links into a next column
 * with one card (a merge). Documents are outputs and are left out. Arrows that
 * already exist are not added twice. Returns only the new arrows.
 */
export function linkInOrder(nodes: Node[], edges: Edge[]): Edge[] {
	const lanes = lanesOf(nodes);
	const steps = nodes.filter((n) => isStep(n) && (n.data as StepData).kind !== 'document');
	const byCol = new Map<number, Node[]>();
	for (const s of steps) byCol.set(columnOf(s), [...(byCol.get(columnOf(s)) ?? []), s]);
	const cols = [...byCol.keys()].sort((a, b) => a - b);
	const has = new Set(edges.map((e) => `${e.source}>${e.target}`));
	const added: Edge[] = [];
	const link = (a: Node, b: Node) => {
		const k = `${a.id}>${b.id}`;
		if (has.has(k)) return;
		has.add(k);
		added.push(makeEdge(uid('e-'), a.id, 'r', b.id, 'l'));
	};
	for (let i = 0; i + 1 < cols.length; i++) {
		const from = byCol.get(cols[i])!.sort((a, b) => centreY(a) - centreY(b));
		const to = byCol.get(cols[i + 1])!.sort((a, b) => centreY(a) - centreY(b));
		for (const a of from) {
			const lane = laneAt(lanes, a);
			if (to.length === 1) link(a, to[0]);
			else if (from.length === 1) for (const b of to) link(a, b);
			else {
				const same = lane ? to.find((b) => laneAt(lanes, b)?.id === lane.id) : undefined;
				if (same) link(a, same);
			}
		}
	}
	return added;
}

/**
 * "Insert column": every step in column `col` or to its right moves along by one
 * column. A phase that starts at or right of the column moves too; the phase the
 * column is in grows by one column.
 */
export function insertColumn(nodes: Node[], col: number): Node[] {
	const at = colLeft(col);
	return nodes.map((n) => {
		if (isStep(n)) return columnOf(n) >= col ? { ...n, position: { ...n.position, x: n.position.x + COL_W } } : n;
		if (n.type === 'phase') {
			const right = n.position.x + (n.width ?? 0);
			if (n.position.x >= at - 1) return { ...n, position: { ...n.position, x: n.position.x + COL_W } };
			if (right > at + 1) return { ...n, width: (n.width ?? 0) + COL_W };
		}
		return n;
	});
}

/** Columns between the first and the last card that hold no card */
export function emptyColumns(nodes: Node[]): number[] {
	const used = new Set(nodes.filter(isStep).map(columnOf));
	if (!used.size) return [];
	const last = Math.max(...used);
	const out: number[] = [];
	for (let c = Math.min(...used); c < last; c++) if (!used.has(c)) out.push(c);
	return out;
}

/**
 * Removes an empty column: everything to its right moves back by one column.
 * Returns null when the column holds a card, or when the phase it is in would
 * become narrower than a phase may be.
 */
export function removeColumn(nodes: Node[], col: number): Node[] | null {
	if (nodes.some((n) => isStep(n) && columnOf(n) === col)) return null;
	const left = colLeft(col);
	const right = colLeft(col + 1);
	const phases = phasesOf(nodes);
	const inside = phases.find((p) => p.position.x < right - 1 && p.position.x + (p.width ?? 0) > left + 1);
	if (inside && (inside.width ?? 0) - COL_W < MIN_PHASE_W) return null;
	return nodes.map((n) => {
		if (isStep(n)) return columnOf(n) > col ? { ...n, position: { ...n.position, x: n.position.x - COL_W } } : n;
		if (n.type === 'phase') {
			if (n === inside) return { ...n, width: (n.width ?? 0) - COL_W };
			if (n.position.x >= right - 1) return { ...n, position: { ...n.position, x: n.position.x - COL_W } };
		}
		return n;
	});
}

/** Removes every empty column between the first and last card that can go; returns the new nodes and how many went */
export function removeEmptyColumns(nodes: Node[]): { nodes: Node[]; removed: number } {
	let out = nodes;
	let removed = 0;
	// Right to left, so the columns still to remove keep their index
	for (const c of emptyColumns(nodes).reverse()) {
		const next = removeColumn(out, c);
		if (next) {
			out = next;
			removed++;
		}
	}
	return { nodes: out, removed };
}

/** Arrows from a later column to an earlier one: a loop back, or a card in the wrong column */
export function backwardArrows(nodes: Node[], edges: Edge[]): Edge[] {
	const byId = new Map(nodes.filter(isStep).map((s) => [s.id, s]));
	return edges.filter((e) => {
		const a = byId.get(e.source);
		const b = byId.get(e.target);
		return !!a && !!b && columnOf(b) < columnOf(a);
	});
}

/**
 * Arrows between two steps in the same column: the steps share a number ("at the
 * same time") although one follows the other. Only steps that `numbered` accepts count.
 */
export function sameColumnArrows(nodes: Node[], edges: Edge[], numbered: (n: Node) => boolean): Edge[] {
	const byId = new Map(nodes.filter((n) => isStep(n) && numbered(n)).map((s) => [s.id, s]));
	return edges.filter((e) => {
		const a = byId.get(e.source);
		const b = byId.get(e.target);
		return !!a && !!b && a !== b && columnOf(a) === columnOf(b);
	});
}

/** Nearest phase boundary on a column boundary, for dragging phase boundaries with the grid on */
export const snapToColumnBoundary = (x: number) => colLeft(boundaryAtX(x));

/**
 * Moves a phase one place left (-1) or right (1) (B27): its block of columns, with every card in
 * it, swaps places with the neighbouring phase's block. Cards keep their roles and arrows stay on
 * their cards; letters follow the new order and numbers follow the columns. Null when there is no
 * neighbour on that side.
 */
export function movePhase(nodes: Node[], phaseId: string, dir: -1 | 1): Node[] | null {
	const phases = phasesOf(nodes);
	const i = phases.findIndex((p) => p.id === phaseId);
	const j = i + dir;
	if (i < 0 || j < 0 || j >= phases.length) return null;
	// a is the left block, b the right one
	const [a, b] = dir === 1 ? [phases[i], phases[j]] : [phases[j], phases[i]];
	const ax = a.position.x;
	const aw = a.width ?? 0;
	const bx = b.position.x;
	const bw = b.width ?? 0;
	const inA = (x: number) => x >= ax && x < ax + aw;
	const inB = (x: number) => x >= bx && x < bx + bw;
	return nodes.map((n) => {
		if (n.id === a.id) return { ...n, position: { ...n.position, x: ax + bw } };
		if (n.id === b.id) return { ...n, position: { ...n.position, x: ax } };
		if (!isStep(n)) return n;
		const cx = centreX(n);
		if (inA(cx)) return { ...n, position: { ...n.position, x: n.position.x + bw } };
		if (inB(cx)) return { ...n, position: { ...n.position, x: n.position.x - (bx - ax) } };
		return n;
	});
}
