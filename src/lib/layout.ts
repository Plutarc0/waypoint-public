/**
 * "Tidy up" (B13): lays a map out again without changing what it says. Every step keeps
 * its lane and its phase; only positions, lane heights and phase boundaries change.
 *
 * - Columns come from the flow order (`ranks()`, B03): a step's column is one more than the
 *   furthest step leading to it (back edges ignored), so steps that can happen side by side
 *   share a column. Columns are counted per phase, so each phase is as wide as its own
 *   columns need and the phases follow one another without gaps.
 * - Rows come from lanes. Steps of one lane in one column are stacked; their order is
 *   chosen to keep arrows inside the lane straight (a few sweeps of the barycentre rule),
 *   which is where crossings come from.
 * - Spacing is even: one column width for the whole map, one row height per lane. Lanes and
 *   phases shrink or grow to fit, but never so far that a name that fitted is cut.
 *
 * Pure: no editor state. The editor loads this module only when Tidy is pressed and applies
 * the result in one change, so one Ctrl+Z puts everything back. ELK.js was pre-approved for
 * this item and not needed: the map's own model (lanes, phases, flow order) already fixes
 * most of the layout, and what is left is small enough to do here.
 */
import type { Edge, Node } from '@xyflow/svelte';
import type { LaneData, PhaseData, StepData } from './types';
import { LANE_H, LANE_W, MIN_PHASE_W, laneAt, lanesOf, phaseAt, phasesOf, sizeOf } from './util';
import { backEdges, ranks } from './graph';
import { COL_W, GRID_X0 } from './grid';
import { INFO_SIZE, LABEL_BELOW } from './infographic';
import { isCut, laneNameLines, phaseNameLines, stepNameLines } from './export/arrows';

/** Room between columns for arrows, on top of the widest shape */
const COL_GAP = 48;
/** Room above and below the stacked steps inside a lane, and between rows */
const LANE_PAD = 24;
const ROW_GAP = 40;
/** Distance from the lanes to steps that sit above or below all lanes */
const OUTSIDE_GAP = 40;

interface Item {
	n: Node;
	/** Size on screen (top-left position plus half of it is the centre) */
	cw: number;
	ch: number;
	/** Size of the shape in the pictures, and the room its name takes underneath */
	w: number;
	h: number;
	below: number;
	lane: string;
	block: string;
	layer: number;
	col: number;
	/** Row inside the lane, 0 at the top */
	row: number;
}

const centreY = (it: Item) => it.n.position.y + it.ch / 2;

/** The smallest size from `base` up that keeps a name whole, if it was whole at `was` */
function fitName(base: number, was: number, cut: (size: number) => boolean): number {
	if (cut(was)) return base;
	let size = base;
	while (size < was && cut(size)) size = Math.min(was, size + 20);
	return size;
}

/**
 * Puts `k` items, already in order, on distinct rows 0..rows-1 as close as possible to the rows
 * they want (`want`, fractional), keeping their order.
 */
function slots(want: number[], rows: number): number[] {
	const k = want.length;
	const s = want.map((v) => Math.max(0, Math.min(rows - 1, Math.round(v))));
	for (let i = 1; i < k; i++) s[i] = Math.max(s[i], s[i - 1] + 1);
	for (let i = k - 1; i >= 0; i--) s[i] = Math.min(s[i], rows - k + i, i < k - 1 ? s[i + 1] - 1 : rows - 1);
	return s;
}

export function tidyLayout(nodes: Node[], edges: Edge[]): Node[] {
	const stepNodes = nodes.filter((n) => n.type === 'step');
	if (!stepNodes.length) return nodes;
	const lanes = lanesOf(nodes);
	const phases = phasesOf(nodes);

	// Where each step belongs now: lane (or above / below all lanes) and phase (or before / after)
	const items = new Map<string, Item>();
	for (const n of stepNodes) {
		const d = n.data as StepData;
		const { w: cw, h: ch } = sizeOf(n);
		const info = INFO_SIZE[d.kind] ?? INFO_SIZE.task;
		const lines = LABEL_BELOW.includes(d.kind) ? stepNameLines(d).length : 0;
		let lane = 'none';
		if (lanes.length) lane = laneAt(lanes, n)?.id ?? (n.position.y + ch / 2 < lanes[0].position.y ? 'above' : 'below');
		let block = 'all';
		if (phases.length) block = phaseAt(phases, n)?.id ?? (n.position.x + cw / 2 < phases[0].position.x ? 'pre' : 'post');
		items.set(n.id, {
			n,
			cw,
			ch,
			w: Math.max(cw, info.w),
			h: Math.max(ch, info.h),
			below: lines ? 14 + lines * 16 : 0,
			lane,
			block,
			layer: 0,
			col: 0,
			row: 0
		});
	}

	// Layers: one more than the furthest step leading here, in flow order
	const order = ranks(nodes, edges);
	const back = backEdges(nodes, edges);
	const forward = edges.filter((e) => !back.has(e.id) && e.source !== e.target && items.has(e.source) && items.has(e.target));
	const preds = new Map<string, string[]>();
	for (const e of forward) preds.set(e.target, [...(preds.get(e.target) ?? []), e.source]);
	const byRank = [...items.values()].sort((a, b) => (order[a.n.id] ?? 0) - (order[b.n.id] ?? 0));
	for (const it of byRank) it.layer = Math.max(0, ...(preds.get(it.n.id) ?? []).map((p) => items.get(p)!.layer + 1));

	// Columns per block: the block's layers in order, without gaps
	const blocks = phases.length ? ['pre', ...phases.map((p) => p.id), 'post'] : ['all'];
	const colsIn = new Map<string, number>();
	for (const b of blocks) {
		const its = [...items.values()].filter((it) => it.block === b);
		const layers = [...new Set(its.map((it) => it.layer))].sort((x, y) => x - y);
		for (const it of its) it.col = layers.indexOf(it.layer);
		colsIn.set(b, layers.length);
	}

	// Column x: one width for the whole map; phases follow one another from where the first starts
	const pitch = Math.max(COL_W, Math.max(...[...items.values()].map((it) => it.w)) + COL_GAP);
	const x0 = phases.length
		? lanes.length ? Math.max(phases[0].position.x, GRID_X0) : phases[0].position.x
		: lanes.length ? GRID_X0 : Math.min(...[...items.values()].map((it) => it.n.position.x + it.cw / 2)) - pitch / 2;
	const blockLeft = new Map<string, number>();
	const blockWidth = new Map<string, number>();
	let x = x0 - (colsIn.get('pre') ?? 0) * pitch;
	for (const b of blocks) {
		const cols = colsIn.get(b)!;
		const ph = phases.find((p) => p.id === b);
		let width = cols * pitch;
		if (ph) {
			const label = (ph.data as PhaseData).label ?? '';
			width = fitName(Math.max(MIN_PHASE_W, width), ph.width ?? 0, (wd) => isCut(phaseNameLines(label, wd - 60), label));
		}
		if (b === 'pre') x = x0 - width;
		blockLeft.set(b, x);
		blockWidth.set(b, width);
		x += width;
	}
	// A phase wider than its columns (to keep its name whole) keeps the room where the pictures show
	// it: the first phase's columns go left, the last one's right (the pictures end at the outer
	// steps), the others' in the middle
	const shift = (b: string) => {
		const spare = blockWidth.get(b)! - colsIn.get(b)! * pitch;
		const i = phases.findIndex((p) => p.id === b);
		if (phases.length > 1 && i === 0 && !colsIn.get('pre')) return 0;
		if (phases.length > 1 && i === phases.length - 1 && !colsIn.get('post')) return spare;
		return spare / 2;
	};
	const centreX = (it: Item) => blockLeft.get(it.block)! + shift(it.block) + (it.col + 0.5) * pitch;

	// Rows: per lane, the most steps any of its columns holds
	const groups = new Map<string, Item[]>();
	for (const it of items.values()) groups.set(it.lane, [...(groups.get(it.lane) ?? []), it]);
	const cellKey = (it: Item) => `${it.block}|${it.col}`;
	const neighbours = new Map<string, string[]>();
	for (const e of forward) {
		if (items.get(e.source)!.lane !== items.get(e.target)!.lane) continue;
		neighbours.set(e.source, [...(neighbours.get(e.source) ?? []), e.target]);
		neighbours.set(e.target, [...(neighbours.get(e.target) ?? []), e.source]);
	}
	const rowsOf = new Map<string, number>();
	const rowH = new Map<string, number>();
	for (const [lane, its] of groups) {
		const cells = new Map<string, Item[]>();
		for (const it of its) cells.set(cellKey(it), [...(cells.get(cellKey(it)) ?? []), it]);
		const rows = Math.max(...[...cells.values()].map((c) => c.length));
		rowsOf.set(lane, rows);
		rowH.set(lane, Math.max(...its.map((it) => it.h + it.below)) + ROW_GAP);
		// Start from where the steps are now, top to bottom
		const ys = its.map(centreY);
		const top = Math.min(...ys);
		const span = Math.max(1, Math.max(...ys) - top);
		const want = new Map(its.map((it) => [it.n.id, rows === 1 ? 0 : ((centreY(it) - top) / span) * (rows - 1)]));
		const place = () => {
			for (const cell of cells.values()) {
				cell.sort((a, b) => want.get(a.n.id)! - want.get(b.n.id)! || centreY(a) - centreY(b));
				const s = slots(cell.map((it) => want.get(it.n.id)!), rows);
				cell.forEach((it, i) => (it.row = s[i]));
			}
		};
		place();
		// Pull each step towards the steps it is linked to in the same lane, so arrows run straight
		for (let sweep = 0; sweep < 4 && rows > 1; sweep++) {
			for (const it of its) {
				const ns = neighbours.get(it.n.id) ?? [];
				if (ns.length) want.set(it.n.id, ns.reduce((sum, id) => sum + items.get(id)!.row, 0) / ns.length);
				else want.set(it.n.id, it.row);
			}
			place();
		}
	}

	// Lane heights and positions: stacked from where the first lane starts
	const laneTop = new Map<string, number>();
	const laneHeight = new Map<string, number>();
	let y = lanes[0]?.position.y ?? 0;
	for (const l of lanes) {
		const rows = rowsOf.get(l.id) ?? 0;
		const need = rows ? rows * rowH.get(l.id)! + 2 * LANE_PAD - ROW_GAP : 0;
		const label = (l.data as LaneData).label || 'Lane';
		const h = fitName(Math.max(LANE_H, need), l.height ?? LANE_H, (hh) => isCut(laneNameLines(label, hh), label));
		laneTop.set(l.id, y);
		laneHeight.set(l.id, h);
		y += h;
	}

	// Step positions
	const pos = new Map<string, { x: number; y: number }>();
	for (const [lane, its] of groups) {
		const rows = rowsOf.get(lane)!;
		const rh = rowH.get(lane)!;
		let top: number;
		if (lane === 'none') top = Math.min(...its.map((it) => it.n.position.y));
		else if (lane === 'above') top = lanes[0].position.y - OUTSIDE_GAP - rows * rh;
		else if (lane === 'below') top = y + OUTSIDE_GAP;
		else top = laneTop.get(lane)! + laneHeight.get(lane)! / 2 - (rows * rh) / 2;
		for (const it of its) {
			// The shape and its name are centred together in the row
			const rowTop = top + it.row * rh;
			const cy = rowTop + (rh - it.h - it.below) / 2 + it.h / 2;
			pos.set(it.n.id, { x: Math.round(centreX(it) - it.cw / 2), y: Math.round(cy - it.ch / 2) });
		}
	}

	const right = Math.max(...[...items.values()].map((it) => centreX(it) + it.w / 2)) + 80;
	return nodes.map((n) => {
		if (n.type === 'step') {
			const p = pos.get(n.id)!;
			return p.x === n.position.x && p.y === n.position.y ? n : { ...n, position: p };
		}
		if (n.type === 'lane') {
			const ly = laneTop.get(n.id)!;
			const lh = laneHeight.get(n.id)!;
			const lw = Math.max(n.width ?? LANE_W, Math.round(right));
			return ly === n.position.y && lh === n.height && lw === n.width ? n : { ...n, position: { x: n.position.x, y: ly }, height: lh, width: lw };
		}
		if (n.type === 'phase') {
			const px = Math.round(blockLeft.get(n.id)!);
			const pw = Math.round(blockWidth.get(n.id)!);
			return px === n.position.x && pw === n.width ? n : { ...n, position: { x: px, y: n.position.y }, width: pw };
		}
		return n;
	});
}
