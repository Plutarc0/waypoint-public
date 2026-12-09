/**
 * Arrows as the canvas and every picture draw them (B78, split from infographic.ts): text sizes and
 * name lines, the shapes' boxes and the names under them, and `arrowRoutes()`. The canvas imports
 * only this module, so the picture builder (infographic.ts) loads when a picture is made.
 */
import type { Edge, Node } from '@xyflow/svelte';
import type { StepData } from '$lib/types';
import { INFO_SIZE, LABEL_BELOW, NAME_ASIDE, START_RING, formOf, namesAside } from '$lib/infographic';
import { LANE_H, PHASE_HEAD, lanesOf, phasesOf, sizeOf } from '$lib/util';
import { boxAt, type Box, type Form, type Point, type Side } from '$lib/geometry';
import { bordersOf, drawnPoints, linksOf, onOutline, routeAll, type Obstacle } from '$lib/router';
import { backEdges } from '$lib/graph';
import { nameBelow, plainNameLines, plainReach, plainSize, type PlainNotation } from '$lib/export/notations';
import { placeLabels, type LabelAsk } from '$lib/labels';

export const esc = (s: string) =>
	s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const r1 = (v: number) => Math.round(v * 10) / 10;

/** Rough text width for wrapping; good enough for the fonts in FONT. */
export const textWidth = (s: string, size: number, bold = false) => s.length * size * (bold ? 0.58 : 0.53);

export function fit(s: string, max: number, size: number, bold: boolean) {
	if (textWidth(s, size, bold) <= max) return s;
	let out = s;
	while (out.length > 1 && textWidth(out + '…', size, bold) > max) out = out.slice(0, -1);
	return out.trimEnd() + '…';
}

/** Word-wraps text into at most `lines` lines, ending with an ellipsis if cut. */
export function wrap(text: string, max: number, size: number, bold: boolean, lines: number): string[] {
	const words = text.trim().split(/\s+/).filter(Boolean);
	const out: string[] = [];
	let line = '';
	for (let i = 0; i < words.length; i++) {
		const w = words[i];
		const next = line ? `${line} ${w}` : w;
		if (textWidth(next, size, bold) <= max) {
			line = next;
			continue;
		}
		if (line) out.push(line);
		line = w;
		if (out.length === lines - 1) {
			// Last line: take everything left and trim it to fit
			out.push(fit(words.slice(i).join(' '), max, size, bold));
			return out;
		}
	}
	if (line) out.push(out.length === lines - 1 || textWidth(line, size, bold) > max ? fit(line, max, size, bold) : line);
	return out.slice(0, lines);
}

// Name layout -----------------------------------------------------------------
// The one place that decides how names are drawn. buildInfographic() draws these
// lines, and checkMap() (src/lib/check.ts) uses the same functions to list the
// names that are cut, so the warnings and `npm run measure` always agree.

/** Lines on a step card before the name is cut */
export const CARD_LINES = 3;
/** Lines under a circle or diamond, and for a lane or phase name */
export const NAME_LINES = 2;

const squash = (s: string) => s.trim().split(/\s+/).filter(Boolean).join(' ');

/** The name the infographic draws for a step: its short name when set, else its name */
export const shownName = (d: Pick<StepData, 'label' | 'shortLabel'>) => squash(d.shortLabel || '') || squash(d.label || '');

/** True when the drawn lines do not show the whole text */
export const isCut = (lines: string[], text: string) => squash(lines.join(' ')) !== squash(text);

/** A step's name as drawn: wrapped on cards and under shapes, one line on documents */
export function stepNameLines(d: Pick<StepData, 'kind' | 'label' | 'shortLabel'>): string[] {
	const name = shownName(d) || ' ';
	if (LABEL_BELOW.includes(d.kind)) return wrap(name, 160, 13, true, NAME_LINES);
	const { w } = INFO_SIZE[d.kind] ?? INFO_SIZE.task;
	if (d.kind === 'document') return [fit(name, w - 62, 13, true)];
	return wrap(name, w - 73 - 3 - 14, 14, true, CARD_LINES);
}

/** A lane's name as drawn: up to two lines along the lane's height */
export const laneNameLines = (label: string, laneHeight: number) => wrap(label || 'Lane', laneHeight - 24, 15, true, NAME_LINES);

/** A phase's name as drawn in the room it has: up to two lines */
export const phaseNameLines = (label: string, room: number) => wrap(label || ' ', room, 15, true, NAME_LINES);

/** The drawing's extent in canvas coordinates: steps (with names underneath), lanes and phases plus margins */
export function contentBox(nodes: Node[], plain?: PlainNotation, aside: Set<string> = new Set()): { x0: number; x1: number; y0: number; y1: number } {
	const steps = nodes.filter((n) => n.type === 'step');
	let minX = Infinity,
		minY = Infinity,
		maxX = -Infinity,
		maxY = -Infinity;
	for (const s of steps) {
		const kind = (s.data as StepData).kind;
		const { w: cw, h: ch } = sizeOf(s);
		const { w, h } = plain ? plainSize(s, plain) : (INFO_SIZE[kind] ?? INFO_SIZE.task);
		const b = boxAt(s.position.x + cw / 2, s.position.y + ch / 2, w, h);
		const below = LABEL_BELOW.includes(kind);
		const reach = plain ? plainReach(s, plain, aside.has(s.id)) : null;
		const halfW = reach ? reach.halfW : below ? Math.max(b.w / 2, 80) : b.w / 2 + 14;
		minX = Math.min(minX, b.cx - halfW);
		maxX = Math.max(maxX, b.cx + (aside.has(s.id) ? Math.max(halfW, NAME_ASIDE + 166) : halfW));
		minY = Math.min(minY, b.y - 14);
		maxY = Math.max(maxY, b.y + b.h + (reach ? reach.below : below ? 46 : 0));
	}
	if (!steps.length) {
		minX = 0;
		minY = 0;
		maxX = 480;
		maxY = 160;
	}
	const lanes = lanesOf(nodes);
	if (lanes.length) {
		minY = Math.min(minY, lanes[0].position.y);
		const last = lanes[lanes.length - 1];
		maxY = Math.max(maxY, last.position.y + (last.height ?? LANE_H));
	}
	const phases = phasesOf(nodes);
	if (phases.length) {
		minY = Math.min(minY, phases[0].position.y);
		maxY = Math.max(maxY, ...phases.map((ph) => ph.position.y + (ph.height ?? 0)));
	}
	return { x0: minX - 36, x1: maxX + 36, y0: minY, y1: maxY };
}

/** The part of a phase inside the drawing and the room for its name; null when it is too narrow to draw */
export function phaseSpan(ph: Node, x0: number, x1: number): { px0: number; px1: number; room: number } | null {
	const px0 = Math.max(ph.position.x, x0);
	const px1 = Math.min(ph.position.x + (ph.width ?? 0), x1);
	return px1 - px0 < 60 ? null : { px0, px1, room: px1 - px0 - 60 };
}

/**
 * The names the infographic draws under start, end and decision shapes, as boxes tied to their
 * shape (B11): arrows go round other shapes' names, as they go round shapes. A name moved aside
 * (`namesAside`, B11b) starts NAME_ASIDE px right of the shape's centre.
 */
export function nameBoxes(nodes: Node[], box: Map<string, Box>, aside: Set<string> = new Set()): Obstacle[] {
	const out: Obstacle[] = [];
	for (const s of nodes) {
		const d = s.data as StepData;
		const b = box.get(s.id);
		if (s.type !== 'step' || !b || !LABEL_BELOW.includes(d.kind)) continue;
		const lines = stepNameLines(d);
		if (!lines.length) continue;
		const w = Math.max(...lines.map((l) => textWidth(l, 13, true))) + 6;
		const x = aside.has(s.id) ? b.cx + NAME_ASIDE : b.cx - w / 2;
		out.push({ x, y: b.y + b.h, w, h: 10 + lines.length * 16 + 4, cx: x + w / 2, cy: b.y + b.h + (14 + lines.length * 16) / 2, owner: b });
	}
	return out;
}

/** A route as drawn: its points with both ends on the shapes' outlines, its two ends and sides (B11b) */
export interface DrawnRoute {
	pts: Point[];
	s: Point;
	t: Point;
	ss: Side;
	ts: Side;
	/** Centre of the arrow's label, when it has one and it sits on the line (B11c: placeLabels) */
	label?: Point;
}

/** An arrow label's text and pill size in that notation (B11c), as the picture draws it */
export function labelSize(label: string, plain: PlainNotation | null): { text: string; w: number; h: number } {
	const text = fit(label, 140, 12, true);
	return { text, w: textWidth(text, 12, true) + (plain ? 18 : 20), h: plain ? 20 : 22 };
}

/**
 * Shapes whose name moves beside the arrow on their bottom side, in this view (B11b; BPMN since B64).
 * Simple draws no names under shapes.
 */
export function asideFor(nodes: Node[], edges: Edge[], plain: PlainNotation | null): Set<string> {
	return plain ? namesAside(nodes, edges, (k) => nameBelow(k, plain)) : namesAside(nodes, edges);
}

/** The names Simple and BPMN draw under a shape (start, end, decision, document); one moved aside starts NAME_ASIDE px right of the centre (B64) */
export function plainNameBoxes(nodes: Node[], box: Map<string, Box>, plain: PlainNotation, aside: Set<string> = new Set()): Obstacle[] {
	const out: Obstacle[] = [];
	for (const s of nodes) {
		const b = box.get(s.id);
		if (s.type !== 'step' || !b || !nameBelow((s.data as StepData).kind, plain)) continue;
		const lines = plainNameLines(s, plain);
		if (!lines.length) continue;
		const w = Math.max(...lines.map((l) => textWidth(l, 12, true))) + 6;
		const h = 8 + lines.length * 15 + 4;
		const x = aside.has(s.id) ? b.cx + NAME_ASIDE : b.cx - w / 2;
		out.push({ x, y: b.y + b.h, w, h, cx: x + w / 2, cy: b.y + b.h + h / 2, owner: b });
	}
	return out;
}

/**
 * What an arrow label must never cover (B11c): the cards, the names under shapes (their `owner`
 * is the shape's box), the lane name strips (52 px, as the canvas draws them) and the phase name
 * strips; `id` is the step, lane or phase, for measure's listing.
 */
export function labelBlocks(nodes: Node[], box: Map<string, Box>, plain: PlainNotation | null, aside: Set<string> = new Set()): (Obstacle & { id?: string })[] {
	const strip = (n: Node, w: number, h: number) => ({ ...boxAt(n.position.x + w / 2, n.position.y + h / 2, w, h), id: n.id });
	return [
		...[...box].map(([id, b]) => ({ ...b, id })),
		...(plain ? plainNameBoxes(nodes, box, plain, aside) : nameBoxes(nodes, box, aside)),
		...lanesOf(nodes).map((l) => strip(l, 52, l.height ?? LANE_H)),
		...phasesOf(nodes).map((p) => strip(p, p.width ?? 0, PHASE_HEAD))
	];
}

/** Each step's shape box as the picture draws it in that notation, centred where the step sits (the canvas draws the same, B26) */
export function shapeBoxes(nodes: Node[], plain: PlainNotation | null): Map<string, Box> {
	const box = new Map<string, Box>();
	for (const s of nodes) {
		if (s.type !== 'step') continue;
		const { w: cw, h: ch } = sizeOf(s);
		const { w, h } = plain ? plainSize(s, plain) : (INFO_SIZE[(s.data as StepData).kind] ?? INFO_SIZE.task);
		box.set(s.id, boxAt(s.position.x + cw / 2, s.position.y + ch / 2, w, h));
	}
	return box;
}

/**
 * Every arrow as the picture draws it (B11, B11b): all routed together round the shapes and the
 * names under them (`routeAll`), ends on the shapes' outlines. The editor draws the same routes.
 */
export function arrowRoutes(nodes: Node[], edges: Edge[], plain: PlainNotation | null, jump: boolean, shapes = shapeBoxes(nodes, plain), opts: { quick?: boolean; aside?: Set<string>; only?: Set<string> } = {}): Map<string, DrawnRoute> {
	const quick = !!opts.quick;
	const kinds = new Map(nodes.filter((n) => n.type === 'step').map((n) => [n.id, (n.data as StepData).kind]));
	// Arrows meet a shape where it is drawn: in Infographic a start event's outer ring (B70)
	const box = plain ? shapes : new Map([...shapes].map(([id, b]) => [id, kinds.get(id) === 'start' ? boxAt(b.cx, b.cy, b.w + 2 * START_RING, b.h + 2 * START_RING) : b]));
	// Arrows go round the names under shapes in every view (B64: Simple and BPMN too)
	// B82: the editor passes the set it works out anyway
	const aside = opts.aside ?? asideFor(nodes, edges, plain);
	// Names sit where they are drawn (under the shape itself), owned by the box the arrows use
	const ownerId = new Map([...shapes].map(([id, b]) => [b, id]));
	const names = (plain ? plainNameBoxes(nodes, shapes, plain, aside) : nameBoxes(nodes, shapes, aside)).map((n) => (n.owner && ownerId.has(n.owner) ? { ...n, owner: box.get(ownerId.get(n.owner)!)! } : n));
	const obstacles: Obstacle[] = [...box.values(), ...names];
	// B83 (D112): `only` routes just these lines (a drag frame); loop-backs are still found from every line
	const live = edges.filter((e) => box.has(e.source) && box.has(e.target) && (!opts.only || opts.only.has(e.id)));
	const back = backEdges(nodes, edges);
	const form = (id: string): Form => formOf(kinds.get(id)!, plain ?? 'infographic');
	// A lone target end on a shape drawn as a box may slide along its side for a full last piece (B70); ends on diamonds and circles sit at a tip (B74)
	const routed = routeAll(linksOf(live, back, jump), box, obstacles, bordersOf(nodes), form, quick);
	const out = new Map<string, DrawnRoute>();
	for (const e of live) {
		const r = routed.get(e.id)!;
		const sb = box.get(e.source)!;
		const tb = box.get(e.target)!;
		const s = onOutline(r.s, sb, r.ss, form(e.source));
		const t = onOutline(r.t, tb, r.ts, form(e.target));
		const pts = jump && back.has(e.id) ? [s, r.pts[1]] : drawnPoints(r, sb, form(e.source), tb, form(e.target));
		out.set(e.id, { pts, s, t, ss: r.ss, ts: r.ts });
	}
	// Labels on the lines (B11c), placed together; Jump labels sit beyond their stubs instead
	const asks: LabelAsk[] = [];
	for (const e of live) {
		if (!e.label || (jump && back.has(e.id))) continue;
		const { w, h } = labelSize(String(e.label), plain);
		asks.push({ id: e.id, pts: out.get(e.id)!.pts, w, h, early: kinds.get(e.source) === 'decision' && !back.has(e.id), beside: plain === 'bpmn' });
	}
	if (asks.length) {
		const lines = [...out].map(([id, r]) => ({ id, pts: r.pts }));
		for (const [id, c] of placeLabels(asks, labelBlocks(nodes, shapes, plain, aside), lines)) out.get(id)!.label = c;
	}
	return out;
}
