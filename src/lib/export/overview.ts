/**
 * The Overview as a picture (B14): one card per phase, as in the Overview view, with every step
 * listed (no "and 3 more"), the counts and the lanes involved, framed the Waypoint way (title,
 * footer, Draft marker: frame.ts). Cards run left to right with arrows between them and wrap
 * onto more rows when that makes the picture larger on a 16:9 slide. No arrows between steps:
 * it is a summary for slides, not the map.
 */
import type { ProcessMeta } from '$lib/types';
import type { PhaseCard } from '$lib/overview';
import { cardSummary } from '$lib/overview';
import { esc, fit, wrap, type Infographic } from '$lib/export/infographic';
import { framePicture } from '$lib/export/frame';
import { PLAIN_THEME } from '$lib/export/notations';
import type { FrameOptions } from '$lib/export/styles';

/** Card width, inner padding, gap between cards (the arrow sits in it), gap between rows */
const CW = 260;
const CP = 16;
const GAP = 40;
const RGAP = 28;
/** Step names on the cards: the size the readability line reports for the Overview */
export const OVERVIEW_NAME_SIZE = 14;
const ITEM_LH = 17.5;
const ITEM_GAP = 6;
const NUM_W = 30;
const NAME_LH = 18;
const LANE_LH = 18;
/** What framePicture adds around the cards, for choosing the rows (title with a purpose line, two footer lines) */
const FRAME_W = 72;
const FRAME_H = 72 + 88 + 52;
const SLIDE = { w: 960, h: 540 };

const r1 = (v: number) => Math.round(v * 10) / 10;

interface Laid {
	card: PhaseCard;
	name: string[];
	items: { number: string; lines: string[]; kind: string }[];
	lanes: string[];
	h: number;
}

function layCard(card: PhaseCard): Laid {
	const inner = CW - CP * 2;
	const name = wrap(card.label || ' ', card.id ? inner - 34 : inner, 15, true, 2);
	const items = card.items.map((it) => ({ number: it.number ?? '', lines: wrap(it.label || ' ', inner - NUM_W, OVERVIEW_NAME_SIZE, false, 3), kind: it.kind }));
	const lanes = card.lanes.map((l) => fit(l.label || 'Lane', inner - 16, 12, false));
	let h = CP + Math.max(26, name.length * NAME_LH) + 8 + 16 + 12;
	h += items.length ? items.reduce((s, it) => s + it.lines.length * ITEM_LH + ITEM_GAP, 0) : 20;
	if (lanes.length) h += 12 + lanes.length * LANE_LH;
	return { card, name, items, lanes, h: Math.ceil(h + CP) };
}

/** Rows of cards: the column count that draws the picture largest on a 16:9 slide */
function rowsFor(laid: Laid[]): Laid[][] {
	let best: { scale: number; rows: Laid[][] } | null = null;
	for (let cols = laid.length; cols >= 1; cols--) {
		const rows: Laid[][] = [];
		for (let i = 0; i < laid.length; i += cols) rows.push(laid.slice(i, i + cols));
		const w = cols * CW + (cols - 1) * GAP + FRAME_W;
		const h = rows.reduce((s, r) => s + Math.max(...r.map((c) => c.h)), 0) + (rows.length - 1) * RGAP + FRAME_H;
		const scale = Math.min(SLIDE.w / w, SLIDE.h / h);
		if (!best || scale > best.scale + 1e-9) best = { scale, rows };
	}
	return best?.rows ?? [];
}

function drawCard(l: Laid, x: number, y: number, h: number): string {
	const t = PLAIN_THEME;
	const c = l.card;
	const out: string[] = [
		`<rect x="${x}" y="${y}" width="${CW}" height="${h}" rx="10" fill="#FFFFFF" stroke="#C9D3DA"${c.id ? '' : ' stroke-dasharray="5 4"'}/>`
	];
	let ty = y + CP;
	const nx = c.id ? x + CP + 34 : x + CP;
	if (c.id) {
		out.push(`<circle cx="${x + CP + 13}" cy="${ty + 13}" r="13" fill="${t.text}"/>`);
		out.push(`<text x="${x + CP + 13}" y="${ty + 13}" text-anchor="middle" dominant-baseline="central" font-size="13" font-weight="800" fill="#FFFFFF">${esc(c.letter)}</text>`);
	}
	const nameH = Math.max(26, l.name.length * NAME_LH);
	l.name.forEach((line, i) => {
		const ly = ty + nameH / 2 + (i - (l.name.length - 1) / 2) * NAME_LH;
		out.push(`<text x="${nx}" y="${r1(ly)}" dominant-baseline="central" font-size="15" font-weight="700" fill="${t.text}">${esc(line)}</text>`);
	});
	ty += nameH + 8;
	out.push(`<text x="${x + CP}" y="${r1(ty + 12)}" font-size="12.5" fill="${t.text2}">${esc(fit(cardSummary(c), CW - CP * 2, 12.5, false))}</text>`);
	ty += 16 + 12;
	if (!l.items.length) {
		out.push(`<text x="${x + CP}" y="${r1(ty + 13)}" font-size="13" font-style="italic" fill="${t.text2}">No steps in this phase yet</text>`);
		ty += 20;
	}
	for (const it of l.items) {
		const quiet = it.kind === 'decision' || it.kind === 'document' || it.kind === 'start' || it.kind === 'end';
		if (it.number) out.push(`<text x="${x + CP}" y="${r1(ty + 13)}" font-size="12.5" font-weight="700" fill="${t.text2}">${esc(it.number)}</text>`);
		it.lines.forEach((line, i) =>
			out.push(
				`<text x="${x + CP + NUM_W}" y="${r1(ty + 13 + i * ITEM_LH)}" font-size="${OVERVIEW_NAME_SIZE}"${quiet ? ` font-style="italic" fill="${t.text2}"` : ` fill="${t.text}"`}>${esc(line)}</text>`
			)
		);
		ty += it.lines.length * ITEM_LH + ITEM_GAP;
	}
	if (l.lanes.length) {
		ty += 12;
		l.lanes.forEach((label, i) => {
			const ly = ty + i * LANE_LH + 9;
			out.push(`<circle cx="${x + CP + 4.5}" cy="${r1(ly)}" r="4.5" fill="${c.lanes[i].colour}"/>`);
			out.push(`<text x="${x + CP + 16}" y="${r1(ly)}" dominant-baseline="central" font-size="12" fill="${t.text2}">${esc(label)}</text>`);
		});
	}
	return out.join('');
}

export function buildOverview(meta: ProcessMeta, cards: PhaseCard[], opts: FrameOptions): Infographic {
	const laid = cards.map(layCard);
	const rows = rowsFor(laid);
	const cols = Math.max(1, ...rows.map((r) => r.length));
	const width = cols * CW + (cols - 1) * GAP;
	const parts: string[] = [];
	let y = 0;
	for (const row of rows) {
		const h = Math.max(...row.map((c) => c.h));
		row.forEach((l, i) => {
			const x = i * (CW + GAP);
			parts.push(drawCard(l, x, y, h));
			const next = row[i + 1];
			if (next && l.card.id && next.card.id) {
				const ax = x + CW + 8;
				const ay = y + CP + 13;
				parts.push(`<path d="M${ax} ${ay}h${GAP - 18}m-6 -6l6 6l-6 6" fill="none" stroke="${PLAIN_THEME.text2}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`);
			}
		});
		y += h + RGAP;
	}
	const height = Math.max(0, y - RGAP);
	return framePicture(meta, { svg: `<g class="wp-overview">${parts.join('')}</g>`, width, height }, opts);
}
