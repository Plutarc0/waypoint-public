/**
 * Arrow labels (B11c): one place for every view and picture style. Each label sits on its own
 * arrow, centred on a segment long enough to hold it, never over another label, a card, a name
 * under a shape or a lane or phase name. A decision's answers sit early on their arrow, but on
 * the first segment long enough for them, not at the port, so two arrows leaving one side keep
 * their labels apart. Pure: routes and boxes in, label centres out.
 */
import { pointAlong, type Box, type Point } from '$lib/geometry';

export interface LabelAsk {
	id: string;
	pts: Point[];
	w: number;
	h: number;
	/** From a decision: as early on the arrow as there is room (else the middle) */
	early: boolean;
	/**
	 * R10: beside the line instead of over it (BPMN), as bpmn-js places flow labels: above a flat segment or right of an
	 * upright one, the other side when that is not free
	 */
	beside?: boolean;
}

/** Room kept clear round a label */
const PAD = 6;
/** Distance between candidate spots along a segment */
const STEP = 4;
/** Kept clear of the arrowhead at the end */
const HEAD = 14;
/** Cost of a label lying across another arrow's line (allowed, but avoided) */
const ACROSS = 400;
/** Cost of a spot not wholly on one segment (it lies across a bend) */
const LOOSE = 500;
/** Cost per px of overlap when no clear spot exists */
const OVERLAP = 50;
/** Room between a label set beside its line and the line (R10) */
const BESIDE_GAP = 4;
/** Cost of the second-choice side (below a flat segment, left of an upright one) */
const OTHER_SIDE = 30;

const overlap = (a: Box, b: Box, pad = 0) =>
	Math.max(0, Math.min(a.x + a.w + pad, b.x + b.w) - Math.max(a.x - pad, b.x)) *
	Math.max(0, Math.min(a.y + a.h + pad, b.y + b.h) - Math.max(a.y - pad, b.y));

export const labelBox = (c: Point, w: number, h: number): Box => ({ x: c.x - w / 2, y: c.y - h / 2, w, h, cx: c.x, cy: c.y });

function crossesLine(b: Box, pts: Point[]): boolean {
	for (let i = 1; i < pts.length; i++) {
		const a = pts[i - 1];
		const c = pts[i];
		if (Math.max(a.x, c.x) < b.x || Math.min(a.x, c.x) > b.x + b.w || Math.max(a.y, c.y) < b.y || Math.min(a.y, c.y) > b.y + b.h) continue;
		return true;
	}
	return false;
}

interface Spot {
	c: Point;
	/** Preference: lower is better */
	cost: number;
}

/**
 * Spots every few px along the arrow, clear of both ends, with their preference. A spot where the
 * label lies wholly on one segment (its width along a flat one, its height along an upright one)
 * is preferred; one across a bend (a short arrow, or every such spot covered) costs LOOSE more.
 */
function spots(a: LabelAsk): Spot[] {
	const out: Spot[] = [];
	let total = 0;
	const segs = a.pts.slice(1).map((b, i) => {
		const s = { a: a.pts[i], b, at: total, len: Math.hypot(b.x - a.pts[i].x, b.y - a.pts[i].y) };
		total += s.len;
		return s;
	});
	let i = 0;
	// At most about 100 spots: long arrows take bigger steps
	const step = Math.max(STEP, total / 100);
	for (let d = 8; d <= total - 8; d += step) {
		while (d > segs[i].at + segs[i].len) i++;
		const s = segs[i];
		const off = d - s.at;
		const flat = Math.abs(s.b.y - s.a.y) < 0.5;
		const half = (flat ? a.w : a.h) / 2 + 2;
		const fits = off >= half && s.len - off >= half + (i === segs.length - 1 ? HEAD : 0);
		const cost = (fits ? 0 : LOOSE) + (a.early ? d : Math.abs(d - total / 2));
		const c = pointAlong(a.pts, d);
		if (!a.beside) {
			out.push({ c, cost });
			continue;
		}
		// Beside the line: above or right first, then below or left
		const k = (flat ? a.h : a.w) / 2 + BESIDE_GAP;
		const n = flat ? { x: 0, y: -k } : { x: k, y: 0 };
		out.push({ c: { x: c.x + n.x, y: c.y + n.y }, cost });
		out.push({ c: { x: c.x - n.x, y: c.y - n.y }, cost: cost + OTHER_SIDE });
	}
	if (!out.length && a.pts.length) out.push({ c: pointAlong(a.pts, total / 2), cost: LOOSE * 2 });
	return out;
}

/**
 * Label centres by arrow id. `blocks` are the cards, the names under shapes and the lane and
 * phase name strips; `lines` every arrow as drawn (a label may lie across another arrow's line
 * when nothing else is free). Runs on every frame of a drag, so it only looks at blocks and lines
 * near each arrow and works out line crossings only for spots that could still win.
 */
export function placeLabels(asks: LabelAsk[], blocks: Box[], lines: { id: string; pts: Point[] }[]): Map<string, Point> {
	const near = <T>(items: T[], box: (t: T) => Box, r: Box) => items.filter((t) => overlap(box(t), r, 1) > 0);
	const span = (pts: Point[], m = 0): Box => {
		const xs = pts.map((p) => p.x);
		const ys = pts.map((p) => p.y);
		const x = Math.min(...xs) - m;
		const y = Math.min(...ys) - m;
		return { x, y, w: Math.max(...xs) + m - x, h: Math.max(...ys) + m - y, cx: 0, cy: 0 };
	};
	const spans = lines.map((l) => ({ ...l, box: span(l.pts) }));
	const cands = asks.map((a) => {
		const reach = span(a.pts, Math.max(a.w, a.h));
		const bs = near(blocks, (b) => b, reach);
		const ls = near(spans, (l) => l.box, reach).filter((l) => l.id !== a.id);
		const list = spots(a)
			.map((s) => {
				const b = labelBox(s.c, a.w, a.h);
				return { ...s, b, hit: bs.reduce((n, x) => n + overlap(b, x, PAD), 0) };
			})
			.sort((x, y) => x.hit - y.hit || x.cost - y.cost);
		return { a, ls, list, free: list.filter((s) => s.hit === 0).length };
	});
	// The labels with the fewest clear spots choose first
	cands.sort((x, y) => x.free - y.free || (x.a.id < y.a.id ? -1 : 1));
	const placed: Box[] = [];
	const out = new Map<string, Point>();
	for (const { a, ls, list } of cands) {
		// Clear of blocks and of the labels already placed, cheapest with line crossings added; with
		// none, the least overlap. The list runs clear-of-blocks first, each part by preference.
		let best: (typeof list)[number] | undefined;
		let bestScore = Infinity;
		let clear = false;
		for (const s of list) {
			if (clear && (s.hit > 0 || s.cost >= bestScore)) break;
			const clash = placed.reduce((n, p) => n + overlap(s.b, p, PAD), 0);
			if (clear && clash) continue;
			const score = s.hit + clash ? (s.hit + clash) * OVERLAP + s.cost : s.cost + ls.filter((l) => crossesLine(s.b, l.pts)).length * ACROSS;
			if (!s.hit && !clash && !clear) {
				clear = true;
				bestScore = Infinity;
			}
			if (score < bestScore) {
				bestScore = score;
				best = s;
			}
		}
		if (!best) continue;
		placed.push(best.b);
		out.set(a.id, best.c);
	}
	return out;
}

/**
 * Label overlaps (B11c, measure): pairs of labels that overlap, plus labels over a block, each
 * counted once per thing covered, with a 1 px tolerance.
 */
export function labelOverlaps(labels: { id: string; box: Box }[], blocks: Box[]): { count: number; list: string[] } {
	const list: string[] = [];
	const shrink = (b: Box): Box => ({ ...b, x: b.x + 1, y: b.y + 1, w: Math.max(0, b.w - 2), h: Math.max(0, b.h - 2) });
	labels.forEach((l, i) => {
		const s = shrink(l.box);
		for (const m of labels.slice(i + 1)) if (overlap(s, m.box) > 0) list.push(`label of ${l.id} over label of ${m.id}`);
		for (const b of blocks) if (overlap(s, b) > 0) list.push(`label of ${l.id} over ${(b as Box & { what?: string }).what ?? 'a card'}`);
	});
	return { count: list.length, list };
}
