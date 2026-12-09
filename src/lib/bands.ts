/**
 * Canvas-first editing of roles and phases (B50): which add or move control the pointer is over.
 * Pure: map units in, a band out. The editor shows the matching ghost, pill or buttons
 * (CanvasBands.svelte) and does the change on a click.
 */
import { COL_W, colLeft } from './grid';
import { MIN_PHASE_W, PHASE_HEAD } from './util';

/** The role name strip on the left of every lane (LaneNode.svelte `.lane-head`) */
export const LANE_HEAD_W = 52;
/** Hover targets near a line, in screen pixels */
export const HIT_PX = 14;
/** Width of the "Add phase" band past the last phase: two columns (grid on), else 600 */
export const addPhaseWidth = (grid: boolean) => (grid ? 2 * COL_W : 600);

export type Band =
	| { kind: 'roleBelow' }
	/** Insert a role before lane `index` (0: above the first) */
	| { kind: 'roleAt'; index: number }
	| { kind: 'laneName'; id: string }
	| { kind: 'addPhase' }
	/** Split phase `id` on the column line at `x` */
	| { kind: 'split'; id: string; x: number }
	| { kind: 'phaseName'; id: string }
	/** No phases yet, grid on (B67): the strip above the first role, with faint ticks on the column lines */
	| { kind: 'firstStrip' }
	/** No phases yet, grid on: two phases split on the column line at `x` */
	| { kind: 'firstSplit'; x: number }
	/** No phases yet, grid on, past the last column: phase 1 over every column, phase 2 over two new ones */
	| { kind: 'firstAdd' }
	/** No phases yet, grid off: a hint asks to enable the Grid to add phases (B71) */
	| { kind: 'phaseHint' };

export interface BandFrame {
	lanes: { id: string; y: number; h: number; w: number }[];
	phases: { id: string; x: number; w: number }[];
	grid: boolean;
}

/** The column lines a map with no phases can be split on (B67): each leaves at least MIN_PHASE_W on both sides */
export function firstLines(width: number): number[] {
	const out: number[] = [];
	for (let c = 1; colLeft(c) < width; c++) if (colLeft(c) >= MIN_PHASE_W && width - colLeft(c) >= MIN_PHASE_W) out.push(colLeft(c));
	return out;
}

export const sameBand = (a: Band | null, b: Band | null) => JSON.stringify(a) === JSON.stringify(b);

/** The band under map point `p`; `tol` is HIT_PX in map units (HIT_PX / zoom) */
export function bandAt(p: { x: number; y: number }, f: BandFrame, tol: number): Band | null {
	const { lanes, phases } = f;
	const top = lanes.length ? lanes[0].y : 0;
	const bottom = lanes.length ? lanes[lanes.length - 1].y + lanes[lanes.length - 1].h : 0;
	// Role name strip: lines between roles first (they win over the name), then the name
	if (lanes.length && p.x >= 0 && p.x < LANE_HEAD_W && p.y >= top - tol && p.y < bottom + tol) {
		for (let i = 0; i < lanes.length; i++) if (Math.abs(p.y - lanes[i].y) < tol) return { kind: 'roleAt', index: i };
		if (Math.abs(p.y - bottom) < tol) return { kind: 'roleBelow' };
		const lane = lanes.find((l) => p.y >= l.y && p.y < l.y + l.h);
		if (lane) return { kind: 'laneName', id: lane.id };
	}
	// Under the last role: a dashed row across the map, half a role high (the empty canvas further down
	// stays a plain click that clears a selection or finishes a name)
	const width = Math.max(0, ...lanes.map((l) => l.w));
	if (lanes.length && p.y >= bottom && p.y < bottom + lanes[lanes.length - 1].h / 2 && p.x >= 0 && p.x < width) return { kind: 'roleBelow' };
	// No phases yet (B67): only the strip above the first role reacts, never a band across the map
	if (!phases.length && lanes.length && p.y >= top - PHASE_HEAD && p.y < top && p.x >= 0) {
		if (!f.grid) return p.x < width ? { kind: 'phaseHint' } : null;
		if (p.x >= width) return p.x < width + addPhaseWidth(true) ? { kind: 'firstAdd' } : null;
		for (const x of firstLines(width)) if (Math.abs(p.x - x) < tol) return { kind: 'firstSplit', x };
		return { kind: 'firstStrip' };
	}
	// Phase strip, above the lanes
	if (phases.length && p.y >= top - PHASE_HEAD && p.y < top) {
		const last = phases[phases.length - 1];
		const end = last.x + last.w;
		if (p.x >= end && p.x < end + addPhaseWidth(f.grid)) return { kind: 'addPhase' };
		if (f.grid) {
			for (const ph of phases) {
				for (let c = Math.ceil((ph.x - colLeft(0)) / COL_W); ; c++) {
					const x = colLeft(c);
					if (x >= ph.x + ph.w) break;
					if (x - ph.x >= MIN_PHASE_W && ph.x + ph.w - x >= MIN_PHASE_W && Math.abs(p.x - x) < tol) return { kind: 'split', id: ph.id, x };
				}
			}
		}
		const ph = phases.find((q) => p.x >= q.x && p.x < q.x + q.w);
		if (ph) return { kind: 'phaseName', id: ph.id };
	}
	return null;
}
