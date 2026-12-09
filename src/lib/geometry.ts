/** Right-angled connector routing, shared by the BPMN and infographic exporters. */

export type Side = 't' | 'r' | 'b' | 'l';
export interface Box {
	x: number;
	y: number;
	w: number;
	h: number;
	cx: number;
	cy: number;
}
export interface Point {
	x: number;
	y: number;
}

/** Shapes that are not boxes: where an arrow end meets a circle or a diamond (B11b) */
export type Form = 'rect' | 'circle' | 'diamond';

export function boxAt(cx: number, cy: number, w: number, h: number): Box {
	return { x: cx - w / 2, y: cy - h / 2, w, h, cx, cy };
}

export function anchor(b: Box, side: Side): Point {
	if (side === 't') return { x: b.cx, y: b.y };
	if (side === 'b') return { x: b.cx, y: b.y + b.h };
	if (side === 'l') return { x: b.x, y: b.cy };
	return { x: b.x + b.w, y: b.cy };
}

export const asSide = (h: string | null | undefined, fallback: Side): Side =>
	h === 't' || h === 'r' || h === 'b' || h === 'l' ? h : fallback;

/** How far an arrow going back leaves its shape before it turns (as the editor's step edges) */
export const BACK_OUT = 20;
/** The longest arrowhead drawn: 12 px in the pictures, about 11 on the canvas (B70) */
export const ARROW_HEAD = 12;
/** Every arrow ends with a straight piece at least this long, so the line visibly runs into its arrowhead (B70) */
export const END_OUT = ARROW_HEAD + 12;

/**
 * The height of the horizontal run of an arrow going back from a right handle to a left handle
 * further left (B10): halfway between the two shapes when one sits clearly above the other,
 * otherwise just under the lower of the two, so the line never runs behind either shape.
 * The editor (FlowEdge) and the exporters both use it, so the routes match.
 */
export function backCorridorY(sTop: number, sBottom: number, tTop: number, tBottom: number): number {
	if (tTop - sBottom >= 2 * BACK_OUT) return Math.round((sBottom + tTop) / 2);
	if (sTop - tBottom >= 2 * BACK_OUT) return Math.round((tBottom + sTop) / 2);
	return Math.round(Math.max(sBottom, tBottom) + BACK_OUT);
}

/** The shortest first piece before a bend, when the last piece needs the room (B70) */
export const BEND_MIN = 6;

/**
 * Where the middle run of a two-bend route goes (one value), along one axis from `a` (source) to
 * `b` (target): halfway, but never closer than END_OUT to the target, so the line runs into its
 * arrowhead (B70); when the gap is too small for that, as close to the source as BEND_MIN allows.
 */
function midRun(a: number, b: number, sa: Side, sb: Side): number[] {
	const mid = Math.round((a + b) / 2);
	// Only when the target lies ahead: leaving towards it and entering its near side
	const ahead = ((sa === 'r' || sa === 'b') && (sb === 'l' || sb === 't') && b > a) || ((sa === 'l' || sa === 't') && (sb === 'r' || sb === 'b') && b < a);
	if (!ahead || Math.abs(b - mid) >= END_OUT) return [mid];
	const dir = Math.sign(b - a);
	// END_OUT before the target, but never closer than BEND_MIN to the source
	const want = b - dir * END_OUT;
	return [Math.round(dir > 0 ? Math.max(want, Math.min(b, a + BEND_MIN)) : Math.min(want, Math.max(b, a - BEND_MIN)))];
}

/**
 * Right-angled route between two handles, like the editor's step edges. Ends: the handle points when they are not the middle
 * of each side (spread ports, B11b); `snap` straightens a nearly level line by moving its end, only for an end alone on its
 * side. `pin` keeps an end where it is (B74: an end at a diamond's or circle's tip never slides along the side)
 */
export function route(src: Box, ss: Side, tgt: Box, ts: Side, ends?: { s: Point; t: Point }, snap = true, pin = { s: false, t: false }): Point[] {
	const s = ends ? { ...ends.s } : anchor(src, ss);
	const t = ends ? { ...ends.t } : anchor(tgt, ts);
	const sh = ss === 'l' || ss === 'r';
	const th = ts === 'l' || ts === 'r';
	// Nearly aligned shapes: draw a straight line instead of a tiny kink (the end that may move moves)
	if (snap && sh && th && Math.abs(s.y - t.y) <= 6) {
		if (!pin.t) t.y = s.y;
		else if (!pin.s) s.y = t.y;
	}
	if (snap && !sh && !th && Math.abs(s.x - t.x) <= 6) {
		if (!pin.t) t.x = s.x;
		else if (!pin.s) s.x = t.x;
	}
	// B70: shapes too close for a bend with a full last piece: straight across where the target's point
	// lies on the source's side (the source end moves along its side), so the line runs into the arrowhead
	const slide = snap && !pin.s;
	if (slide && ss === 'r' && ts === 'l' && t.x > s.x && t.x - s.x < END_OUT + BEND_MIN && t.y > src.y + 6 && t.y < src.y + src.h - 6) s.y = t.y;
	if (slide && ss === 'l' && ts === 'r' && t.x < s.x && s.x - t.x < END_OUT + BEND_MIN && t.y > src.y + 6 && t.y < src.y + src.h - 6) s.y = t.y;
	if (slide && ss === 'b' && ts === 't' && t.y > s.y && t.y - s.y < END_OUT + BEND_MIN && t.x > src.x + 6 && t.x < src.x + src.w - 6) s.x = t.x;
	if (slide && ss === 't' && ts === 'b' && t.y < s.y && s.y - t.y < END_OUT + BEND_MIN && t.x > src.x + 6 && t.x < src.x + src.w - 6) s.x = t.x;
	let pts: Point[];
	if (ss === 'r' && ts === 'l' && t.x < s.x) {
		// Going back (B10): out to the right, along a corridor clear of both shapes, in from the left.
		// The middle-x route would run back through the shapes and hide behind them
		const y = backCorridorY(src.y, src.y + src.h, tgt.y, tgt.y + tgt.h);
		pts = [s, { x: s.x + BACK_OUT, y: s.y }, { x: s.x + BACK_OUT, y }, { x: t.x - END_OUT, y }, { x: t.x - END_OUT, y: t.y }, t];
	} else if (ss === ts) {
		// Both ends on the same side (top to top, say): run BACK_OUT px beyond the outer shape, as the editor does,
		// never back across either shape or the step numbers on their top edges (B10); END_OUT before the target (B70)
		if (ss === 't' || ss === 'b') {
			const y = ss === 't' ? Math.min(s.y - BACK_OUT, t.y - END_OUT) : Math.max(s.y + BACK_OUT, t.y + END_OUT);
			pts = [s, { x: s.x, y }, { x: t.x, y }, t];
		} else {
			const x = ss === 'l' ? Math.min(s.x - BACK_OUT, t.x - END_OUT) : Math.max(s.x + BACK_OUT, t.x + END_OUT);
			pts = [s, { x, y: s.y }, { x, y: t.y }, t];
		}
	} else if (sh && th) {
		pts = [s, ...midRun(s.x, t.x, ss, ts).map((x) => [{ x, y: s.y }, { x, y: t.y }]).flat(), t];
	} else if (!sh && !th) {
		pts = [s, ...midRun(s.y, t.y, ss, ts).map((y) => [{ x: s.x, y }, { x: t.x, y }]).flat(), t];
	} else if (sh) {
		pts = [s, { x: t.x, y: s.y }, t];
	} else {
		pts = [s, { x: s.x, y: t.y }, t];
	}
	// Drop duplicate points when shapes are already aligned
	return pts.filter((p, i) => i === 0 || p.x !== pts[i - 1].x || p.y !== pts[i - 1].y);
}

/** SVG path through the points with rounded corners. */
export function roundedPath(pts: Point[], radius = 12): string {
	if (pts.length < 2) return '';
	let d = `M${pts[0].x} ${pts[0].y}`;
	for (let i = 1; i < pts.length - 1; i++) {
		const p = pts[i - 1];
		const c = pts[i];
		const n = pts[i + 1];
		const r = Math.min(radius, Math.hypot(c.x - p.x, c.y - p.y) / 2, Math.hypot(n.x - c.x, n.y - c.y) / 2);
		const a = towards(c, p, r);
		const b = towards(c, n, r);
		d += ` L${a.x} ${a.y} Q${c.x} ${c.y} ${b.x} ${b.y}`;
	}
	const last = pts[pts.length - 1];
	return d + ` L${last.x} ${last.y}`;
}

function towards(from: Point, to: Point, dist: number): Point {
	const len = Math.hypot(to.x - from.x, to.y - from.y) || 1;
	const k = dist / len;
	return { x: round(from.x + (to.x - from.x) * k), y: round(from.y + (to.y - from.y) * k) };
}

const round = (v: number) => Math.round(v * 10) / 10;

/**
 * Where an arrow's label goes: halfway along, or (B11) just past the start when the arrow leaves
 * a decision, so the answer sits next to its question. `w` is the label's width.
 */
export function labelPoint(pts: Point[], fromDecision = false, w = 0): Point {
	if (!fromDecision || pts.length < 2) return midpoint(pts);
	const total = pts.slice(1).reduce((a, p, i) => a + Math.hypot(p.x - pts[i].x, p.y - pts[i].y), 0);
	const flat = pts[1].y === pts[0].y;
	return pointAlong(pts, Math.min((flat ? w / 2 : 11) + 10, total / 2));
}

/** The point halfway along the route, for placing a label. */
export function midpoint(pts: Point[]): Point {
	const total = pts.slice(1).reduce((a, p, i) => a + Math.hypot(p.x - pts[i].x, p.y - pts[i].y), 0);
	return pointAlong(pts, total / 2);
}

/** The point `dist` along the route from its start */
export function pointAlong(pts: Point[], dist: number): Point {
	const segs = pts.slice(1).map((p, i) => Math.hypot(p.x - pts[i].x, p.y - pts[i].y));
	let half = dist;
	for (let i = 0; i < segs.length; i++) {
		if (half <= segs[i]) {
			const k = segs[i] ? half / segs[i] : 0;
			return {
				x: pts[i].x + (pts[i + 1].x - pts[i].x) * k,
				y: pts[i].y + (pts[i + 1].y - pts[i].y) * k
			};
		}
		half -= segs[i];
	}
	return pts[pts.length - 1];
}

/**
 * The default-flow marker (R6): a short slash across the line near its start, as the BPMN specification requires for a
 * gateway's default outgoing flow. `a` is the line's start, `b` the next point. An SVG path.
 */
export function defaultSlash(a: Point, b: Point, off = 12, half = 6): string {
	const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
	const d = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
	const n = { x: -d.y, y: d.x };
	const k = Math.min(off, len / 2);
	const c = { x: a.x + d.x * k, y: a.y + d.y * k };
	const p = { x: c.x - d.x * half * 0.6 - n.x * half, y: c.y - d.y * half * 0.6 - n.y * half };
	const q = { x: c.x + d.x * half * 0.6 + n.x * half, y: c.y + d.y * half * 0.6 + n.y * half };
	return `M${round(p.x)} ${round(p.y)} L${round(q.x)} ${round(q.y)}`;
}
