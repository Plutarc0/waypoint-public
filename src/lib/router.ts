/**
 * Arrows that go round shapes (B11). `routeAround()` keeps the plain right-angled route
 * (`route()` in geometry.ts) when it is clear, and otherwise picks the shortest clear detour
 * with few bends: a different place for the middle run, or a run above, below, left or right
 * of whatever is in the way. Not a full obstacle router: when nothing simple is clear, the
 * plain route stays and the map check lists it (`edge-crosses-shape`).
 * The picture exporter, the BPMN export, measure and the editor all route through here.
 */
import type { Edge, Node } from '@xyflow/svelte';
import { BACK_OUT, END_OUT, anchor, asSide, boxAt, route, type Box, type Form, type Point, type Side } from './geometry';
import { INFO_SIZE } from './infographic';
import { JUMP_STUB, outward, type LoopBacks } from './loopbacks';
import { backEdges } from './graph';
import { LANE_H, lanesOf, phasesOf, sizeOf } from './util';
import type { StepData } from './types';

/** Room kept between a detour and the shapes it goes round */
export const CLEAR = 14;
/** Lines that only graze a shape's outline do not count */
const TOLERANCE = 1;

/** Something an arrow should go round: a shape, or the name drawn under one (`owner`), which its own arrows may cross */
export type Obstacle = Box & { owner?: Box };

/** True when segment a-b passes through the inside of the box (Liang-Barsky clipping). */
export function segmentHitsBox(a: Point, b: Point, box: Box): boolean {
	const dx = b.x - a.x;
	const dy = b.y - a.y;
	// The four clip edges in turn, written out so the test allocates nothing (it runs for every candidate route)
	let t0 = 0;
	let t1 = 1;
	let p = -dx;
	let q = a.x - (box.x + TOLERANCE);
	if (p === 0) {
		if (q <= 0) return false;
	} else {
		const r = q / p;
		if (p < 0) t0 = Math.max(t0, r);
		else t1 = Math.min(t1, r);
		if (t0 >= t1) return false;
	}
	p = dx;
	q = box.x + box.w - TOLERANCE - a.x;
	if (p === 0) {
		if (q <= 0) return false;
	} else {
		const r = q / p;
		if (p < 0) t0 = Math.max(t0, r);
		else t1 = Math.min(t1, r);
		if (t0 >= t1) return false;
	}
	p = -dy;
	q = a.y - (box.y + TOLERANCE);
	if (p === 0) {
		if (q <= 0) return false;
	} else {
		const r = q / p;
		if (p < 0) t0 = Math.max(t0, r);
		else t1 = Math.min(t1, r);
		if (t0 >= t1) return false;
	}
	p = dy;
	q = box.y + box.h - TOLERANCE - a.y;
	if (p === 0) {
		if (q <= 0) return false;
	} else {
		const r = q / p;
		if (p < 0) t0 = Math.max(t0, r);
		else t1 = Math.min(t1, r);
		if (t0 >= t1) return false;
	}
	return t1 - t0 > 1e-9;
}

/** The boxes a route passes through */
export function boxesHit(pts: Point[], boxes: Box[]): Box[] {
	// Boxes clear of the line's bounding box cannot be hit: skip them before the segment test (B48)
	let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
	for (const p of pts) {
		if (p.x < x0) x0 = p.x;
		if (p.x > x1) x1 = p.x;
		if (p.y < y0) y0 = p.y;
		if (p.y > y1) y1 = p.y;
	}
	return boxes.filter((b) => b.x <= x1 && b.x + b.w >= x0 && b.y <= y1 && b.y + b.h >= y0 && pts.slice(1).some((p, i) => segmentHitsBox(pts[i], p, b)));
}

/** Boxes sorted by left edge, with the widest width, so a route only tests the boxes near it */
interface BoxIndex {
	boxes: Box[];
	maxW: number;
}

function boxIndex(boxes: Box[]): BoxIndex {
	// A box with a NaN edge never passes boxesHit()'s bounding-box test, so it is left out (and cannot upset the sort)
	const sorted = boxes.filter((b) => !Number.isNaN(b.x + b.y + b.w + b.h)).sort((a, b) => a.x - b.x);
	let maxW = 0;
	for (const b of sorted) if (b.w > maxW) maxW = b.w;
	return { boxes: sorted, maxW };
}

/** True when the route passes through any of the boxes: boxesHit(...).length > 0, stopping at the first hit */
function anyHit(pts: Point[], index: BoxIndex): boolean {
	let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
	for (const p of pts) {
		if (p.x < x0) x0 = p.x;
		if (p.x > x1) x1 = p.x;
		if (p.y < y0) y0 = p.y;
		if (p.y > y1) y1 = p.y;
	}
	const bs = index.boxes;
	// First box whose left edge could still reach the route's bounding box
	const from = x0 - index.maxW;
	let lo = 0;
	let hi = bs.length;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (bs[mid].x < from) lo = mid + 1;
		else hi = mid;
	}
	for (let k = lo; k < bs.length; k++) {
		const b = bs[k];
		if (b.x > x1) break;
		if (!(b.x + b.w >= x0 && b.y <= y1 && b.y + b.h >= y0)) continue;
		for (let i = 1; i < pts.length; i++) if (segmentHitsBox(pts[i - 1], pts[i], b)) return true;
	}
	return false;
}

const out = (side: Side) => (side === 'l' ? { x: -1, y: 0 } : side === 't' ? { x: 0, y: -1 } : side === 'b' ? { x: 0, y: 1 } : { x: 1, y: 0 });

/** Drops repeated points and points in the middle of a straight run */
export function simplify(pts: Point[]): Point[] {
	const a = pts.filter((p, i) => i === 0 || p.x !== pts[i - 1].x || p.y !== pts[i - 1].y);
	return a.filter((p, i) => {
		if (i === 0 || i === a.length - 1) return true;
		const prev = a[i - 1];
		const next = a[i + 1];
		return !((prev.x === p.x && p.x === next.x) || (prev.y === p.y && p.y === next.y));
	});
}

function length(pts: Point[]): number {
	let n = 0;
	for (let i = 1; i < pts.length; i++) n += Math.abs(pts[i].x - pts[i - 1].x) + Math.abs(pts[i].y - pts[i - 1].y);
	return n;
}

/**
 * True when the route turns back on itself somewhere: straight back (a zero-width spike), or a U-turn
 * whose middle piece is shorter than 2 x STEP_ASIDE, a hook beside the shapes (B70)
 */
function doublesBack(pts: Point[]): boolean {
	// Runs for every candidate route, so it allocates only when a point repeats, and works on directions as numbers
	let p = pts;
	for (let i = 1; i < pts.length; i++) {
		if (pts[i].x === pts[i - 1].x && pts[i].y === pts[i - 1].y) {
			p = pts.filter((q, j) => j === 0 || q.x !== pts[j - 1].x || q.y !== pts[j - 1].y);
			break;
		}
	}
	for (let i = 1; i < p.length - 1; i++) {
		const d1x = Math.sign(p[i].x - p[i - 1].x);
		const d1y = Math.sign(p[i].y - p[i - 1].y);
		if (d1x === -Math.sign(p[i + 1].x - p[i].x) && d1y === -Math.sign(p[i + 1].y - p[i].y)) return true;
		if (i + 2 < p.length) {
			const d3x = Math.sign(p[i + 2].x - p[i + 1].x);
			const d3y = Math.sign(p[i + 2].y - p[i + 1].y);
			const mid = Math.abs(p[i + 1].x - p[i].x) + Math.abs(p[i + 1].y - p[i].y);
			if (d1x === -d3x && d1y === -d3y && (d1x !== 0 || d1y !== 0) && mid < 2 * STEP_ASIDE) return true;
			// A step of a few px between two runs the same way: a kink, not a bend (the plain route snaps up to 6 px straight)
			if (d1x === d3x && d1y === d3y && mid < 6) return true;
		}
	}
	return false;
}

/**
 * True when the arrow does not end with a straight piece of at least END_OUT running into its target
 * (B70): the line must visibly run into the arrowhead. A straight arrow (no bend) is only checked for
 * its direction; shapes closer than END_OUT cannot give it more.
 */
export function shortEnd(pts: Point[], ts: Side): boolean {
	const n = pts.length;
	if (n < 2) return true;
	const d = out(ts);
	const t = pts[n - 1];
	// The last straight run, over any points in the middle of it
	let i = n - 2;
	const ux = Math.sign(t.x - pts[i].x);
	const uy = Math.sign(t.y - pts[i].y);
	if (ux !== -d.x || uy !== -d.y) return true;
	while (i > 0 && Math.sign(pts[i].x - pts[i - 1].x) === ux && Math.sign(pts[i].y - pts[i - 1].y) === uy) i--;
	if (i === 0) return false;
	return Math.abs(t.x - pts[i].x) + Math.abs(t.y - pts[i].y) < END_OUT - 0.5;
}

/** How far a run moves aside for another arrow (more than RUN_GAP), and how much longer a stub may get */
const STEP_ASIDE = 14;
/** Cost of one problem with lines already drawn (sharing a line, running close, along a border), in px of length */
const CLASH = 400;
/**
 * Cost of crossing a line already drawn, in px of length (R3): users rank fewest crossings first among layout aims, so a
 * route takes a short detour round a crossing, but less than CLASH, so never a long one or one that shares a line.
 * R13: 120, not 160: every crossing here is at a right angle, which readers barely notice (Huang), while path length
 * and straight paths matter most for following a line (Ware et al.). On 8 maps in 3 views: crossings 168 -> 171,
 * total length 0.25% shorter, 2 bends fewer
 */
const CROSS = 120;

/** Lines already drawn, which a new route should neither share nor run close to (B11b) */
interface Soft {
	segs: Seg[];
	borders: Border[];
}

/**
 * Lines already drawn, by direction and by RUN_GAP-wide band of their position: a run can only share or run close to a
 * run less than RUN_GAP away, which is in its own band or the next one either side
 */
interface SoftIndex {
	h: Map<number, Seg[]>;
	v: Map<number, Seg[]>;
	borders: Border[];
	/** Every line, for a run too far out for its band to be counted to */
	segs: Seg[];
	/** Horizontal and vertical lines sorted by position, for counting crossings (R3) */
	hs: Seg[];
	vs: Seg[];
}

function softIndex(soft: Soft): SoftIndex {
	const by = (h: boolean) => soft.segs.filter((g) => g.h === h && Number.isFinite(g.at)).sort((a, b) => a.at - b.at);
	const at: SoftIndex = { h: new Map(), v: new Map(), borders: soft.borders, segs: soft.segs, hs: by(true), vs: by(false) };
	for (const g of soft.segs) {
		const m = g.h ? at.h : at.v;
		const k = Math.floor(g.at / RUN_GAP);
		const list = m.get(k);
		if (list) list.push(g);
		else m.set(k, [g]);
	}
	return at;
}

function clashes(pts: Point[], soft: SoftIndex): number {
	let n = 0;
	for (const a of segsOf(pts)) {
		const m = a.h ? soft.h : soft.v;
		const k = Math.floor(a.at / RUN_GAP);
		if (Number.isSafeInteger(k + 1) && Number.isSafeInteger(k - 1)) {
			for (let j = k - 1; j <= k + 1; j++) for (const b of m.get(j) ?? []) if (sharedRun(a, b) || closeRun(a, b)) n++;
		} else for (const b of soft.segs) if (sharedRun(a, b) || closeRun(a, b)) n++;
		for (const br of soft.borders) if (borderRun(a, br)) n++;
	}
	return n;
}

/** First index in `list` (sorted by `at`) whose position is above `v` */
function above(list: Seg[], v: number): number {
	let lo = 0;
	let hi = list.length;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (list[mid].at <= v) lo = mid + 1;
		else hi = mid;
	}
	return lo;
}

/**
 * How many times the route crosses lines already drawn (R3): a run across a line of the other direction, inside both
 * (touching at an end does not count), as polylinesCross() decides
 */
function crossings(pts: Point[], soft: SoftIndex): number {
	let n = 0;
	for (const a of segsOf(pts)) {
		const list = a.h ? soft.vs : soft.hs;
		for (let k = above(list, a.lo + 0.5); k < list.length && list[k].at < a.hi - 0.5; k++) {
			const b = list[k];
			if (a.at > b.lo + 0.5 && a.at < b.hi - 0.5) n++;
		}
	}
	return n;
}

/**
 * The route from shape `src` (side `ss`) to shape `tgt` (side `ts`), clear of `obstacles`
 * and never back through either end shape or the name under it (B11b). Start and end points
 * default to the middle of each side, as `route()`; the map router (`routeAll`) passes its spread ports.
 */
export function routeAround(src: Box, ss: Side, tgt: Box, ts: Side, obstacles: Obstacle[], ends?: { s: Point; t: Point }): Point[] {
	return search(src, ss, tgt, ts, obstacles, ends, { segs: [], borders: [] });
}

function search(src: Box, ss: Side, tgt: Box, ts: Side, obstacles: Obstacle[], ends: { s: Point; t: Point } | undefined, soft: Soft, snap = true, slideT = false, pin = { s: false, t: false }, cross = true): Point[] {
	const same = (o: Box, b: Box) => o === b || (o.x === b.x && o.y === b.y && o.w === b.w && o.h === b.h);
	const others = obstacles.filter((o) => !same(o, src) && !same(o, tgt));
	const othersAt = boxIndex(others);
	const ownAt = boxIndex([src, tgt]);
	const hard = (pts: Point[]) => doublesBack(pts) || anyHit(pts, othersAt) || anyHit(pts, ownAt);
	const base = route(src, ss, tgt, ts, ends, snap, pin);
	const softAt = softIndex(soft);
	// R3: crossings count too, except on a drag frame (`cross` off), where speed matters more
	const crossAt = (pts: Point[]) => (cross ? crossings(pts, softAt) : 0);
	if (!hard(base) && !clashes(base, softAt) && !shortEnd(base, ts) && !crossAt(base)) return base;

	const s = ends?.s ?? anchor(src, ss);
	const t0 = ends?.t ?? anchor(tgt, ts);
	const ds = out(ss);
	const dt = out(ts);
	const stub = (p: Point, d: Point, k: number) => ({ x: p.x + d.x * (BACK_OUT + k), y: p.y + d.y * (BACK_OUT + k) });
	// The target's stub is END_OUT long, so the line runs into its arrowhead (B70)
	const stubT = (t: Point, k: number) => ({ x: t.x + dt.x * (END_OUT + k), y: t.y + dt.y * (END_OUT + k) });
	const lens = [0, STEP_ASIDE, 2 * STEP_ASIDE];
	const xs = new Set<number>([Math.round((s.x + t0.x) / 2)]);
	const ys = new Set<number>([Math.round((s.y + t0.y) / 2)]);
	const addStubs = (t: Point) => {
		for (const k of lens) {
			for (const p of [stub(s, ds, k), stubT(t, k)]) {
				xs.add(Math.round(p.x));
				ys.add(Math.round(p.y));
			}
		}
	};
	addStubs(t0);
	for (const o of [...others, src, tgt]) {
		for (const k of [0, STEP_ASIDE]) {
			xs.add(Math.round(o.x - CLEAR - k));
			xs.add(Math.round(o.x + o.w + CLEAR + k));
			ys.add(Math.round(o.y - CLEAR - k));
			ys.add(Math.round(o.y + o.h + CLEAR + k));
		}
	}
	// Room beside lines already drawn and beside borders, so a run can keep its distance
	for (const g of soft.segs) for (const k of [-STEP_ASIDE, STEP_ASIDE]) (g.h ? ys : xs).add(Math.round(g.at + k));
	for (const br of soft.borders) {
		for (const k of [-STEP_ASIDE, STEP_ASIDE]) {
			if (br.y0 === br.y1) ys.add(Math.round(br.y0 + k));
			else xs.add(Math.round(br.x0 + k));
		}
	}
	let best: Point[] | null = null;
	let bestScore = Infinity;
	let bestClash = Infinity;
	let bestShort = true;
	let bestCross = 0;
	const consider = (raw: Point[], extra = 0) => {
		// A route that turns straight back (a stub shorter than the run beside it) is out before simplify() hides the turn (B70)
		if (doublesBack(raw)) return;
		const pts = simplify(raw);
		const short = shortEnd(pts, ts);
		const cheap = length(pts) + 40 * (pts.length - 2) + (short ? CLASH : 0) + extra;
		if (cheap >= bestScore || hard(pts)) return;
		const c = clashes(pts, softAt);
		let score = cheap + CLASH * c;
		if (score >= bestScore) return;
		const x = crossAt(pts);
		score += CROSS * x;
		if (score >= bestScore) return;
		best = pts;
		bestScore = score;
		bestClash = c;
		bestCross = x;
		bestShort = short;
	};
	consider(base);
	// A route's length (plus `extra`) is less than its score, so a place whose route is already at least the best score
	// is skipped before the route is built; EPS keeps rounding from ever skipping one that would have won
	const EPS = 1e-6;
	const far = (len: number, extra: number) => len + extra - EPS >= bestScore;
	const span = (p: Point, q: Point) => Math.abs(p.x - q.x) + Math.abs(p.y - q.y);
	// A route whose run after the source's stub heads back the way the stub came, or whose run before the target's stub heads
	// on past it, turns straight back there: doublesBack() rejects it, so it is not built at all
	const backStartX = (x: number, a: Point) => ds.x !== 0 && Math.sign(x - a.x) === -ds.x;
	const backStartY = (y: number, a: Point) => ds.y !== 0 && Math.sign(y - a.y) === -ds.y;
	const backEndX = (x: number, b: Point) => dt.x !== 0 && Math.sign(b.x - x) === dt.x;
	const backEndY = (y: number, b: Point) => dt.y !== 0 && Math.sign(b.y - y) === dt.y;
	const backX = (x: number, a: Point, b: Point) => backStartX(x, a) || backEndX(x, b);
	const backY = (y: number, a: Point, b: Point) => backStartY(y, a) || backEndY(y, b);
	const explore = (t: Point, extra: number) => {
		const pairs = (ks: number[]) => ks.flatMap((a) => ks.map((b) => [stub(s, ds, a), stubT(t, b)] as const));
		// Two bends in the middle: one run across at height y, or one run down at x; stubs of three lengths
		for (const [a, b] of pairs(lens)) {
			const ends = span(s, a) + span(b, t);
			const downX = ends + Math.abs(a.y - b.y);
			for (const x of xs) if (!backX(x, a, b) && !far(downX + Math.abs(x - a.x) + Math.abs(b.x - x), extra)) consider([s, a, { x, y: a.y }, { x, y: b.y }, b, t], extra);
			const acrossY = ends + Math.abs(a.x - b.x);
			for (const y of ys) if (!backY(y, a, b) && !far(acrossY + Math.abs(y - a.y) + Math.abs(b.y - y), extra)) consider([s, a, { x: a.x, y }, { x: b.x, y }, b, t], extra);
		}
		// Three bends when two are not enough, with places near the two ends only
		if (!best || bestClash > 0 || bestShort) {
			const m = 240;
			const [lx, hx] = [Math.min(s.x, t.x) - m, Math.max(s.x, t.x) + m];
			const [ly, hy] = [Math.min(s.y, t.y) - m, Math.max(s.y, t.y) + m];
			const nx = [...xs].filter((x) => x >= lx && x <= hx);
			const ny = [...ys].filter((y) => y >= ly && y <= hy);
			for (const [a, b] of pairs([0, STEP_ASIDE])) {
				const ends = span(s, a) + span(b, t);
				for (const x of nx) {
					for (const y of ny) {
						// Both three-bend routes through (x, y) have the same length
						if (far(ends + Math.abs(x - a.x) + Math.abs(b.x - x) + Math.abs(y - a.y) + Math.abs(b.y - y), extra)) continue;
						if (!backStartY(y, a) && !backEndX(x, b)) consider([s, a, { x: a.x, y }, { x, y }, { x, y: b.y }, b, t], extra);
						if (!backStartX(x, a) && !backEndY(y, b)) consider([s, a, { x, y: a.y }, { x, y }, { x: b.x, y }, b, t], extra);
					}
				}
			}
		}
	};
	explore(t0, 0);
	// B70: no clear route with a full last piece and at most three bends into the middle of the side: slide a target end that is
	// alone on its side (and drawn as a box) along it, PORT_GAP or twice that, keeping clear of the corners
	if (slideT && (!best || bestClash > 0 || bestShort || (best as Point[]).length > 5)) {
		const along = ts === 't' || ts === 'b' ? { x: 1, y: 0 } : { x: 0, y: 1 };
		const lo = ts === 't' || ts === 'b' ? tgt.x : tgt.y;
		const hi = lo + (ts === 't' || ts === 'b' ? tgt.w : tgt.h);
		for (const k of [PORT_GAP, -PORT_GAP, 2 * PORT_GAP, -2 * PORT_GAP]) {
			const t = { x: t0.x + along.x * k, y: t0.y + along.y * k };
			const at = along.x ? t.x : t.y;
			if (at < lo + PORT_GAP || at > hi - PORT_GAP) continue;
			addStubs(t);
			explore(t, Math.abs(k));
		}
	}
	return best ?? base;
}

// Routes for a whole map, arrows together (B11b) ----------------------------------

/** Ports on one shape side sit at least this far apart, centred on the side */
export const PORT_GAP = 12;
const PORT_MAX = 20;

/** An arrow to route: its two shapes and sides; loop-backs (`back`) may move to a free side; `jump` draws stubs only */
export interface Link {
	id: string;
	source: string;
	target: string;
	ss: Side;
	ts: Side;
	back?: boolean;
	jump?: boolean;
}

/** A finished route, on the shapes' boxes: its points, its two ends and the sides it uses */
export interface Route {
	pts: Point[];
	s: Point;
	t: Point;
	ss: Side;
	ts: Side;
}

export function linksOf(edges: Edge[], back: Set<string>, jump = false): Link[] {
	return edges.map((e) => ({
		id: e.id,
		source: e.source,
		target: e.target,
		ss: asSide(e.sourceHandle, 'r'),
		ts: asSide(e.targetHandle, 'l'),
		back: back.has(e.id),
		jump: jump && back.has(e.id)
	}));
}

function portAt(b: Box, side: Side, off: number): Point {
	if (side === 't') return { x: b.cx + off, y: b.y };
	if (side === 'b') return { x: b.cx + off, y: b.y + b.h };
	if (side === 'l') return { x: b.x, y: b.cy + off };
	return { x: b.x + b.w, y: b.cy + off };
}

/**
 * Every arrow of a map, routed together (B11b): arrows on one side of a shape leave or arrive
 * at their own points, PORT_GAP or more apart and ordered by where their other end lies; a
 * loop-back whose side is shared moves to a free side (top or bottom first, never the bottom of
 * a shape with its name there); then each arrow is routed in turn, round the shapes and away
 * from the lines already drawn and the lane and phase borders. Arrows going forward first,
 * loop-backs last. The editor, the exports, measure and the map check all route through here.
 * `form` says how each shape is drawn, where known: a lone end on a box may slide along its side (B70);
 * on a diamond or a circle every end sits at a tip (B74).
 * `quick` (B77, D106): one pass only, no swap pass, for every frame of a card drag; the full
 * routing runs on the drop.
 */
export function routeAll(links: Link[], boxes: Map<string, Box>, obstacles: Obstacle[], borders: Border[] = [], form: (id: string) => Form | undefined = () => undefined, quick = false): Map<string, Route> {
	const boxDrawn = (id: string) => form(id) === 'rect';
	const tipped = (id: string) => form(id) === 'diamond' || form(id) === 'circle';
	const live = links.filter((l) => boxes.has(l.source) && boxes.has(l.target));
	// B72 (Andre's A, D96): a line whose other card is straight ahead (inside this card's height or width) gets the side
	// or tip facing it, wherever it was drawn from, and runs straight. The others keep their drawn side for now: choosing
	// them by direction as well made the four maps worse (Builder 13's log line, a question for the Brain); shared sides
	// and tips are then sorted out below as before, and the swap pass removes crossings (D96). Loop-backs move to a free side
	// R5: never against the reading direction: a forward line never gets a source's left side or a target's right side
	// this way (Camunda: no outgoing flows on the left of a symbol, no incoming ones on its right); it keeps its drawn side
	const facing = (c: Box, o: Box, drawn: Side, end: 's' | 't'): Side => {
		const dx = o.cx - c.cx;
		const dy = o.cy - c.cy;
		let sd: Side = drawn;
		if (Math.abs(dy) <= c.h / 2 && Math.abs(dx) > c.w / 2) sd = dx > 0 ? 'r' : 'l';
		else if (Math.abs(dx) <= c.w / 2 && Math.abs(dy) > c.h / 2) sd = dy > 0 ? 'b' : 't';
		return (end === 's' && sd === 'l') || (end === 't' && sd === 'r') ? drawn : sd;
	};
	const side = new Map(
		live.map((l) => {
			if (l.back) return [l.id, { s: l.ss, t: l.ts }];
			const a = boxes.get(l.source)!;
			const b = boxes.get(l.target)!;
			return [l.id, { s: facing(a, b, l.ss, 's'), t: facing(b, a, l.ts, 't') }];
		})
	);
	// B82: ends per card and side in a count table, kept up to date as ends move (not a scan of every line per ask)
	const useCount = new Map<string, number>();
	const bump = (card: string, sd: Side, by: number) => useCount.set(`${card} ${sd}`, (useCount.get(`${card} ${sd}`) ?? 0) + by);
	for (const l of live) {
		bump(l.source, side.get(l.id)!.s, 1);
		bump(l.target, side.get(l.id)!.t, 1);
	}
	const uses = (card: string, sd: Side) => useCount.get(`${card} ${sd}`) ?? 0;
	const moveEnd = (l: Link, end: 's' | 't', sd: Side) => {
		const card = end === 's' ? l.source : l.target;
		bump(card, side.get(l.id)![end], -1);
		side.get(l.id)![end] = sd;
		bump(card, sd, 1);
	};
	const named = new Set(obstacles.map((o) => o.owner).filter((o): o is Box => !!o));
	for (const l of live) {
		if (!l.back) continue;
		for (const end of ['s', 't'] as const) {
			const card = end === 's' ? l.source : l.target;
			if (uses(card, side.get(l.id)![end]) <= 1) continue;
			const b = boxes.get(card)!;
			const o = boxes.get(end === 's' ? l.target : l.source)!;
			const up = o.cy < b.cy;
			const left = o.cx < b.cx;
			const order: Side[] = [up ? 't' : 'b', up ? 'b' : 't', left ? 'l' : 'r', left ? 'r' : 'l'];
			const free = order.find((sd) => uses(card, sd) === 0 && !(sd === 'b' && named.has(b)));
			if (free) moveEnd(l, end, free);
		}
	}
	// B74: a diamond or circle has four tips and no straight sides, so ends never spread along a side. Where several ends
	// share a tip, the one heading most that way keeps it; each other moves to a free tip that faces its other shape best
	// (arriving: top or left; leaving: right, bottom or top; never under the shape's name). With no free tip, they meet there
	for (const card of new Set(live.flatMap((l) => [l.source, l.target]))) {
		if (!tipped(card)) continue;
		const b = boxes.get(card)!;
		const toward = (l: Link, end: 's' | 't', sd: Side) => {
			const o = boxes.get(end === 's' ? l.target : l.source)!;
			const d = out(sd);
			return (o.cx - b.cx) * d.x + (o.cy - b.cy) * d.y;
		};
		// R5: a forward line always arrives at the top or left tip and leaves at the right, bottom or top one, even when
		// it has a tip to itself; it takes the allowed tip facing its other shape best, a free one first
		for (const l of live) {
			if (l.back) continue;
			for (const end of ['s', 't'] as const) {
				if ((end === 's' ? l.source : l.target) !== card) continue;
				const allowed: Side[] = end === 't' ? ['t', 'l'] : ['r', 'b', 't'];
				const now = side.get(l.id)![end];
				if (allowed.includes(now)) continue;
				const ok = allowed.filter((x) => !(x === 'b' && named.has(b)));
				const free = ok.filter((x) => uses(card, x) === 0);
				const pick = (free.length ? free : ok).sort((p, q) => toward(l, end, q) - toward(l, end, p))[0];
				if (pick) moveEnd(l, end, pick);
			}
		}
		for (const sd of ['t', 'r', 'b', 'l'] as Side[]) {
			const here = live.flatMap((l) => (['s', 't'] as const).filter((end) => (end === 's' ? l.source : l.target) === card && side.get(l.id)![end] === sd).map((end) => ({ l, end })));
			if (here.length < 2) continue;
			here.sort((p, q) => toward(q.l, q.end, sd) - toward(p.l, p.end, sd));
			for (const { l, end } of here.slice(1)) {
				const allowed: Side[] = end === 't' ? ['t', 'l'] : ['r', 'b', 't'];
				const free = allowed.filter((x) => uses(card, x) === 0 && !(x === 'b' && named.has(b)));
				if (!free.length) continue;
				moveEnd(l, end, free.sort((p, q) => toward(l, end, q) - toward(l, end, p))[0]);
			}
		}
	}
	// Spread the ends on each side, ordered by where the other end lies (not on a diamond or circle: there they meet at the tip)
	const groups = new Map<string, { id: string; end: 's' | 't'; far: number }[]>();
	for (const l of live) {
		for (const end of ['s', 't'] as const) {
			const card = end === 's' ? l.source : l.target;
			const other = boxes.get(end === 's' ? l.target : l.source)!;
			const sd = side.get(l.id)![end];
			const key = `${card} ${sd}`;
			if (!groups.has(key)) groups.set(key, []);
			groups.get(key)!.push({ id: l.id, end, far: sd === 't' || sd === 'b' ? other.cx : other.cy });
		}
	}
	/**
	 * D96: wherever two ends of the same kind (both leaving or both arriving) share a card and their lines cross, try
	 * swapping the two ends (point and side or tip) and route both again; keep the swap when the two no longer cross
	 * and neither crosses more other lines than before
	 */
	const swapPass = (res: Map<string, Route>): Map<string, Route> => {
		const others = (skip: string[]) => [...res].filter(([id]) => !skip.includes(id));
		const crossN = (pts: Point[], skip: string[]) => others(skip).filter(([, r]) => polylinesCross(pts, r.pts)).length;
		for (const card of new Set(live.flatMap((l) => [l.source, l.target]))) {
			for (const e of ['s', 't'] as const) {
				const here = live.filter((l) => !l.jump && res.has(l.id) && (e === 's' ? l.source : l.target) === card);
				for (let i = 0; i < here.length; i++) {
					for (let j = i + 1; j < here.length; j++) {
						const [la, lb] = [here[i], here[j]];
						if (la.source === la.target || lb.source === lb.target) continue;
						const A = res.get(la.id)!;
						const B = res.get(lb.id)!;
						if (!polylinesCross(A.pts, B.pts)) continue;
						const pa = e === 's' ? A.s : A.t;
						const pb = e === 's' ? B.s : B.t;
						const sa = e === 's' ? A.ss : A.ts;
						const sb = e === 's' ? B.ss : B.ts;
						if (sa === sb && pa.x === pb.x && pa.y === pb.y) continue;
						const skip = [la.id, lb.id];
						const soft: Soft = { segs: others(skip).flatMap(([, r]) => segsOf(r.pts)), borders };
						const endsA = e === 's' ? { s: pb, t: A.t } : { s: A.s, t: pb };
						const endsB = e === 's' ? { s: pa, t: B.t } : { s: B.s, t: pa };
						const ssA = e === 's' ? sb : A.ss;
						const tsA = e === 's' ? A.ts : sb;
						const ssB = e === 's' ? sa : B.ss;
						const tsB = e === 's' ? B.ts : sa;
						const pin = { s: true, t: true };
						const ptsA = search(boxes.get(la.source)!, ssA, boxes.get(la.target)!, tsA, obstacles, endsA, soft, false, false, pin);
						const ptsB = search(boxes.get(lb.source)!, ssB, boxes.get(lb.target)!, tsB, obstacles, endsB, { segs: [...soft.segs, ...segsOf(ptsA)], borders }, false, false, pin);
						if (polylinesCross(ptsA, ptsB)) continue;
						if (crossN(ptsA, skip) + crossN(ptsB, skip) > crossN(A.pts, skip) + crossN(B.pts, skip)) continue;
						if (boxesHit(ptsA, obstacles.filter((o) => o !== boxes.get(la.source) && o !== boxes.get(la.target) && !('owner' in o && (o.owner === boxes.get(la.source) || o.owner === boxes.get(la.target))))).length > boxesHit(A.pts, obstacles.filter((o) => o !== boxes.get(la.source) && o !== boxes.get(la.target) && !('owner' in o && (o.owner === boxes.get(la.source) || o.owner === boxes.get(la.target))))).length) continue;
						res.set(la.id, { pts: ptsA, s: ptsA[0], t: ptsA[ptsA.length - 1], ss: ssA, ts: tsA });
						res.set(lb.id, { pts: ptsB, s: ptsB[0], t: ptsB[ptsB.length - 1], ss: ssB, ts: tsB });
					}
				}
			}
		}
		return res;
	};
	const pass = (): Map<string, Route> => {
		const port = new Map<string, Point>();
		const alone = new Set<string>();
		for (const [key, g] of groups) {
			const cut = key.lastIndexOf(' ');
			const b = boxes.get(key.slice(0, cut))!;
			const sd = key.slice(cut + 1) as Side;
			g.sort((p, q) => p.far - q.far);
			const len = sd === 't' || sd === 'b' ? b.w : b.h;
			const gap = tipped(key.slice(0, cut)) ? 0 : Math.min(PORT_MAX, Math.max(PORT_GAP, len / (g.length + 1)));
			const offs = [0];
			for (let i = 1; i < g.length; i++) offs.push(offs[i - 1] + gap);
			const mid = (offs[0] + offs[offs.length - 1]) / 2;
			g.forEach((p, i) => port.set(p.id + p.end, portAt(b, sd, offs[i] - mid)));
			if (g.length === 1) alone.add(g[0].id + g[0].end);
		}
		const result = new Map<string, Route>();
		const soft: Soft = { segs: [], borders };
		// B74: lines that meet at the same tip of a diamond or circle share their first run by design, so they are no
		// clash for each other (else every such route would search on through every three-bend detour)
		const drawnLines: { s: Point; t: Point; tipS: boolean; tipT: boolean; segs: Seg[] }[] = [];
		const at = (p: Point, q: Point) => p.x === q.x && p.y === q.y;
		for (const l of [...live.filter((l) => !l.back), ...live.filter((l) => l.back)]) {
			const sd = side.get(l.id)!;
			const s = port.get(l.id + 's')!;
			const t = port.get(l.id + 't')!;
			if (l.jump) {
				const a = outward(sd.s);
				const b = outward(sd.t);
				const pts = [s, { x: s.x + a.x * JUMP_STUB, y: s.y + a.y * JUMP_STUB }];
				const segs = [...segsOf(pts), ...segsOf([{ x: t.x + b.x * JUMP_STUB, y: t.y + b.y * JUMP_STUB }, t])];
				soft.segs.push(...segs);
				drawnLines.push({ s, t, tipS: false, tipT: false, segs });
				result.set(l.id, { pts, s, t, ss: sd.s, ts: sd.t });
				continue;
			}
			const snap = alone.has(l.id + 's') && alone.has(l.id + 't');
			const tipS = tipped(l.source);
			const tipT = tipped(l.target);
			const mates = drawnLines.filter((d) => (tipS && ((d.tipS && at(d.s, s)) || (d.tipT && at(d.t, s)))) || (tipT && ((d.tipS && at(d.s, t)) || (d.tipT && at(d.t, t)))));
			const mine = mates.length ? { segs: soft.segs.filter((g) => !mates.some((d) => d.segs.includes(g))), borders } : soft;
			const pts = search(boxes.get(l.source)!, sd.s, boxes.get(l.target)!, sd.t, obstacles, { s, t }, mine, snap, alone.has(l.id + 't') && boxDrawn(l.target), { s: tipS, t: tipT }, !quick);
			const segs = segsOf(pts);
			soft.segs.push(...segs);
			drawnLines.push({ s, t, tipS, tipT, segs });
			result.set(l.id, { pts, s: pts[0], t: pts[pts.length - 1], ss: sd.s, ts: sd.t });
		}
		return result;
	};
	const result = pass();
	return quick ? result : swapPass(result);
}

/** True when two right-angled polylines cross (not merely touch at an end) */
export function polylinesCross(a: Point[], b: Point[]): boolean {
	for (let i = 0; i + 1 < a.length; i++) {
		for (let j = 0; j + 1 < b.length; j++) {
			const [p, q] = [a[i], a[i + 1]];
			const [r, t] = [b[j], b[j + 1]];
			const ph = Math.abs(p.y - q.y) < 0.5;
			const rh = Math.abs(r.y - t.y) < 0.5;
			if (ph === rh) continue;
			const [h0, h1, v0, v1] = ph ? [p, q, r, t] : [r, t, p, q];
			const x = v0.x;
			const y = h0.y;
			const inH = x > Math.min(h0.x, h1.x) + 0.5 && x < Math.max(h0.x, h1.x) - 0.5;
			const inV = y > Math.min(v0.y, v1.y) + 0.5 && y < Math.max(v0.y, v1.y) - 0.5;
			if (inH && inV) return true;
		}
	}
	return false;
}

/** The end point moved from the box's side onto the shape's outline, along the arrow's first run */
export function onOutline(p: Point, b: Box, side: Side, form: Form): Point {
	if (form === 'rect') return p;
	const v = side === 't' || side === 'b';
	const off = v ? p.x - b.cx : p.y - b.cy;
	const half = v ? b.h / 2 : b.w / 2;
	const across = v ? b.w / 2 : b.h / 2;
	const k = Math.min(Math.abs(off), across) / across;
	const depth = form === 'circle' ? half * (1 - Math.sqrt(1 - k * k)) : half * k;
	const d = outward(side);
	return { x: p.x - d.x * depth, y: p.y - d.y * depth };
}

/** The points to draw: both ends on the shapes' outlines (circles and diamonds) */
export function drawnPoints(r: Route, src: Box, srcForm: Form, tgt: Box, tgtForm: Form): Point[] {
	const pts = r.pts.slice();
	pts[0] = onOutline(pts[0], src, r.ss, srcForm);
	pts[pts.length - 1] = onOutline(pts[pts.length - 1], tgt, r.ts, tgtForm);
	return pts;
}

// Routes for a whole map --------------------------------------------------------

export interface Routed {
	edge: Edge;
	pts: Point[];
	length: number;
}

/** Steps' boxes at infographic size, centred where each step sits (as buildInfographic()) */
export function stepBoxes(nodes: Node[]): Map<string, Box> {
	const boxes = new Map<string, Box>();
	for (const s of nodes.filter((n) => n.type === 'step')) {
		const { w: cw, h: ch } = sizeOf(s);
		const { w, h } = INFO_SIZE[(s.data as StepData).kind] ?? INFO_SIZE.task;
		boxes.set(s.id, boxAt(s.position.x + cw / 2, s.position.y + ch / 2, w, h));
	}
	return boxes;
}

/**
 * Step boxes and arrow routes exactly as buildInfographic() computes them. With Jump (B10) a
 * loop-back is only its two stubs: its route is the leaving stub and its length both stubs.
 */
export function routes(nodes: Node[], edges: Edge[], loopBacks: LoopBacks = 'line', names: (boxes: Map<string, Box>) => Obstacle[] = () => [], boxes = stepBoxes(nodes)): { boxes: Map<string, Box>; routed: Routed[] } {
	const all: Obstacle[] = [...boxes.values(), ...names(boxes)];
	const back = backEdges(nodes, edges);
	const jump = loopBacks === 'jump';
	const live = edges.filter((e) => boxes.has(e.source) && boxes.has(e.target));
	const r = routeAll(linksOf(live, back, jump), boxes, all, bordersOf(nodes));
	const routed = live.map((edge) => {
		const pts = r.get(edge.id)!.pts;
		return { edge, pts, length: jump && back.has(edge.id) ? 2 * JUMP_STUB : polylineLength(pts) };
	});
	return { boxes, routed };
}

export function polylineLength(pts: Point[]): number {
	let len = 0;
	for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
	return len;
}

export interface Crossing {
	edgeId: string;
	stepId: string;
}

/** Arrows whose route still passes through the box of a step other than their own two ends. */
export function edgesCrossingShapes(nodes: Node[], edges: Edge[], names?: (boxes: Map<string, Box>) => Obstacle[]): Crossing[] {
	const { boxes, routed } = routes(nodes, edges, 'line', names);
	const out: Crossing[] = [];
	for (const { edge, pts } of routed) {
		for (const [id, box] of boxes) {
			if (id === edge.source || id === edge.target) continue;
			if (pts.slice(1).some((p, i) => segmentHitsBox(pts[i], p, box))) out.push({ edgeId: edge.id, stepId: id });
		}
	}
	return out;
}

// Route counts (B11b) -----------------------------------------------------------

/** Parallel runs of two arrows keep at least this far apart */
export const RUN_GAP = 10;

/** A lane or phase border, as a horizontal or vertical line */
export interface Border {
	x0: number;
	y0: number;
	x1: number;
	y1: number;
}

/** Lane borders (top of every lane and bottom of the last, across the whole map) and the lines between phases */
export function bordersOf(nodes: Node[]): Border[] {
	const out: Border[] = [];
	const lanes = lanesOf(nodes);
	if (lanes.length) {
		const last = lanes[lanes.length - 1];
		for (const y of [...lanes.map((l) => l.position.y), last.position.y + (last.height ?? LANE_H)]) out.push({ x0: -1e6, y0: y, x1: 1e6, y1: y });
	}
	const phases = phasesOf(nodes);
	for (const p of phases.slice(0, -1)) {
		const x = p.position.x + (p.width ?? 0);
		out.push({ x0: x, y0: p.position.y, x1: x, y1: p.position.y + (p.height ?? 0) });
	}
	return out;
}

/** One straight piece of a route: horizontal (`h`) or vertical, at `at`, from `lo` to `hi` */
interface Seg {
	h: boolean;
	at: number;
	lo: number;
	hi: number;
}

function segsOf(pts: Point[]): Seg[] {
	const out: Seg[] = [];
	for (let i = 1; i < pts.length; i++) {
		const a = pts[i - 1];
		const b = pts[i];
		if (Math.abs(a.y - b.y) < 0.5 && a.x !== b.x) out.push({ h: true, at: a.y, lo: Math.min(a.x, b.x), hi: Math.max(a.x, b.x) });
		else if (Math.abs(a.x - b.x) < 0.5 && a.y !== b.y) out.push({ h: false, at: a.x, lo: Math.min(a.y, b.y), hi: Math.max(a.y, b.y) });
	}
	return out;
}

const overlapOf = (a: Seg, lo: number, hi: number) => Math.min(a.hi, hi) - Math.max(a.lo, lo);
/** Two arrows on one line for more than 2 px */
const sharedRun = (a: Seg, b: Seg) => a.h === b.h && Math.abs(a.at - b.at) < 0.5 && overlapOf(a, b.lo, b.hi) > 2;
/** Two arrows side by side, less than RUN_GAP apart, for more than 20 px */
const closeRun = (a: Seg, b: Seg) => a.h === b.h && Math.abs(a.at - b.at) >= 0.5 && Math.abs(a.at - b.at) < RUN_GAP && overlapOf(a, b.lo, b.hi) > 20;
/** A run within 4 px of a border for more than 40 px */
function borderRun(a: Seg, br: Border): boolean {
	const h = br.y0 === br.y1;
	if (a.h !== h) return false;
	return Math.abs(a.at - (h ? br.y0 : br.x0)) <= 4 && overlapOf(a, h ? br.x0 : br.y0, h ? br.x1 : br.y1) > 40;
}

export interface RouteIssues {
	/** Pairs of arrows that share a stretch of line */
	sharedRuns: number;
	/** Pairs of arrows running side by side less than RUN_GAP apart */
	closeParallels: number;
	/** Arrows running along a lane or phase border */
	borderRuns: number;
	/** Arrows through their own start or end shape, or the name drawn under it */
	ownCard: number;
	/** Pairs of arrow ends at the same point of a shape */
	sharedPorts: number;
	/** Pairs of arrows that cross each other (R3) */
	crossings: number;
	/** One line per problem, for the listing */
	list: string[];
}

export interface RoutedLine {
	id: string;
	source: string;
	target: string;
	pts: Point[];
}

/** The five route counts of B11b and the crossings (R3), measured on finished routes (pure geometry) */
export function routeIssues(routed: RoutedLine[], boxes: Map<string, Box>, borders: Border[], names: Obstacle[] = []): RouteIssues {
	const r: RouteIssues = { sharedRuns: 0, closeParallels: 0, borderRuns: 0, ownCard: 0, sharedPorts: 0, crossings: 0, list: [] };
	const segs = routed.map((e) => segsOf(e.pts));
	for (let i = 0; i < routed.length; i++) {
		for (let j = i + 1; j < routed.length; j++) {
			const pair = `${routed[i].id} and ${routed[j].id}`;
			if (segs[i].some((a) => segs[j].some((b) => sharedRun(a, b)))) {
				r.sharedRuns++;
				r.list.push(`shared run: ${pair}`);
			} else if (segs[i].some((a) => segs[j].some((b) => closeRun(a, b)))) {
				r.closeParallels++;
				r.list.push(`close parallel: ${pair}`);
			}
			if (polylinesCross(routed[i].pts, routed[j].pts)) {
				r.crossings++;
				r.list.push(`crossing: ${pair}`);
			}
		}
	}
	routed.forEach((e, i) => {
		if (segs[i].some((a) => borders.some((br) => borderRun(a, br)))) {
			r.borderRuns++;
			r.list.push(`border run: ${e.id}`);
		}
		const own = [e.source, e.target].map((id) => boxes.get(id)).filter((b): b is Box => !!b);
		const mine = [...own, ...names.filter((n) => n.owner && own.includes(n.owner))];
		if (boxesHit(e.pts, mine).length) {
			r.ownCard++;
			r.list.push(`own shape crossed: ${e.id}`);
		}
	});
	const ends = routed.flatMap((e) => [
		{ id: e.id, card: e.source, p: e.pts[0] },
		{ id: e.id, card: e.target, p: e.pts[e.pts.length - 1] }
	]);
	for (let i = 0; i < ends.length; i++) {
		for (let j = i + 1; j < ends.length; j++) {
			const a = ends[i];
			const b = ends[j];
			if (a.card === b.card && a.id !== b.id && Math.abs(a.p.x - b.p.x) < 1 && Math.abs(a.p.y - b.p.y) < 1) {
				r.sharedPorts++;
				r.list.push(`shared port: ${a.id} and ${b.id}`);
			}
		}
	}
	return r;
}
