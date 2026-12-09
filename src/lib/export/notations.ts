/**
 * Simple and BPMN pictures (B41): the shapes, lanes and arrows the canvas draws in those views,
 * for buildInfographic's `notation` option. Sizes and colours follow StepNode.svelte,
 * LaneNode.svelte and app.css; text is wrapped with the export's own width estimate.
 * The Infographic picture does not use this file.
 */
import type { Node } from '@xyflow/svelte';
import type { LaneData, StepData, StepKind } from '$lib/types';
import type { KeyItemId } from '$lib/legend';
import type { ThemeColours } from '$lib/infographic';
import { NAME_ASIDE, THEMES } from '$lib/infographic';
import { laneTint } from '$lib/palette';
import { LOOP_DASH } from '$lib/loopbacks';
import { wrap } from '$lib/export/arrows';
import { gatewayMarker, gatewayOf } from '$lib/gateways';

export type PlainNotation = 'simple' | 'bpmn';

/** The canvas tokens (app.css) */
const INK = '#1C2B33';
const INK2 = '#52626A';
const SURFACE = '#FFFFFF';
const MOSS = '#009E73';
const SIGNAL = '#E69F00';
const ROUTE = '#0072B2';
const AMBER = '#FFF6E3';
const RULE = '#B9C5C0';

/** Frame colours for Simple and BPMN pictures: light, with the canvas ink and route blue */
export const PLAIN_THEME: ThemeColours = { ...THEMES.light, text: INK, text2: INK2, edge: ROUTE };

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const r1 = (v: number) => Math.round(v * 10) / 10;
const label = (n: Node) => String((n.data as StepData).label ?? '').trim();
const kindOf = (n: Node): StepKind => (n.data as StepData).kind ?? 'task';
const textW = (s: string, size: number, bold: boolean) => s.length * size * (bold ? 0.58 : 0.53);

/** BPMN draws the names of events, gateways and data objects under the shape */
export const nameBelow = (kind: StepKind, notation: PlainNotation) =>
	notation === 'bpmn' && (kind === 'start' || kind === 'end' || kind === 'decision' || kind === 'document');

const lines = (text: string, max: number, size: number, bold: boolean, n = 4) => (text ? wrap(text, max, size, bold, n) : []);

/** A Simple card's owner and system line: wraps as the canvas does (11.5 px, line height 1.3) */
const META_LH = 15;
const metaLines = (d: StepData, max: number) => lines([d.owner, d.system].filter(Boolean).join(', '), max, 11.5, false, 3);
const metaHeight = (ls: string[]) => (ls.length ? 3 + ls.length * META_LH : 0);

/**
 * A step's name as the Simple or BPMN picture draws it (B44): the full name, wrapped and cut with
 * an ellipsis as in that view. plainStep draws these lines and the map check reads them.
 */
export function plainNameLines(n: Node, notation: PlainNotation): string[] {
	const kind = kindOf(n);
	const name = label(n);
	if (notation === 'bpmn') return nameBelow(kind, notation) ? lines(name, 150, 12, true, 3) : lines(name, 126, 13, false);
	if (kind === 'start' || kind === 'end') return lines(name, 192, 13, true, 3);
	if (kind === 'decision') return lines(name, 92, 12.5, true, 3);
	if (kind === 'document') return lines(name, 142, 13.5, true, 2);
	return lines(name, kind === 'subprocess' ? 137 : 153, 13.5, true);
}

/** The visible shape's size, as the canvas draws it in that view */
export function plainSize(n: Node, notation: PlainNotation): { w: number; h: number } {
	const kind = kindOf(n);
	const d = n.data as StepData;
	if (notation === 'bpmn') {
		if (kind === 'start' || kind === 'end') return { w: 40, h: 40 };
		if (kind === 'decision') return { w: 52, h: 52 };
		if (kind === 'document') return { w: 38, h: 50 };
		const l = lines(label(n), 126, 13, false);
		return { w: 150, h: Math.max(80, 26 + l.length * 17) };
	}
	if (kind === 'start' || kind === 'end') {
		const l = lines(label(n), 192, 13, true, 3);
		const w = Math.min(232, Math.max(124, Math.max(0, ...l.map((x) => textW(x, 13, true))) + 40));
		return { w: Math.round(w), h: 22 + Math.max(1, l.length) * 17 };
	}
	if (kind === 'decision') return { w: 150, h: 100 };
	if (kind === 'document') return { w: 170, h: 70 };
	const inner = kind === 'subprocess' ? 137 : 153;
	const l = lines(label(n), inner, 13.5, true);
	const meta = metaLines(d, inner);
	const h = 20 + 3 + l.length * 17.5 + metaHeight(meta) + (kind === 'subprocess' ? 17 : 0);
	return { w: 184, h: Math.max(68, Math.round(h)) };
}

/** How far a step reaches beyond its shape, for the picture's bounds */
export function plainReach(n: Node, notation: PlainNotation, aside = false): { halfW: number; below: number } {
	const { w } = plainSize(n, notation);
	if (!nameBelow(kindOf(n), notation)) return { halfW: w / 2 + 14, below: 0 };
	const l = lines(label(n), 150, 12, true, 3);
	return { halfW: aside ? Math.max(w / 2, NAME_ASIDE + 156) : Math.max(w / 2, 80), below: 8 + l.length * 15 + 6 };
}

function textBlock(ls: string[], cx: number, top: number, lh: number, attrs: string) {
	return ls.map((l, i) => `<text x="${r1(cx)}" y="${r1(top + i * lh)}" ${attrs}>${esc(l)}</text>`).join('');
}

/** One step, centred on (cx, cy), in Simple or BPMN; `aside`: its name sits beside the arrow on its bottom side (B64) */
export function plainStep(n: Node, notation: PlainNotation, cx: number, cy: number, aside = false): string {
	const kind = kindOf(n);
	const d = n.data as StepData;
	const { w, h } = plainSize(n, notation);
	const x = cx - w / 2;
	const y = cy - h / 2;
	const out: string[] = [];
	if (notation === 'bpmn') {
		if (kind === 'start') out.push(`<circle cx="${r1(cx)}" cy="${r1(cy)}" r="19" fill="${SURFACE}" stroke="${MOSS}" stroke-width="2"/>`);
		else if (kind === 'end') out.push(`<circle cx="${r1(cx)}" cy="${r1(cy)}" r="17.75" fill="${SURFACE}" stroke="${INK}" stroke-width="4.5"/>`);
		else if (kind === 'decision') {
			out.push(
				`<polygon points="${r1(cx)},${r1(y + 1.5)} ${r1(x + 50.5)},${r1(cy)} ${r1(cx)},${r1(y + 50.5)} ${r1(x + 1.5)},${r1(cy)}" fill="${AMBER}" stroke="${INK}" stroke-width="1.5"/>` +
					gatewayMarker(gatewayOf(d), cx, cy, 8, `stroke="${INK}" stroke-width="3"`)
			);
		} else if (kind === 'document') {
			out.push(
				`<path d="M${r1(x + 1)} ${r1(y + 1)} H${r1(x + 27)} L${r1(x + 37)} ${r1(y + 11)} V${r1(y + 49)} H${r1(x + 1)} Z" fill="${SURFACE}" stroke="${INK}" stroke-width="1.5"/>` +
					`<path d="M${r1(x + 27)} ${r1(y + 1)} V${r1(y + 11)} H${r1(x + 37)}" fill="none" stroke="${INK}" stroke-width="1.5"/>`
			);
		} else {
			out.push(`<rect x="${r1(x + 0.75)}" y="${r1(y + 0.75)}" width="${r1(w - 1.5)}" height="${r1(h - 1.5)}" rx="12" fill="${SURFACE}" stroke="${INK}" stroke-width="1.5"/>`);
			const l = plainNameLines(n, notation);
			out.push(textBlock(l, cx, cy - 3 - ((l.length - 1) * 17) / 2, 17, `text-anchor="middle" dominant-baseline="central" font-size="13" font-weight="500" fill="${INK}"`));
			if (kind === 'subprocess') {
				out.push(
					`<rect x="${r1(cx - 6.5)}" y="${r1(y + h - 17)}" width="13" height="13" fill="none" stroke="${INK}" stroke-width="1.25"/>` +
						`<path d="M${r1(cx - 3.5)} ${r1(y + h - 10.5)} H${r1(cx + 3.5)} M${r1(cx)} ${r1(y + h - 14)} V${r1(y + h - 7)}" stroke="${INK}" stroke-width="1.25"/>`
				);
			}
		}
		if (nameBelow(kind, notation)) {
			const l = plainNameLines(n, notation);
			out.push(textBlock(l, aside ? cx + NAME_ASIDE : cx, y + h + 8 + 11, 15, `text-anchor="${aside ? 'start' : 'middle'}" font-size="12" font-weight="600" fill="${INK}"`));
		}
		return out.join('');
	}

	// Simple
	if (kind === 'start' || kind === 'end') {
		const l = plainNameLines(n, notation);
		out.push(`<rect x="${r1(x)}" y="${r1(y)}" width="${w}" height="${h}" rx="${r1(Math.min(h / 2, 999))}" fill="${kind === 'start' ? MOSS : INK}"/>`);
		out.push(textBlock(l, cx, cy - ((l.length - 1) * 17) / 2, 17, `text-anchor="middle" dominant-baseline="central" font-size="13" font-weight="600" fill="#FFFFFF"`));
	} else if (kind === 'decision') {
		out.push(`<polygon points="${r1(cx)},${r1(y + 2)} ${r1(x + 148)},${r1(cy)} ${r1(cx)},${r1(y + 98)} ${r1(x + 2)},${r1(cy)}" fill="${AMBER}" stroke="${SIGNAL}" stroke-width="2"/>`);
		// R14: a parallel (+) or inclusive (ring) decision is marked at the diamond's top, as on the canvas
		const g = gatewayOf(d);
		if (g !== 'exclusive') out.push(gatewayMarker(g, cx, y + 15, 4, `stroke="${INK}" stroke-width="2"`));
		const l = plainNameLines(n, notation);
		out.push(textBlock(l, cx, cy - ((l.length - 1) * 16) / 2, 16, `text-anchor="middle" dominant-baseline="central" font-size="12.5" font-weight="600" fill="${INK}"`));
	} else if (kind === 'document') {
		out.push(
			`<path d="M${r1(x + 1)} ${r1(y + 1)} H${r1(x + 169)} V${r1(y + 58)} C${r1(x + 130)} ${r1(y + 46)} ${r1(x + 110)} ${r1(y + 74)} ${r1(x + 70)} ${r1(y + 62)} S${r1(x + 25)} ${r1(y + 52)} ${r1(x + 1)} ${r1(y + 62)} Z" fill="${SURFACE}" stroke="${INK}" stroke-width="1.5"/>`
		);
		const l = plainNameLines(n, notation);
		out.push(textBlock(l, cx, cy - 5 - ((l.length - 1) * 17.5) / 2, 17.5, `text-anchor="middle" dominant-baseline="central" font-size="13.5" font-weight="600" fill="${INK}"`));
	} else {
		out.push(
			`<rect x="${r1(x + 3)}" y="${r1(y + 3)}" width="${w}" height="${h}" rx="6" fill="${INK}" fill-opacity="0.08"/>` +
				`<rect x="${r1(x + 0.75)}" y="${r1(y + 0.75)}" width="${r1(w - 1.5)}" height="${r1(h - 1.5)}" rx="6" fill="${SURFACE}" stroke="${INK}" stroke-width="1.5"/>`
		);
		const sub = kind === 'subprocess';
		if (sub) out.push(`<path d="M${r1(x + 8.75)} ${r1(y + 0.75)} V${r1(y + h - 0.75)} M${r1(x + w - 8.75)} ${r1(y + 0.75)} V${r1(y + h - 0.75)}" stroke="${INK}" stroke-width="1.5"/>`);
		const tx = x + (sub ? 22 : 14);
		const l = plainNameLines(n, notation);
		const meta = metaLines(d, sub ? 137 : 153);
		const blockH = l.length * 17.5 + metaHeight(meta) + (sub ? 17 : 0);
		let top = cy - blockH / 2 + 13;
		out.push(textBlock(l, tx, top, 17.5, `font-size="13.5" font-weight="600" fill="${INK}"`));
		top += l.length * 17.5;
		if (meta.length) {
			out.push(textBlock(meta, tx, top + 1, META_LH, `font-size="11.5" fill="${INK2}"`));
			top += metaHeight(meta);
		}
		if (sub) out.push(`<text x="${r1(tx)}" y="${r1(top + 1)}" font-size="11" font-weight="500" fill="${ROUTE}">Opens another map</text>`);
	}
	return out.join('');
}

/** A lane in Simple and BPMN: a pastel band and a name column, as LaneNode draws it */
export function plainLane(lane: Node, index: number, lx: number, x1: number, laneCol: number, lh: number, names: string[]): { body: string; head: string } {
	const tint = laneTint((lane.data as LaneData).tint ?? index);
	const ly = lane.position.y;
	const text = names
		.map(
			(l, j) =>
				`<text transform="translate(${r1(lx + laneCol / 2 + (j - (names.length - 1) / 2) * 18)} ${ly + lh / 2}) rotate(-90)" text-anchor="middle" dominant-baseline="central" ` +
				`font-size="15" font-weight="600" fill="${INK}">${esc(l)}</text>`
		)
		.join('');
	const head =
		`<rect x="${r1(lx)}" y="${ly}" width="${laneCol}" height="${lh}" fill="${tint.fill}"/>` +
		`<path d="M${r1(lx + laneCol)} ${ly} V${ly + lh}" stroke="${tint.edge}"/>` +
		text;
	const body =
		`<rect x="${r1(lx)}" y="${ly}" width="${r1(x1 - lx)}" height="${lh}" fill="${tint.fill}" fill-opacity="0.55"/>` +
		`<path d="M${r1(lx)} ${ly} H${r1(x1)} M${r1(lx)} ${ly + lh} H${r1(x1)}" stroke="${tint.edge}"/>`;
	return { body, head };
}

/** The lane key chip colours in Simple and BPMN */
export const plainLaneChip = (lane: Node, index: number) => laneTint((lane.data as LaneData).tint ?? index);

/** An arrow label in Simple and BPMN: a white pill with the canvas rule colour */
export function plainEdgeLabel(text: string, mx: number, my: number): string {
	const w = textW(text, 12, true) + 18;
	return (
		`<rect x="${r1(mx - w / 2)}" y="${r1(my - 10)}" width="${r1(w)}" height="20" rx="10" fill="${SURFACE}" stroke="${RULE}"/>` +
		`<text x="${r1(mx)}" y="${r1(my)}" text-anchor="middle" dominant-baseline="central" font-size="12" font-weight="600" fill="${INK}">${esc(text)}</text>`
	);
}

/** A key symbol in Simple or BPMN (as KindIcon.svelte), in a 32 x 24 box centred on (cx, cy) */
export function plainGlyph(id: KeyItemId, notation: PlainNotation, cx: number, cy: number): string {
	const X = (v: number) => r1(cx - 16 + v);
	const Y = (v: number) => r1(cy - 12 + v);
	const line = `fill="${SURFACE}" stroke="${INK}" stroke-width="1.4"`;
	if (id === 'dashed') {
		return `<path d="M${X(3)} ${Y(12)} H${X(23)}" fill="none" stroke="${INK}" stroke-width="1.8" stroke-dasharray="4 3"/><path d="M${X(21)} ${Y(7.5)} L${X(29)} ${Y(12)} L${X(21)} ${Y(16.5)} Z" fill="${INK}"/>`;
	}
	if (id === 'loopback') {
		return `<circle cx="${X(6)}" cy="${Y(12)}" r="3.2" fill="${SURFACE}" stroke="${INK}" stroke-width="1.6"/><path d="M${X(12)} ${Y(12)} H${X(22)}" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round" stroke-dasharray="${LOOP_DASH}"/><path d="M${X(21)} ${Y(7.5)} L${X(29)} ${Y(12)} L${X(21)} ${Y(16.5)} Z" fill="${INK}"/>`;
	}
	if (id === 'default') {
		return `<path d="M${X(3)} ${Y(12)} H${X(23)}" fill="none" stroke="${INK}" stroke-width="1.8"/><path d="M${X(5)} ${Y(17)} L${X(11)} ${Y(7)}" stroke="${INK}" stroke-width="1.8"/><path d="M${X(21)} ${Y(7.5)} L${X(29)} ${Y(12)} L${X(21)} ${Y(16.5)} Z" fill="${INK}"/>`;
	}
	if (id === 'alternatives') return '';
	if (notation === 'bpmn') {
		switch (id) {
			case 'start':
				return `<circle cx="${X(16)}" cy="${Y(12)}" r="8" fill="${SURFACE}" stroke="${MOSS}" stroke-width="1.8"/>`;
			case 'end':
				return `<circle cx="${X(16)}" cy="${Y(12)}" r="7" fill="${SURFACE}" stroke="${INK}" stroke-width="3"/>`;
			case 'decision':
			case 'parallel':
			case 'inclusive':
				return `<polygon points="${X(16)},${Y(3)} ${X(25)},${Y(12)} ${X(16)},${Y(21)} ${X(7)},${Y(12)}" fill="${AMBER}" stroke="${INK}" stroke-width="1.4"/>` + gatewayMarker(id === 'decision' ? 'exclusive' : id, cx, cy, 3, `stroke="${INK}" stroke-width="1.4"`);
			case 'document':
				return `<path d="M${X(10)} ${Y(3)} H${X(19)} L${X(23)} ${Y(7)} V${Y(21)} H${X(10)} Z" ${line}/><path d="M${X(19)} ${Y(3)} V${Y(7)} H${X(23)}" fill="none" stroke="${INK}" stroke-width="1.4"/>`;
			case 'subprocess':
				return `<rect x="${X(4)}" y="${Y(5)}" width="24" height="14" rx="3.5" ${line}/><rect x="${X(13.5)}" y="${Y(13)}" width="5" height="5" rx="0.5" ${line}/>`;
		}
	}
	switch (id) {
		case 'start':
			return `<rect x="${X(3)}" y="${Y(6)}" width="26" height="12" rx="6" fill="${MOSS}" stroke="${MOSS}" stroke-width="1.4"/>`;
		case 'end':
			return `<rect x="${X(3)}" y="${Y(6)}" width="26" height="12" rx="6" fill="${INK}" stroke="${INK}" stroke-width="1.4"/>`;
		case 'decision':
		case 'parallel':
		case 'inclusive':
			return `<polygon points="${X(16)},${Y(3)} ${X(29)},${Y(12)} ${X(16)},${Y(21)} ${X(3)},${Y(12)}" fill="${AMBER}" stroke="${SIGNAL}" stroke-width="1.8"/>` + (id === 'decision' ? '' : gatewayMarker(id, cx, cy, 2.8, `stroke="${INK}" stroke-width="1.4"`));
		case 'document':
			return `<path d="M${X(4)} ${Y(4)} H${X(28)} V${Y(17)} C${X(22)} ${Y(14)} ${X(18)} ${Y(22)} ${X(11)} ${Y(19)} S${X(6)} ${Y(17)} ${X(4)} ${Y(19)} Z" ${line}/>`;
		case 'subprocess':
			return `<rect x="${X(3)}" y="${Y(5)}" width="26" height="14" rx="2" ${line}/><path d="M${X(7)} ${Y(5)} V${Y(19)} M${X(25)} ${Y(5)} V${Y(19)}" stroke="${INK}" stroke-width="1.4"/>`;
	}
	return '';
}
