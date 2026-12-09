/**
 * Infographic export: a self-contained SVG drawn with the same shapes, sizes and
 * colours as the editor's infographic view, plus static and interactive HTML
 * wrappers for embedding (SharePoint pages, intranet, Confluence, email, slides).
 */
import type { Edge, Node } from '@xyflow/svelte';
import type { InfoTheme, LaneData, Notation, ProcessMeta, StepData, StepKind } from '$lib/types';
import { ICONS, iconFor } from '$lib/icons';
import { LABEL_BELOW, NAME_ASIDE, THEMES, colourFor, laneIndexByStep, stepNumbers } from '$lib/infographic';
import { LANE_H, PHASE_HEAD, STATUS_LABEL, laneAt, lanesOf, phaseLetter, phasesOf } from '$lib/util';
import { defaultSlash, midpoint, roundedPath } from '$lib/geometry';
import { backEdges } from '$lib/graph';
import { JUMP_STUB, LOOP_DASH, RING_R, bpmnDotted, jumpText, outward, type LoopBacks } from '$lib/loopbacks';
import { keyItems, type KeyItemId } from '$lib/legend';
import { gatewayOf, takesDefault } from '$lib/gateways';
import { descriptionBlocks, type DescBlock } from '$lib/description';
import { PLAIN_THEME, plainEdgeLabel, plainGlyph, plainLane, plainLaneChip, plainStep, type PlainNotation } from '$lib/export/notations';
// B78: the arrows and text helpers live in arrows.ts (the canvas loads only that); pictures keep importing them from here
import { phaseSpan, esc, r1, textWidth, fit, shownName, isCut, stepNameLines, laneNameLines, phaseNameLines, contentBox, asideFor, shapeBoxes, arrowRoutes } from '$lib/export/arrows';
export * from '$lib/export/arrows';

/**
 * Exports use system fonts on purpose (B43, measured 2026-12-04): a file carries no web font, so
 * 'Public Sans' only applies where it is installed and Windows draws Segoe UI. The app's own
 * 'Public Sans Variable' is left out so the preview shows what the files show: a PNG is drawn
 * from the SVG as an image, which cannot see the page's web fonts, and the SVG and HTML files are
 * opened elsewhere. The canvas keeps Public Sans Variable.
 */
export const FONT = "'Public Sans', 'Segoe UI', system-ui, -apple-system, Helvetica, Arial, sans-serif";

export interface InfographicOptions {
	theme: InfoTheme;
	title: boolean;
	legend: boolean;
	/** Adds focusable step groups for the interactive HTML */
	interactive?: boolean;
	/** Keeps ids unique when several infographics share a page */
	idPrefix?: string;
	/** Step numbers to show ("7", "9a"); worked out from the given steps when omitted */
	numbers?: Record<string, string>;
	/** Key for the shapes and line styles the map uses (see legend.ts). On unless set to false */
	shapeKey?: boolean;
	/** Footer with version, status, date and owner. On unless set to false */
	footer?: boolean;
	/** "Draft" or "In review" marker in the top right corner for unpublished maps. On unless set to false */
	statusMark?: boolean;
	/** What part of the map is shown, added to the footer, e.g. "Phase C only: Decision" or "Path: Category 4" */
	scope?: string;
	/** Link to the live map, added to the footer. Off unless given (see liveMapUrl) */
	liveUrl?: string;
	/**
	 * The look of the map itself (B41): Infographic unless set. Simple and BPMN draw the canvas's
	 * shapes, lanes and arrows for that view (notations.ts), always light, without step numbers;
	 * title, keys, footer, marker, phases and the interactive embed work the same for all three.
	 */
	notation?: Notation;
	/** Loop-backs (B10): the whole dotted line (the default) or a labelled stub at each end */
	loopBacks?: LoopBacks;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** British short date, "2 Dec 2026", in the viewer's time zone; empty if the date is missing or invalid */
export function shortDate(iso: string): string {
	const d = new Date(iso);
	return iso && !isNaN(d.getTime()) ? `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}` : '';
}

/**
 * The footer's parts: "Version 3", "Published", "updated 2 Dec 2026",
 * "owner HR/Employee Relations", then the scope if any. The date is the last
 * content change (`updatedAt`), not the time of export. Empty parts are left out.
 */
export function footerParts(meta: ProcessMeta, scope?: string): string[] {
	const date = shortDate(meta.updatedAt);
	return [
		`Version ${meta.version}`,
		STATUS_LABEL[meta.status] ?? meta.status,
		date && `updated ${date}`,
		meta.owner.trim() && `owner ${meta.owner.trim()}`,
		scope?.trim()
	].filter((s): s is string => !!s);
}

/** The footer as one line: "Version 3 · Published · updated 2 Dec 2026 · owner HR" */
export const footerText = (meta: ProcessMeta, scope?: string) => footerParts(meta, scope).join(' · ');

/**
 * The live map link for exports: the base URL from VITE_LIVE_MAP_BASE_URL plus
 * `/?map=<id>`. Not set by default (there is no hosted Waypoint yet), so exports
 * carry no link until it is configured.
 */
export function liveMapUrl(id: string, base: string | undefined = import.meta.env.VITE_LIVE_MAP_BASE_URL): string | undefined {
	const b = base?.trim().replace(/\/+$/, '');
	return b && /^https?:\/\//i.test(b) ? `${b}/?map=${encodeURIComponent(id)}` : undefined;
}

/** Breaks the footer between its parts so it never runs off a narrow picture */
export function footerLines(parts: string[], max: number, size: number): string[] {
	const lines: string[] = [];
	let line = '';
	for (const part of parts) {
		const next = line ? `${line} · ${part}` : part;
		if (!line || textWidth(next, size) <= max) line = next;
		else {
			lines.push(line);
			line = part;
		}
	}
	if (line) lines.push(line);
	return lines.map((l) => fit(l, max, size, false));
}

export const FOOT_SIZE = 12;
export const FOOT_LH = 17;
/** Amber marker colour: readable on both themes and in black-and-white print */
export const MARK_COLOUR = '#C9850A';

export interface StepDetail {
	label: string;
	kind: StepKind;
	number?: string;
	lane?: string;
	colour: string;
	owner?: string;
	system?: string;
	duration?: string;
	description?: string;
	/** The description as lines and bullets (description.ts), for the interactive details */
	blocks?: DescBlock[];
	link?: string;
	/** A linked sub-process's live map, when live links are set up (B12) */
	opens?: string;
}

export interface Infographic {
	svg: string;
	width: number;
	height: number;
	details: StepDetail[];
	title: string;
	parts?: InfographicParts;
}

/**
 * Interactive only: the map part of the drawing on its own (lanes, phases, arrows, steps and the
 * pinned name strips, y from mapY to mapY + mapH), plus the title, keys and footer as plain
 * content, which the embed shows as page text so it stays readable however wide the map is.
 */
export interface InfographicParts {
	defs: string;
	map: string;
	mapY: number;
	mapH: number;
	title: string;
	sub: string;
	/** "DRAFT", "IN REVIEW" or empty */
	mark: string;
	laneKey: { label: string; colour: string }[];
	/** Each symbol drawn in a 28 x 18 box */
	shapeKey: { label: string; glyph: string }[];
	footer: string[];
	liveUrl?: string;
}

/** A key symbol in the infographic style, in a 28 x 18 box centred on (cx, cy) */
function keyGlyph(id: KeyItemId, cx: number, cy: number, colour: string, bg: string): string {
	const x = r1(cx);
	switch (id) {
		case 'start':
			return `<circle cx="${x}" cy="${cy}" r="7" fill="${colour}"/>`;
		case 'end':
			return `<circle cx="${x}" cy="${cy}" r="6" fill="none" stroke="${colour}" stroke-width="3"/>`;
		case 'decision':
		case 'parallel':
		case 'inclusive':
			return `<rect x="${r1(cx - 5.5)}" y="${cy - 5.5}" width="11" height="11" rx="2.5" fill="none" stroke="${colour}" stroke-width="2" transform="rotate(45 ${x} ${cy})"/>`;
		case 'subprocess':
			return (
				`<rect x="${r1(cx - 13)}" y="${cy - 8.5}" width="26" height="17" rx="5" fill="none" stroke="${colour}" stroke-width="1.2"/>` +
				`<rect x="${r1(cx - 10.5)}" y="${cy - 6}" width="21" height="12" rx="3.5" fill="none" stroke="${colour}" stroke-width="2"/>`
			);
		case 'document':
			return `<rect x="${r1(cx - 13)}" y="${cy - 6}" width="26" height="12" rx="4" fill="none" stroke="${colour}" stroke-width="1.6" stroke-dasharray="3 2.5"/>`;
		case 'dashed':
			return (
				`<path d="M${r1(cx - 14)} ${cy} H${r1(cx + 9)}" stroke="${colour}" stroke-width="2.5" stroke-linecap="round" stroke-dasharray="6 6"/>` +
				`<path d="M${r1(cx + 6)} ${cy - 5} L${r1(cx + 14)} ${cy} L${r1(cx + 6)} ${cy + 5} Z" fill="${colour}"/>`
			);
		case 'loopback':
			return (
				`<circle cx="${r1(cx - 10)}" cy="${cy}" r="3.5" fill="none" stroke="${colour}" stroke-width="2"/>` +
				`<path d="M${r1(cx - 4)} ${cy} H${r1(cx + 7)}" stroke="${colour}" stroke-width="2.5" stroke-linecap="round" stroke-dasharray="${LOOP_DASH}"/>` +
				`<path d="M${r1(cx + 6)} ${cy - 5} L${r1(cx + 14)} ${cy} L${r1(cx + 6)} ${cy + 5} Z" fill="${colour}"/>`
			);
		case 'default':
			return (
				`<path d="M${r1(cx - 14)} ${cy} H${r1(cx + 9)}" stroke="${colour}" stroke-width="2.5"/>` +
				`<path d="M${r1(cx - 12)} ${cy + 5} L${r1(cx - 6)} ${cy - 5}" stroke="${colour}" stroke-width="2.5"/>` +
				`<path d="M${r1(cx + 6)} ${cy - 5} L${r1(cx + 14)} ${cy} L${r1(cx + 6)} ${cy + 5} Z" fill="${colour}"/>`
			);
		case 'alternatives':
			return (
				`<circle cx="${x}" cy="${cy}" r="10" fill="${colour}"/>` +
				`<text x="${x}" y="${cy}" text-anchor="middle" dominant-baseline="central" font-size="9.5" font-weight="800" fill="${bg}">9a</text>`
			);
	}
}

function icon(name: string | undefined, kind: StepKind, cx: number, cy: number, size: number, colour: string, stroke = 2) {
	const def = name && ICONS[name] ? ICONS[name] : iconFor(kind);
	const k = size / 24;
	return (
		`<g transform="translate(${r1(cx - size / 2)} ${r1(cy - size / 2)}) scale(${r1(k * 100) / 100})" ` +
		`fill="none" stroke="${colour}" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${def.svg}</g>`
	);
}

function textLines(lines: string[], x: number, y: number, lh: number, attrs: string) {
	return lines
		.map((l, i) => `<text x="${r1(x)}" y="${r1(y + i * lh)}" ${attrs}>${esc(l)}</text>`)
		.join('');
}
export function buildInfographic(
	meta: ProcessMeta,
	nodes: Node[],
	edges: Edge[],
	opts: InfographicOptions
): Infographic {
	const plain: PlainNotation | null = opts.notation === 'simple' || opts.notation === 'bpmn' ? opts.notation : null;
	const t = plain ? PLAIN_THEME : THEMES[opts.theme];
	const p = opts.idPrefix ?? 'wp';
	const lanes = lanesOf(nodes);
	const steps = nodes.filter((n) => n.type === 'step');
	const laneIdx = laneIndexByStep(nodes);
	const numbers = opts.numbers ?? stepNumbers(nodes, edges, !!meta.grid);
	const kindOf = (n: Node) => (n.data as StepData).kind;

	// Shapes at infographic size, centred where each step sits on the canvas
	const box = shapeBoxes(nodes, plain);

	// Content bounds, including names drawn under circles and diamonds; phase names sit in a strip above the lanes
	const phases = phasesOf(nodes);
	// A name under a shape with an arrow on its bottom side moves beside that arrow (B11b)
	const aside = asideFor(nodes, edges, plain);
	const { x0, x1, y0, y1 } = contentBox(nodes, plain ?? undefined, aside);

	const PAD = 36;
	const laneCol = lanes.length ? 50 : 0;
	const contentW = x1 - x0 + laneCol;
	const contentH = y1 - y0;

	const titleText = meta.title || 'Untitled process';
	const subText = meta.description || (meta.owner ? `Process owner: ${meta.owner}` : '');
	const headerH = opts.title ? (subText ? 88 : 60) : 0;

	// Legend: one chip per lane, wrapped into rows
	const width = Math.round(Math.max(contentW + PAD * 2, opts.title ? 520 : 0));
	const legendItems: { x: number; row: number; label: string; colour: string; stroke?: string }[] = [];
	if (opts.legend && lanes.length) {
		let x = 0;
		let row = 0;
		for (const l of lanes) {
			const label = fit((l.data as LaneData).label || 'Lane', 220, 13, false);
			const w = 22 + textWidth(label, 13, true) * 1.08 + 30;
			if (x > 0 && x + w > width - PAD * 2) {
				x = 0;
				row++;
			}
			const chip = plain ? plainLaneChip(l, lanes.indexOf(l)) : null;
			legendItems.push({ x, row, label, colour: chip ? chip.fill : colourFor((l.data as LaneData).tint ?? lanes.indexOf(l)), stroke: chip?.edge });
			x += w;
		}
	}
	const legendRows = legendItems.length ? legendItems[legendItems.length - 1].row + 1 : 0;
	const legendH = legendRows ? 24 + legendRows * 26 : 0;

	// Shape key: only the shapes and line styles this map uses, wrapped into rows like the lane key
	const keyEntries: { x: number; row: number; id: KeyItemId; label: string }[] = [];
	if (opts.shapeKey !== false) {
		let x = 0;
		let row = 0;
		for (const it of keyItems(nodes, edges, plain ?? 'infographic', plain ? {} : numbers)) {
			// Semibold labels: the regular width estimate is close enough, plus room for the glyph and a gap
			const w = 36 + textWidth(it.label, 13, false) * 1.04 + 26;
			if (x > 0 && x + w > width - PAD * 2) {
				x = 0;
				row++;
			}
			keyEntries.push({ x, row, id: it.id, label: it.label });
			x += w;
		}
	}
	const keyRows = keyEntries.length ? keyEntries[keyEntries.length - 1].row + 1 : 0;
	const keyGap = legendH ? 6 : 24;
	const keyH = keyRows ? keyGap + keyRows * 26 : 0;

	// Footer: version, status, date, owner, scope; then the live map link if configured
	const footer = opts.footer === false ? [] : footerLines(footerParts(meta, opts.scope), width - PAD * 2, FOOT_SIZE);
	const live = opts.footer !== false && opts.liveUrl ? fit(`Live map: ${opts.liveUrl}`, width - PAD * 2, FOOT_SIZE, false) : '';
	const footLines = footer.length + (live ? 1 : 0);
	const footerH = footLines ? 18 + footLines * FOOT_LH : 0;
	const height = Math.round(PAD * 2 + headerH + contentH + legendH + keyH + footerH);

	// Status marker for maps that are not published yet
	const markText = opts.statusMark !== false && meta.status !== 'published' ? (STATUS_LABEL[meta.status] ?? '').toUpperCase() : '';
	const markW = markText ? textWidth(markText, 11, true) * 1.15 + 22 : 0;
	const titleRoom = width - PAD * 2 - (markText ? markW + 16 : 0);

	// Canvas coordinates map to SVG coordinates with this offset
	const dx = PAD + laneCol - x0 + Math.max(0, (width - PAD * 2 - contentW) / 2);
	const dy = PAD + headerH - y0;

	const out: string[] = [];
	out.push(
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" ` +
			`role="img" aria-labelledby="${p}-title${subText ? ` ${p}-desc` : ''}" font-family="${esc(FONT)}">`
	);
	out.push(`<title id="${p}-title">${esc(titleText)}</title>`);
	if (subText) out.push(`<desc id="${p}-desc">${esc(subText)}</desc>`);
	out.push(
		`<defs><marker id="${p}-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="12" markerHeight="12" orient="auto-start-reverse">` +
			`<path d="M0 0.8 L9.6 5 L0 9.2 Z" fill="${t.edge}"/></marker></defs>`
	);
	out.push(`<rect width="${width}" height="${height}" rx="18" fill="${t.bg}"/>`);
	const defsAt = out.length - 2;
	// Interactive only: copies of the lane name column and the phase name strip that stay
	// pinned to the frame's left and top edges while the map is panned (see interactiveHtml)
	const stickyLanes: string[] = [];
	const stickyPhases: string[] = [];

	if (opts.title) {
		out.push(
			`<text x="${PAD}" y="${PAD + 26}" font-size="26" font-weight="800" fill="${t.text}">${esc(fit(titleText, titleRoom, 26, true))}</text>`
		);
		if (subText) {
			out.push(
				`<text x="${PAD}" y="${PAD + 54}" font-size="14.5" fill="${t.text2}">${esc(fit(subText, width - PAD * 2, 14.5, false))}</text>`
			);
		}
	}

	const mapAt = out.length;
	out.push(`<g transform="translate(${r1(dx)} ${r1(dy)})">`);

	// Lanes
	for (const l of lanes) {
		const d = l.data as LaneData;
		const c = colourFor(d.tint ?? lanes.indexOf(l));
		const ly = l.position.y;
		const lh = l.height ?? LANE_H;
		const lx = x0 - laneCol;
		// Rotated name, on two lines when one is too long for the lane's height
		const label = d.label || 'Lane';
		const nameLines = laneNameLines(label, lh);
		if (plain) {
			const pl = plainLane(l, lanes.indexOf(l), lx, x1, laneCol, lh, nameLines);
			const tip = isCut(nameLines, label) ? `<title>${esc(label)}</title>` : '';
			out.push(`<g class="wp-lane">${tip}${pl.body}${pl.head}</g>`);
			if (opts.interactive) stickyLanes.push(`<g>${tip}<rect x="${r1(lx)}" y="${ly}" width="${laneCol}" height="${lh}" fill="${t.bg}"/>${pl.head}</g>`);
			continue;
		}
		const names = nameLines
			.map(
				(l, j) =>
					`<text transform="translate(${r1(lx + 30 + (j - (nameLines.length - 1) / 2) * 18)} ${ly + lh / 2}) rotate(-90)" text-anchor="middle" dominant-baseline="central" ` +
					`font-size="15" font-weight="700" fill="${c}">${esc(l)}</text>`
			)
			.join('');
		out.push(
			`<g class="wp-lane">${isCut(nameLines, label) ? `<title>${esc(label)}</title>` : ''}` +
				`<rect x="${r1(lx)}" y="${ly}" width="${r1(x1 - lx)}" height="${lh}" fill="${c}" fill-opacity="${t.laneAlpha}"/>` +
				`<path d="M${r1(lx)} ${ly} H${r1(x1)} M${r1(lx)} ${ly + lh} H${r1(x1)}" stroke="${c}" stroke-opacity="0.22"/>` +
				`<rect x="${r1(lx)}" y="${ly}" width="6" height="${lh}" fill="${c}"/>` +
				names +
				'</g>'
		);
		if (opts.interactive) {
			stickyLanes.push(
				`<g>${isCut(nameLines, label) ? `<title>${esc(label)}</title>` : ''}` +
					`<rect x="${r1(lx)}" y="${ly}" width="${laneCol}" height="${lh}" fill="${t.bg}"/>` +
					`<rect x="${r1(lx)}" y="${ly}" width="${laneCol}" height="${lh}" fill="${c}" fill-opacity="${t.laneAlpha}"/>` +
					`<path d="M${r1(lx)} ${ly} h${laneCol} M${r1(lx)} ${ly + lh} h${laneCol}" stroke="${c}" stroke-opacity="0.22"/>` +
					`<rect x="${r1(lx)}" y="${ly}" width="6" height="${lh}" fill="${c}"/>` +
					names +
					'</g>'
			);
		}
	}

	// Phases: shaded columns, names on top, thin solid boundaries
	phases.forEach((ph, i) => {
		const span = phaseSpan(ph, x0, x1);
		if (!span) return;
		const { px0, px1, room } = span;
		const right = ph.position.x + (ph.width ?? 0);
		const top = ph.position.y;
		const bodyTop = top + PHASE_HEAD;
		const bottom = top + (ph.height ?? PHASE_HEAD);
		if (i % 2 === 1) {
			out.push(`<rect x="${r1(px0)}" y="${bodyTop}" width="${r1(px1 - px0)}" height="${bottom - bodyTop}" fill="${t.text}" fill-opacity="0.035"/>`);
		}
		// Name on up to two lines; if it is still cut, the full name shows on hover
		const label = String((ph.data as { label?: string }).label ?? '');
		const nameLines = phaseNameLines(label, room);
		const names = nameLines
			.map(
				(l, j) =>
					`<text x="${r1(px0 + 46)}" y="${top + 28 + (j - (nameLines.length - 1) / 2) * 18}" dominant-baseline="central" font-size="15" font-weight="700" fill="${t.text}">${esc(l)}</text>`
			)
			.join('');
		const head =
			`<g class="wp-phase">${isCut(nameLines, label) ? `<title>${esc(label)}</title>` : ''}` +
			`<circle cx="${r1(px0 + 24)}" cy="${top + 28}" r="14" fill="${t.text}"/>` +
			`<text x="${r1(px0 + 24)}" y="${top + 28}" text-anchor="middle" dominant-baseline="central" font-size="13" font-weight="800" fill="${t.bg}">${phaseLetter(i)}</text>` +
			names +
			'</g>';
		out.push(head);
		if (opts.interactive) stickyPhases.push(head);
		if (i < phases.length - 1 && right < x1 - 1) {
			// Thin solid line: dashes mean information (dashed arrows) and nothing else
			out.push(`<path class="wp-phase-line" d="M${r1(right)} ${top + 8} V${bottom}" stroke="${t.text2}" stroke-opacity="0.45" stroke-width="1"/>`);
			if (opts.interactive) {
				stickyPhases.push(`<path d="M${r1(right)} ${top + 8} V${top + PHASE_HEAD}" stroke="${t.text2}" stroke-opacity="0.45" stroke-width="1"/>`);
			}
		}
	});

	// Connections (drawn first so shapes sit on top of their ends)
	const byId = new Map(steps.map((s) => [s.id, s]));
	// Loop-backs (B10): dotted with a return ring; Jump draws a labelled stub at each end only
	const back = backEdges(nodes, edges);
	const jump = opts.loopBacks === 'jump';
	const jumpName = (id: string) => (plain ? undefined : numbers[id]);
	const stepName = (id: string) => shownName(byId.get(id)!.data as StepData);
	const edgeLabel = (text: string, x: number, y: number) => {
		if (plain) return plainEdgeLabel(text, x, y);
		const w = textWidth(text, 12, true) + 20;
		return (
			`<rect x="${r1(x - w / 2)}" y="${r1(y - 11)}" width="${r1(w)}" height="22" rx="11" fill="${t.labelBg}" stroke="${t.edge}" stroke-opacity="0.6"/>` +
			`<text x="${r1(x)}" y="${r1(y)}" text-anchor="middle" dominant-baseline="central" font-size="12" font-weight="700" fill="${t.text}">${esc(text)}</text>`
		);
	};
	/** A label just beyond the point (x, y) in direction d, clear of the line's end */
	const labelBeyond = (text: string, x: number, y: number, d: { x: number; y: number }) => {
		const w = textWidth(text, 12, true) + 20;
		return edgeLabel(text, x + d.x * (w / 2 + 4), y + d.y * 15);
	};
	const width2 = plain ? 2 : 2.5;
	// R1: BPMN pictures draw every sequence flow solid with no ring; only lines to or from a document (associations) are dotted
	const bpmn = plain === 'bpmn';
	const ring = (x: number, y: number, d: { x: number; y: number }) =>
		bpmn ? '' : `<circle cx="${r1(x + d.x * (RING_R + 1))}" cy="${r1(y + d.y * (RING_R + 1))}" r="${RING_R}" fill="${t.bg}" stroke="${t.edge}" stroke-width="2"/>`;
	// Arrows go round the other shapes and their names (B11), all routed together (B11b), as measure and the map check route them
	const routed = arrowRoutes(nodes, edges, plain, jump, box);
	const head = ` marker-end="url(#${p}-arrow)"`;
	// R6: a decision's default answer carries a slash near its start in BPMN pictures
	const slashFor = (e: Edge, pts: { x: number; y: number }[]) =>
		bpmn && pts.length > 1 && (e.data as { default?: boolean } | undefined)?.default && kindOf(byId.get(e.source)!) === 'decision' && takesDefault(gatewayOf(byId.get(e.source)!.data as StepData))
			? `<path d="${defaultSlash(pts[0], pts[1])}" fill="none" stroke="${t.edge}" stroke-width="2"/>`
			: '';
	for (const e of edges) {
		const r = routed.get(e.id);
		if (!r) continue;
		const pts = r.pts;
		const slash = slashFor(e, pts);
		if (slash) out.push(slash);
		if (back.has(e.id)) {
			const ds = outward(r.ss);
			const dt = outward(r.ts);
			const s = r.s;
			const g = r.t;
			const dots = `fill="none" stroke="${t.edge}" stroke-width="${width2}" stroke-linecap="round"${bpmn && !bpmnDotted(kindOf(byId.get(e.source)!), kindOf(byId.get(e.target)!)) ? '' : ` stroke-dasharray="${LOOP_DASH}"`}`;
			if (jump) {
				const se = { x: s.x + ds.x * JUMP_STUB, y: s.y + ds.y * JUMP_STUB };
				const ge = { x: g.x + dt.x * JUMP_STUB, y: g.y + dt.y * JUMP_STUB };
				out.push(`<path class="wp-jump" d="M${r1(s.x)} ${r1(s.y)} L${r1(se.x)} ${r1(se.y)}" ${dots}/>` + ring(s.x, s.y, ds));
				out.push(`<path class="wp-jump" d="M${r1(ge.x)} ${r1(ge.y)} L${r1(g.x)} ${r1(g.y)}" ${dots} marker-end="url(#${p}-arrow)"/>`);
				const to = jumpText('to', jumpName(e.target), stepName(e.target));
				out.push(labelBeyond(fit(e.label ? `${String(e.label)}: ${to}` : to, 240, 12, true), se.x, se.y, ds));
				out.push(labelBeyond(fit(jumpText('from', jumpName(e.source), stepName(e.source)), 240, 12, true), ge.x, ge.y, dt));
				continue;
			}
			out.push(`<path class="wp-loop" d="${roundedPath(pts, plain ? 8 : 14)}" ${dots} marker-end="url(#${p}-arrow)"/>` + ring(s.x, s.y, ds));
			if (e.label) {
				const m = r.label ?? midpoint(pts);
				out.push(edgeLabel(fit(String(e.label), 140, 12, true), m.x, m.y));
			}
			continue;
		}
		const dashed = (e.data as { dashed?: boolean } | undefined)?.dashed;
		if (plain) {
			const dash = bpmn ? (bpmnDotted(kindOf(byId.get(e.source)!), kindOf(byId.get(e.target)!)) ? ` stroke-linecap="round" stroke-dasharray="${LOOP_DASH}"` : '') : dashed ? ' stroke-dasharray="6 5"' : '';
			out.push(`<path d="${roundedPath(pts, 8)}" fill="none" stroke="${t.edge}" stroke-width="2"${dash}${head}/>`);
			if (e.label) {
				const text = fit(String(e.label), 140, 12, true);
				const m = r.label ?? midpoint(pts);
				out.push(plainEdgeLabel(text, m.x, m.y));
			}
			continue;
		}
		out.push(
			`<path d="${roundedPath(pts, 14)}" fill="none" stroke="${t.edge}" stroke-width="2.5" stroke-linecap="round"` +
				`${dashed ? ' stroke-dasharray="6 6"' : ''} marker-end="url(#${p}-arrow)"/>`
		);
		if (e.label) {
			const text = fit(String(e.label), 140, 12, true);
			const m = r.label ?? midpoint(pts);
			out.push(edgeLabel(text, m.x, m.y));
		}
	}

	// Steps
	const details: StepDetail[] = [];
	for (const s of steps) {
		const d = s.data as StepData;
		const b = box.get(s.id)!;
		const c = colourFor(laneIdx[s.id]);
		const lane = laneAt(lanes, s);
		const num = numbers[s.id];
		const detail: StepDetail = {
			label: d.label || '',
			kind: d.kind,
			number: num,
			lane: lane ? (lane.data as LaneData).label : undefined,
			colour: c,
			owner: d.owner || undefined,
			system: d.system || undefined,
			duration: d.duration || undefined,
			description: d.description || undefined,
			blocks: d.description ? descriptionBlocks(d.description) : undefined,
			link: d.link && /^https?:\/\//i.test(d.link) ? d.link : undefined,
			opens: d.kind === 'subprocess' && d.linkedMapId ? liveMapUrl(d.linkedMapId) : undefined
		};
		const index = details.push(detail) - 1;

		const tip = [
			num ? `${num}. ${detail.label}` : detail.label,
			detail.lane && `Lane: ${detail.lane}`,
			detail.owner && `Done by: ${detail.owner}`,
			detail.system && `System: ${detail.system}`,
			detail.duration && `Typical time: ${detail.duration}`,
			detail.description
		]
			.filter(Boolean)
			.join('\n');

		const g = opts.interactive
			? `<g class="wp-step" data-step="${index}" tabindex="0" role="button" aria-label="${esc(tip.replace(/\n/g, '. '))}">`
			: '<g>';
		const parts: string[] = [g, `<title>${esc(tip)}</title>`];

		if (plain) {
			parts.push(plainStep(s, plain, b.cx, b.cy, aside.has(s.id)), '</g>');
			out.push(parts.join(''));
			continue;
		}
		if (d.kind === 'start' || d.kind === 'end') {
			if (d.kind === 'start') {
				parts.push(
					`<circle cx="${b.cx}" cy="${b.cy}" r="37.5" fill="none" stroke="${c}" stroke-opacity="0.35" stroke-width="3"/>` +
						`<circle cx="${b.cx}" cy="${b.cy}" r="32" fill="${c}"/>` +
						icon(d.icon, d.kind, b.cx, b.cy, 28, '#FFFFFF', 2.2)
				);
			} else {
				parts.push(
					`<circle cx="${b.cx}" cy="${b.cy}" r="29.5" fill="${t.surface}" stroke="${c}" stroke-width="5"/>` +
						icon(d.icon, d.kind, b.cx, b.cy, 28, c, 2.2)
				);
			}
		} else if (d.kind === 'decision') {
			parts.push(
				`<rect x="${r1(b.cx - 25.5)}" y="${r1(b.cy - 25.5)}" width="51" height="51" rx="11" fill="${t.surface}" stroke="${c}" stroke-width="3" transform="rotate(45 ${b.cx} ${b.cy})"/>` +
					icon(d.icon, d.kind, b.cx, b.cy, 26, c, 2.4)
			);
		} else if (d.kind === 'document') {
			const label = stepNameLines(d)[0];
			parts.push(
				`<rect x="${r1(b.x + 1)}" y="${r1(b.y + 1)}" width="${b.w - 2}" height="${b.h - 2}" rx="13" fill="${t.surface}" stroke="${c}" stroke-opacity="0.7" stroke-width="2" stroke-dasharray="6 4"/>` +
					icon(d.icon, d.kind, b.x + 2 + 14 + 10, b.cy, 20, c) +
					`<text x="${r1(b.x + 46)}" y="${r1(b.cy)}" dominant-baseline="central" font-size="13" font-weight="600" fill="${t.text}">${esc(label)}</text>`
			);
		} else {
			// Step or sub-process card
			if (d.kind === 'subprocess') {
				parts.push(
					`<rect x="${r1(b.x - 5)}" y="${r1(b.y - 5)}" width="${b.w + 10}" height="${b.h + 10}" rx="23" fill="none" stroke="${c}" stroke-width="2"/>`
				);
			}
			parts.push(
				`<rect x="${r1(b.x + 1.5)}" y="${r1(b.y + 1.5)}" width="${b.w - 3}" height="${b.h - 3}" rx="16.5" fill="${t.surface}" stroke="${c}" stroke-width="3"/>`
			);
			const icx = b.x + 3 + 14 + 22;
			parts.push(
				`<circle cx="${r1(icx)}" cy="${b.cy}" r="22" fill="${c}" fill-opacity="0.18"/>` + icon(d.icon, d.kind, icx, b.cy, 24, c)
			);
			const tx = b.x + 73;
			const maxW = b.w - 73 - 3 - 14;
			const metaText = [d.owner, d.duration].filter(Boolean).join(', ');
			const lines = stepNameLines(d);
			const blockH = lines.length * 17.5 + (metaText ? 18 : 0);
			const top = b.cy - blockH / 2;
			parts.push(textLines(lines, tx, top + 13.5, 17.5, `font-size="14" font-weight="700" fill="${t.text}"`));
			if (metaText) {
				parts.push(
					`<text x="${r1(tx)}" y="${r1(top + lines.length * 17.5 + 14)}" font-size="12" fill="${t.text2}">${esc(fit(metaText, maxW, 12, false))}</text>`
				);
			}
			if (num) {
				parts.push(
					`<circle cx="${r1(b.x + 1)}" cy="${r1(b.y + 1)}" r="16.5" fill="${t.bg}"/>` +
						`<circle cx="${r1(b.x + 1)}" cy="${r1(b.y + 1)}" r="14" fill="${c}"/>` +
						`<text x="${r1(b.x + 1)}" y="${r1(b.y + 1)}" text-anchor="middle" dominant-baseline="central" font-size="${num.length > 2 ? 11 : 13}" font-weight="800" fill="#FFFFFF">${num}</text>`
				);
			}
		}

		if (LABEL_BELOW.includes(d.kind)) {
			const lines = stepNameLines(d);
			parts.push(
				aside.has(s.id)
					? textLines(lines, b.cx + NAME_ASIDE + 3, b.y + b.h + 10 + 12.5, 16, `font-size="13" font-weight="700" fill="${t.text}"`)
					: textLines(lines, b.cx, b.y + b.h + 10 + 12.5, 16, `text-anchor="middle" font-size="13" font-weight="700" fill="${t.text}"`)
			);
		}
		parts.push('</g>');
		out.push(parts.join(''));
	}

	if (!steps.length) {
		out.push(
			`<text x="${(x0 + x1) / 2}" y="${(y0 + y1) / 2}" text-anchor="middle" font-size="15" fill="${t.text2}">This process has no steps yet.</text>`
		);
	}
	// The pinned copies sit on top of everything; at rest they cover their originals exactly.
	// data-x0 / data-y0: where each strip starts, in SVG units, for the embed script.
	if (stickyLanes.length) {
		const edgeX = x0;
		out.push(
			`<g class="wp-sticky-lanes" data-x0="${r1(dx + x0 - laneCol)}" aria-hidden="true">${stickyLanes.join('')}` +
				`<path class="wp-pin-edge" d="M${r1(edgeX)} ${lanes[0].position.y} V${y1}" stroke="${t.edge}" stroke-width="1.5"/></g>`
		);
	}
	if (stickyPhases.length) {
		const top = phases[0].position.y;
		const lx = x0 - laneCol;
		out.push(
			`<g class="wp-sticky-phases" data-y0="${r1(dy + top)}" aria-hidden="true">` +
				`<rect x="${r1(lx)}" y="${top}" width="${r1(x1 - lx)}" height="${PHASE_HEAD}" fill="${t.bg}"/>${stickyPhases.join('')}` +
				`<path class="wp-pin-edge" d="M${r1(lx)} ${top + PHASE_HEAD} H${r1(x1)}" stroke="${t.edge}" stroke-width="1.5"/></g>`
		);
	}
	out.push('</g>');
	const footAt = out.length;

	// Legend
	if (legendItems.length) {
		const ly = PAD + headerH + contentH + 24;
		for (const it of legendItems) {
			const x = PAD + it.x;
			const y = ly + it.row * 26 + 8;
			out.push(
				`<circle cx="${r1(x + 7)}" cy="${y}" r="7" fill="${it.colour}"${it.stroke ? ` stroke="${it.stroke}" stroke-width="1.5"` : ''}/>` +
					`<text x="${r1(x + 22)}" y="${y}" dominant-baseline="central" font-size="13" font-weight="600" fill="${t.text2}">${esc(it.label)}</text>`
			);
		}
	}

	// Shape key, under the lane key
	if (keyEntries.length) {
		const ky = PAD + headerH + contentH + legendH + keyGap;
		const parts = keyEntries.map((it) => {
			const x = PAD + it.x;
			const y = ky + it.row * 26 + 8;
			return (
				(plain ? plainGlyph(it.id, plain, x + 14, y) : keyGlyph(it.id, x + 14, y, t.text2, t.bg)) +
				`<text x="${r1(x + 36)}" y="${y}" dominant-baseline="central" font-size="13" font-weight="600" fill="${t.text2}">${esc(it.label)}</text>`
			);
		});
		out.push(`<g class="wp-key">${parts.join('')}</g>`);
	}

	// Footer, under everything else
	if (footLines) {
		const fy = PAD + headerH + contentH + legendH + keyH + 18;
		out.push(`<g class="wp-footer" font-size="${FOOT_SIZE}" fill="${t.text2}">`);
		footer.forEach((l, i) => out.push(`<text x="${PAD}" y="${r1(fy + i * FOOT_LH + 12)}">${esc(l)}</text>`));
		if (live) {
			out.push(
				`<a href="${esc(opts.liveUrl!)}" target="_blank"><text x="${PAD}" y="${r1(fy + footer.length * FOOT_LH + 12)}" text-decoration="underline">${esc(live)}</text></a>`
			);
		}
		out.push('</g>');
	}

	// Status marker: a small outlined tag in the top right corner, inside the margin, so
	// it never covers the map; solid amber so it still shows in black-and-white print
	if (markText) {
		const mx = width - PAD - markW;
		const my = opts.title ? PAD + 6 : 7;
		out.push(
			`<g class="wp-status-mark"><rect x="${r1(mx)}" y="${my}" width="${r1(markW)}" height="22" rx="11" fill="none" stroke="${MARK_COLOUR}" stroke-width="1.5"/>` +
				`<text x="${r1(mx + markW / 2)}" y="${my + 11}" text-anchor="middle" dominant-baseline="central" font-size="11" font-weight="800" letter-spacing="1.2" fill="${MARK_COLOUR}">${esc(markText)}</text></g>`
		);
	}

	out.push('</svg>');
	const parts: InfographicParts | undefined = opts.interactive
		? {
				defs: out[defsAt],
				map: out.slice(mapAt, footAt).join('\n'),
				mapY: PAD + headerH,
				mapH: contentH,
				title: opts.title ? titleText : '',
				sub: opts.title ? subText : '',
				mark: markText,
				laneKey: opts.legend
					? lanes.map((l) => ({ label: (l.data as LaneData).label || 'Lane', colour: plain ? plainLaneChip(l, lanes.indexOf(l)).edge : colourFor((l.data as LaneData).tint ?? lanes.indexOf(l)) }))
					: [],
				shapeKey: keyEntries.map((it) => ({
					label: it.label,
					glyph: plain ? `<g transform="translate(2 0) scale(0.75)">${plainGlyph(it.id, plain, 16, 12)}</g>` : keyGlyph(it.id, 14, 9, t.text2, t.bg)
				})),
				footer: opts.footer === false ? [] : footerParts(meta, opts.scope),
				liveUrl: opts.footer !== false && opts.liveUrl ? opts.liveUrl : undefined
			}
		: undefined;
	return { svg: out.join('\n'), width, height, details, title: titleText, parts };
}

// HTML wrappers ----------------------------------------------------------------

/** Just the picture, for places that strip scripts (most intranets and email). */
export function staticHtml(ig: Infographic): string {
	return `<figure class="waypoint-infographic" style="margin:0;max-width:${ig.width}px;">\n${ig.svg}\n</figure>`;
}

/** Most the interactive embed zooms in: step names (14 units) show at about this many pixels */
export const EMBED_NAME_PX = 16;

/** Most the zoomed map frame grows to, as a share of the window height */
export const EMBED_GROW = 0.7;

/**
 * Picture plus hover/tap details, zoom and pan. Needs a page that allows inline scripts.
 * The drawing comes in three stacked SVGs: title and purpose on top and the keys and footer
 * underneath stay put; only the map frame between them zooms, by changing its viewBox:
 * +, - and Fit buttons (its bottom right), Ctrl+wheel or a trackpad pinch around the pointer,
 * pinch on touch screens, drag to pan, and +, -, 0 and the arrow keys while focus is inside.
 * Plain wheel scrolls the page. Zoomed in, the frame grows to EMBED_GROW of the window height
 * (never taller than the map), and the lane names and phase names stay pinned to its left and
 * top edges, like frozen panes. Without scripts the three SVGs still show the whole picture.
 * Everything is scoped to the embed's id, so two embeds on one page do not interfere.
 */
export function interactiveHtml(ig: Infographic, theme: InfoTheme, id: string, embed: { standalone?: boolean } = {}): string {
	const t = THEMES[theme];
	// The script shows the description from its blocks, so the plain string is not sent twice
	const sent = ig.details.map((d) => ({ ...d, description: undefined }));
	const data = JSON.stringify(sent).replace(/</g, '\\u003c');
	const shadow = theme === 'dark' ? '0 12px 32px rgba(0,0,0,.45)' : '0 12px 32px rgba(22,35,44,.18)';
	const parts = ig.parts;
	if (!parts) throw new Error('interactiveHtml needs an infographic built with interactive: true');
	const W = ig.width;
	// The title and description elements stay with the map, which carries the picture's role
	const label = ig.svg.match(/<title id="[^"]*">.*?<\/title>(\n<desc id="[^"]*">.*?<\/desc>)?/s)?.[0] ?? '';
	const aria = ig.svg.match(/ role="img" aria-labelledby="[^"]*"/)?.[0] ?? '';
	const map =
		`<svg xmlns="http://www.w3.org/2000/svg" class="wp-map" viewBox="0 ${r1(parts.mapY)} ${W} ${r1(parts.mapH)}" width="${W}" height="${r1(parts.mapH)}" ` +
		`preserveAspectRatio="xMinYMin meet" font-family="${esc(FONT)}" draggable="false" style="display:block;width:100%;height:auto"${aria}>` +
		`${label}\n${parts.defs}\n<rect width="${W}" height="${ig.height}" fill="${t.bg}"/>\n${parts.map}\n</svg>`;
	// Title, keys and footer as page text: readable at any map width, and selectable
	const top =
		parts.title || parts.mark
			? `<div class="wp-head">${parts.mark ? `<span class="wp-mark">${esc(parts.mark)}</span>` : ''}` +
				(parts.title ? `<div class="wp-title">${esc(parts.title)}</div>` : '') +
				(parts.sub ? `<div class="wp-sub">${esc(parts.sub)}</div>` : '') +
				'</div>'
			: '';
	const laneKey = parts.laneKey.length
		? `<div class="wp-keys wp-lane-key">${parts.laneKey.map((k) => `<span class="wp-key-item"><i style="background:${k.colour}"></i>${esc(k.label)}</span>`).join('')}</div>`
		: '';
	const shapeKey = parts.shapeKey.length
		? `<div class="wp-keys wp-shape-key">${parts.shapeKey
				.map((k) => `<span class="wp-key-item"><svg width="28" height="18" viewBox="0 0 28 18" aria-hidden="true">${k.glyph}</svg>${esc(k.label)}</span>`)
				.join('')}</div>`
		: '';
	const footer =
		parts.footer.length || parts.liveUrl
			? `<div class="wp-footer">${parts.footer.map((p) => `<span>${esc(p)}</span>`).join(' · ')}` +
				(parts.liveUrl ? `<div><a href="${esc(parts.liveUrl)}" target="_blank" rel="noopener noreferrer">Live map: ${esc(parts.liveUrl)}</a></div>` : '') +
				'</div>'
			: '';
	const foot = laneKey || shapeKey || footer ? `<div class="wp-foot">${laneKey}${shapeKey}${footer}</div>` : '';
	return `<div class="waypoint-infographic" id="${id}"${embed.standalone ? ' data-wheel="zoom"' : ''} style="position:relative;max-width:${W}px;">
<style>
#${id} .wp-card{border-radius:18px;overflow:hidden;background:${t.bg};color:${t.text};font-family:${FONT}}
#${id} .wp-head{padding:20px 24px 4px}
#${id} .wp-title{font-size:22px;font-weight:800;line-height:1.25;margin:0}
#${id} .wp-sub{font-size:14px;line-height:1.4;color:${t.text2};margin-top:4px}
#${id} .wp-mark{float:right;margin:2px 0 6px 12px;padding:3px 10px;border:1.5px solid ${MARK_COLOUR};border-radius:11px;color:${MARK_COLOUR};font-size:11px;font-weight:800;letter-spacing:1.2px}
#${id} .wp-foot{padding:10px 24px 16px;color:${t.text2};font-size:13px}
#${id} .wp-keys{display:flex;flex-wrap:wrap;gap:6px 18px;margin-bottom:8px;font-weight:600}
#${id} .wp-key-item{display:inline-flex;align-items:center;gap:6px}
#${id} .wp-key-item i{display:inline-block;width:12px;height:12px;border-radius:50%}
#${id} .wp-key-item svg{flex:none}
#${id} .wp-footer{font-size:12px;margin-top:4px}
#${id} .wp-footer a{color:inherit}
#${id} .wp-frame{position:relative;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
#${id} .wp-frame::after{content:"";position:absolute;inset:0;z-index:4;pointer-events:none;box-shadow:inset 0 0 0 2px ${t.text2};opacity:0;transition:opacity .15s}
#${id}.wp-active .wp-frame::after{opacity:.7}
#${id} .wp-hint{position:absolute;left:50%;top:50%;z-index:6;transform:translate(-50%,-50%);padding:8px 14px;border-radius:10px;background:${t.text};color:${t.bg};font:600 13px/1.3 ${FONT};pointer-events:none;opacity:0;transition:opacity .3s}
#${id} .wp-hint.wp-show{opacity:.92}
#${id} .wp-map{touch-action:pan-y;-webkit-user-drag:none}
#${id}.wp-zoomed .wp-map{touch-action:none;cursor:grab}
#${id}.wp-zoomed .wp-map.wp-drag{cursor:grabbing}
#${id} .wp-pin-edge{opacity:0}
#${id}.wp-pin-x .wp-sticky-lanes .wp-pin-edge,#${id}.wp-pin-y .wp-sticky-phases .wp-pin-edge{opacity:.6}
#${id} .wp-zoom{position:absolute;right:10px;bottom:10px;z-index:5;display:flex;gap:4px}
#${id}.wp-nozoom .wp-zoom{display:none}
#${id} .wp-zoom button{min-width:34px;height:34px;padding:0 9px;border:1px solid ${t.edge};border-radius:9px;background:${t.surface};color:${t.text};font:700 15px/1 ${FONT};cursor:pointer;box-shadow:0 2px 6px rgba(0,0,0,.15)}
#${id} .wp-zoom button:disabled{opacity:.45;cursor:default}
#${id} .wp-zoom button:focus-visible{outline:2px solid ${t.text2};outline-offset:2px}
#${id} .wp-step{cursor:pointer;outline:none;transform-box:fill-box;transform-origin:center;transition:transform .15s ease}
#${id} .wp-step:hover,#${id} .wp-step:focus-visible,#${id} .wp-step.wp-on{transform:scale(1.04)}
#${id} .wp-step:focus-visible{filter:drop-shadow(0 0 4px ${t.text2})}
#${id} .wp-tip{position:absolute;z-index:10;width:max-content;max-width:280px;padding:12px 14px;border-radius:12px;border-top:4px solid var(--wp-c);background:${t.surface};color:${t.text};font:13px/1.45 ${FONT};box-shadow:${shadow}}
#${id} .wp-tip[hidden]{display:none}
#${id} .wp-tip b{display:block;font-size:14px;margin-bottom:4px}
#${id} .wp-tip p{margin:0}
#${id} .wp-tip .wp-k{color:${t.text2}}
#${id} .wp-tip .wp-d{margin-top:6px}
#${id} .wp-tip .wp-d+.wp-dl{margin-top:3px}
#${id} .wp-tip ul{margin:0;padding-left:1.2em}
#${id} .wp-tip a{display:inline-block;margin-top:8px;color:var(--wp-c);font-weight:700}
@media (prefers-reduced-motion:reduce){#${id} .wp-step{transition:none}}
</style>
<div class="wp-card">
${top}
<div class="wp-frame">
${map}
<div class="wp-zoom" role="group" aria-label="Zoom">
<button type="button" class="wp-in" aria-label="Zoom in" title="Zoom in (+ key, or Ctrl and scroll)">+</button>
<button type="button" class="wp-out" aria-label="Zoom out" title="Zoom out (- key)">&#8722;</button>
<button type="button" class="wp-fit" aria-label="Show the whole map" title="Show the whole map (0 key)">Fit</button>
</div>
<div class="wp-hint" aria-hidden="true">Click the map to zoom with the wheel</div>
</div>
${foot}
</div>
<div class="wp-tip" role="tooltip" hidden></div>
<script>
(function () {
  var root = document.getElementById(${JSON.stringify(id)});
  if (!root) return;
  var data = ${data};
  var svg = root.querySelector('.wp-map');
  var tip = root.querySelector('.wp-tip');
  var bIn = root.querySelector('.wp-in'), bOut = root.querySelector('.wp-out'), bFit = root.querySelector('.wp-fit');
  var lanesL = svg.querySelector('.wp-sticky-lanes'), phasesL = svg.querySelector('.wp-sticky-phases');
  var current = null, open = false, timer = 0, downOpen = false, downAt = 0;

  // Zoom: only the map frame. Its viewBox is (vx, vy, vw, vh) in drawing units; the map runs
  // from y = Y0 to Y0 + MH. At Fit the frame is as tall as the whole map at the page width;
  // zoomed in it grows to GROW of the window height, never taller than the map at that zoom.
  var W = ${W}, Y0 = ${r1(parts.mapY)}, MH = ${r1(parts.mapH)}, MAX = ${EMBED_NAME_PX} / 14, GROW = ${EMBED_GROW};
  var vx = 0, vy = Y0, vw = W;
  // No zoom when the map already shows at full size (the embed never gets wider than the map)
  function full() { return svg.clientWidth >= W - 0.5; }
  function minW() { return full() ? W : Math.min(W, svg.clientWidth / MAX); }
  function clamp(v, a, b) { return Math.max(a, Math.min(v, b)); }
  function apply() {
    var w = svg.clientWidth;
    if (!w) return;
    vw = clamp(vw, minW(), W);
    var s = w / vw, fitH = w * MH / W;
    var fh = Math.max(fitH, Math.min(window.innerHeight * GROW, MH * s));
    var vh = fh / s;
    vx = clamp(vx, 0, W - vw);
    vy = clamp(vy, Y0, Y0 + MH - vh);
    svg.style.height = fh + 'px';
    svg.setAttribute('viewBox', vx + ' ' + vy + ' ' + vw + ' ' + vh);
    // Frozen panes: lane names follow the map up and down but stay at the left edge, phase
    // names follow it left and right but stay at the top
    if (lanesL) {
      var tx = Math.max(0, vx - lanesL.getAttribute('data-x0'));
      lanesL.setAttribute('transform', 'translate(' + tx + ' 0)');
      root.classList.toggle('wp-pin-x', tx > 0);
    }
    if (phasesL) {
      var ty = Math.max(0, vy - phasesL.getAttribute('data-y0'));
      phasesL.setAttribute('transform', 'translate(0 ' + ty + ')');
      root.classList.toggle('wp-pin-y', ty > 0);
    }
    var zoomed = vw < W - 0.5;
    root.classList.toggle('wp-zoomed', zoomed);
    root.classList.toggle('wp-nozoom', full());
    bIn.disabled = vw <= minW() + 0.5;
    bOut.disabled = bFit.disabled = !zoomed;
    if (current && open) place(current);
  }
  // f above 1 zooms in, keeping the point under (cx, cy) in place (page coordinates); the
  // frame grows downwards, so its top edge is the fixed reference
  function zoomAt(f, cx, cy) {
    var r = svg.getBoundingClientRect();
    if (!r.width) return;
    var ox = cx - r.left, oy = cy - r.top, s = r.width / vw;
    var ux = vx + ox / s, uy = vy + oy / s;
    vw = clamp(vw / f, minW(), W);
    s = r.width / vw;
    vx = ux - ox / s; vy = uy - oy / s;
    apply();
    // A taller frame can bring up the page's scrollbar and narrow the embed: anchor the point again
    var r2 = svg.getBoundingClientRect();
    if (Math.abs(r2.width - r.width) > 0.5 || Math.abs(r2.left - r.left) > 0.5 || Math.abs(r2.top - r.top) > 0.5) {
      s = r2.width / vw;
      vx = ux - (cx - r2.left) / s; vy = uy - (cy - r2.top) / s;
      apply();
    }
  }
  function zoomMid(f) { var r = svg.getBoundingClientRect(); zoomAt(f, r.left + r.width / 2, r.top + r.height / 2); }
  function fit() { vx = 0; vy = Y0; vw = W; apply(); }
  function panBy(dx, dy) { var k = vw / svg.getBoundingClientRect().width; vx -= dx * k; vy -= dy * k; apply(); }
  bIn.addEventListener('click', function () { zoomMid(1.5); });
  bOut.addEventListener('click', function () { zoomMid(1 / 1.5); });
  bFit.addEventListener('click', fit);

  // Wheel. Ctrl+wheel (and a trackpad pinch, which arrives as one) always zooms. A plain wheel
  // zooms in the standalone file (data-wheel="zoom", set by the exporter), and in an embedded
  // snippet only once the map frame has been clicked; until then it scrolls the page, and the
  // first one shows a short hint. A click outside the embed or Esc goes back to scrolling.
  var frame = root.querySelector('.wp-frame'), hintEl = root.querySelector('.wp-hint');
  var always = root.getAttribute('data-wheel') === 'zoom', active = false, hinted = false, hintT = 0;
  function setActive(on) {
    if (always || active === on) return;
    active = on;
    root.classList.toggle('wp-active', on);
    if (!on) hinted = false;
  }
  function hint() {
    if (hinted) return;
    hinted = true;
    hintEl.classList.add('wp-show');
    clearTimeout(hintT);
    hintT = setTimeout(function () { hintEl.classList.remove('wp-show'); }, 2000);
  }
  svg.addEventListener('wheel', function (e) {
    if (root.classList.contains('wp-nozoom')) return;
    if (!e.ctrlKey && !always && !active) { hint(); return; }
    e.preventDefault();
    hintEl.classList.remove('wp-show');
    zoomAt(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0025)), e.clientX, e.clientY);
  }, { passive: false });
  frame.addEventListener('pointerdown', function () { if (!root.classList.contains('wp-nozoom')) setActive(true); });
  document.addEventListener('pointerdown', function (e) { if (!root.contains(e.target)) setActive(false); }, true);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setActive(false); });

  // Drag to pan, two fingers to pinch; a drag never counts as a tap on a step, and never
  // selects text or drags a picture of the map (no selection, no native drag ghost)
  var pts = {}, drag = null, pinch = null, moved = false;
  function two() { var k = Object.keys(pts); return k.length === 2 ? [pts[k[0]], pts[k[1]]] : null; }
  svg.addEventListener('dragstart', function (e) { e.preventDefault(); });
  svg.addEventListener('pointerdown', function (e) {
    if (e.button > 0) return;
    if (e.pointerType !== 'touch') e.preventDefault();
    pts[e.pointerId] = { x: e.clientX, y: e.clientY };
    var p = two();
    if (p) {
      drag = null; moved = true;
      pinch = { d: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y), x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 };
    } else if (!pinch) {
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY }; moved = false;
    }
  });
  svg.addEventListener('pointermove', function (e) {
    if (!pts[e.pointerId]) return;
    pts[e.pointerId] = { x: e.clientX, y: e.clientY };
    var p = two();
    if (pinch && p) {
      var d = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y), mx = (p[0].x + p[1].x) / 2, my = (p[0].y + p[1].y) / 2;
      panBy(mx - pinch.x, my - pinch.y);
      if (pinch.d > 0) zoomAt(d / pinch.d, mx, my);
      pinch = { d: d, x: mx, y: my };
      return;
    }
    if (!drag || drag.id !== e.pointerId) return;
    if (!moved) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5 || !root.classList.contains('wp-zoomed')) return;
      moved = true;
      try { svg.setPointerCapture(e.pointerId); } catch (err) {}
      svg.classList.add('wp-drag');
    }
    panBy(e.clientX - drag.x, e.clientY - drag.y);
    drag.x = e.clientX; drag.y = e.clientY;
  });
  function up(e) {
    delete pts[e.pointerId];
    if (drag && drag.id === e.pointerId) drag = null;
    if (pinch && !two()) pinch = null;
    svg.classList.remove('wp-drag');
  }
  svg.addEventListener('pointerup', up);
  svg.addEventListener('pointercancel', up);
  svg.addEventListener('click', function (e) {
    if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; }
  }, true);

  // Keys while focus is inside the embed
  root.addEventListener('keydown', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey || root.classList.contains('wp-nozoom')) return;
    var k = e.key, step = 60;
    if (k === '+' || k === '=') zoomMid(1.5);
    else if (k === '-' || k === '_') zoomMid(1 / 1.5);
    else if (k === '0') fit();
    else if (root.classList.contains('wp-zoomed') && k.indexOf('Arrow') === 0)
      panBy(k === 'ArrowLeft' ? step : k === 'ArrowRight' ? -step : 0, k === 'ArrowUp' ? step : k === 'ArrowDown' ? -step : 0);
    else return;
    e.preventDefault();
  });

  // A step reached with Tab while zoomed in is brought into view
  function reveal(el) {
    var r = el.getBoundingClientRect(), s = svg.getBoundingClientRect();
    if (r.left >= s.left && r.right <= s.right && r.top >= s.top && r.bottom <= s.bottom) return;
    panBy(s.left + s.width / 2 - (r.left + r.width / 2), s.top + s.height / 2 - (r.top + r.height / 2));
  }

  // A narrower page or a shorter window changes the limits and the frame height
  if (window.ResizeObserver) new ResizeObserver(function () { apply(); }).observe(root);
  window.addEventListener('resize', apply);
  apply();
  function row(k, v) {
    var p = document.createElement('p');
    var s = document.createElement('span'); s.className = 'wp-k'; s.textContent = k + ': ';
    p.appendChild(s); p.appendChild(document.createTextNode(v)); return p;
  }
  function show(el) {
    clearTimeout(timer);
    var d = data[+el.getAttribute('data-step')]; if (!d) return;
    if (current) current.classList.remove('wp-on');
    current = el; el.classList.add('wp-on');
    tip.innerHTML = '';
    tip.style.setProperty('--wp-c', d.colour);
    var b = document.createElement('b'); b.textContent = (d.number ? d.number + '. ' : '') + d.label; tip.appendChild(b);
    if (d.lane) tip.appendChild(row('Lane', d.lane));
    if (d.owner) tip.appendChild(row('Done by', d.owner));
    if (d.system) tip.appendChild(row('System', d.system));
    if (d.duration) tip.appendChild(row('Typical time', d.duration));
    (d.blocks || []).forEach(function (bk, i) {
      var el;
      if (bk.type === 'line') { el = document.createElement('p'); el.textContent = bk.text; }
      else {
        el = document.createElement('ul');
        bk.items.forEach(function (t) { var li = document.createElement('li'); li.textContent = t; el.appendChild(li); });
      }
      el.className = i ? 'wp-d wp-dl' : 'wp-d';
      tip.appendChild(el);
    });
${ig.details.some((d) => d.opens) ? "    if (d.opens) { var o = document.createElement('a'); o.href = d.opens; o.target = '_blank'; o.rel = 'noopener noreferrer'; o.textContent = 'Open the linked map'; tip.appendChild(o); }\n" : ''}    if (d.link) { var a = document.createElement('a'); a.href = d.link; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = 'Open reference document'; tip.appendChild(a); }
    open = true;
    place(el);
  }
  // Under the visible part of the step, or above it when there is no room below; hidden
  // while the step is panned out of view
  function place(el) {
    var r = el.getBoundingClientRect(), s = svg.getBoundingClientRect(), o = root.getBoundingClientRect();
    var l = Math.max(r.left, s.left), rr = Math.min(r.right, s.right), t = Math.max(r.top, s.top), b = Math.min(r.bottom, s.bottom);
    tip.hidden = rr <= l || b <= t;
    if (tip.hidden) return;
    var left = (l + rr) / 2 - o.left - tip.offsetWidth / 2;
    tip.style.left = Math.max(0, Math.min(left, root.clientWidth - tip.offsetWidth)) + 'px';
    var top = b - o.top + 10, above = t - o.top - 10 - tip.offsetHeight;
    if (top + tip.offsetHeight > s.bottom - o.top && above >= s.top - o.top) top = above;
    tip.style.top = top + 'px';
  }
  function hide() {
    timer = setTimeout(function () {
      tip.hidden = true; open = false;
      if (current) current.classList.remove('wp-on');
      current = null;
    }, 150);
  }
  root.querySelectorAll('.wp-step').forEach(function (el) {
    el.addEventListener('mouseenter', function () { if (!drag || !moved) show(el); });
    el.addEventListener('mouseleave', hide);
    el.addEventListener('focus', function () {
      var kb = true;
      try { kb = el.matches(':focus-visible'); } catch (err) {}
      if (kb) reveal(el);
      show(el);
    });
    el.addEventListener('blur', hide);
    // A click closes the details only if they were open before it began: a tap also focuses
    // the step, which opens them, and must not close them again straight away
    el.addEventListener('pointerdown', function () { downOpen = current === el && open; downAt = Date.now(); });
    el.addEventListener('click', function () {
      var was = Date.now() - downAt < 1500 ? downOpen : current === el && open;
      downAt = 0;
      was ? hide() : show(el);
    });
    el.addEventListener('keydown', function (e) { if (e.key === 'Escape') hide(); });
  });
  tip.addEventListener('mouseenter', function () { clearTimeout(timer); });
  tip.addEventListener('mouseleave', hide);
})();
</script>
</div>`;
}

/** Wraps a snippet in a complete web page, for opening or sending as a file. */
export function htmlPage(snippet: string, title: string, theme: InfoTheme): string {
	const t = THEMES[theme];
	return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>body{margin:0;padding:32px 16px;background:${theme === 'dark' ? '#0E171E' : '#E9EEF1'};display:flex;justify-content:center;font-family:${FONT};color:${t.text}}</style>
</head>
<body>
${snippet}
</body>
</html>`;
}
