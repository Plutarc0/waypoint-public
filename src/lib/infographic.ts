/**
 * Shared rules for the infographic view, used by the editor and the exporter
 * so the export looks exactly like the screen.
 */
import type { Edge, Node } from '@xyflow/svelte';
import type { InfoTheme, LaneData, StepData, StepKind } from './types';
import type { Form } from './geometry';
import { laneAt, lanesOf } from './util';
import { flowNumbers } from './graph';
import { gridNumbers } from './grid';
import { INFO_COLOURS } from './palette';

/** Bold colours, one per lane (the master palette, see palette.ts) */
export { INFO_COLOURS };
export const NO_LANE_COLOUR = '#64748B';

export const colourFor = (laneIndex: number | undefined) =>
	laneIndex === undefined || laneIndex < 0
		? NO_LANE_COLOUR
		: INFO_COLOURS[laneIndex % INFO_COLOURS.length];

export interface ThemeColours {
	bg: string;
	dots: string;
	surface: string;
	text: string;
	text2: string;
	edge: string;
	labelBg: string;
	laneAlpha: number;
}

export const THEMES: Record<InfoTheme, ThemeColours> = {
	dark: {
		bg: '#15222C',
		dots: '#26363F',
		surface: '#1D2E39',
		text: '#EEF3F6',
		text2: '#9DB0BB',
		edge: '#7D93A1',
		labelBg: '#243744',
		laneAlpha: 0.07
	},
	light: {
		bg: '#F6F8FA',
		dots: '#DCE3E8',
		surface: '#FFFFFF',
		text: '#16232C',
		text2: '#5B6B75',
		edge: '#93A3AD',
		labelBg: '#FFFFFF',
		laneAlpha: 0.08
	}
};

/** Fixed shape sizes in the infographic view (editor CSS uses the same numbers) */
export const INFO_SIZE: Record<StepKind, { w: number; h: number }> = {
	start: { w: 64, h: 64 },
	end: { w: 64, h: 64 },
	task: { w: 232, h: 88 },
	subprocess: { w: 232, h: 88 },
	decision: { w: 76, h: 76 },
	document: { w: 196, h: 60 }
};

/** Shapes whose name sits underneath rather than inside */
export const LABEL_BELOW: StepKind[] = ['start', 'end', 'decision'];

/** The outline arrows meet (B11b): decisions are diamonds; start and end are circles, except Simple's pills */
export function formOf(kind: StepKind, notation: 'infographic' | 'simple' | 'bpmn'): Form {
	if (kind === 'decision') return 'diamond';
	if ((kind === 'start' || kind === 'end') && notation !== 'simple') return 'circle';
	return 'rect';
}

/**
 * The pale ring round an Infographic start event reaches this far beyond its 64 px circle (the picture's
 * r 37.5 ring with a 3 px stroke, the canvas's 4 px gap and 3 px ring): arrows end on the ring (B70)
 */
export const START_RING = 7;

/** How far right of the shape's centre a name moved aside starts (B11b) */
export const NAME_ASIDE = 24;

/**
 * Shapes with the name underneath and an arrow on their bottom side: their name moves beside
 * that arrow, left-aligned just right of it, so no arrow runs through its own name (B11b)
 */
export function namesAside(nodes: Node[], edges: Edge[], nameBelow: (kind: StepKind) => boolean = (k) => LABEL_BELOW.includes(k)): Set<string> {
	const below = new Set(nodes.filter((n) => n.type === 'step' && nameBelow((n.data as StepData).kind)).map((n) => n.id));
	const out = new Set<string>();
	for (const e of edges) {
		if (e.sourceHandle === 'b' && below.has(e.source)) out.add(e.source);
		if (e.targetHandle === 'b' && below.has(e.target)) out.add(e.target);
	}
	return out;
}

/** Lane colour index for every step (-1 when a step is outside all lanes) */
export function laneIndexByStep(nodes: Node[]): Record<string, number> {
	const lanes = lanesOf(nodes);
	const out: Record<string, number> = {};
	for (const n of nodes) {
		if (n.type !== 'step') continue;
		const lane = laneAt(lanes, n);
		out[n.id] = lane ? ((lane.data as LaneData).tint ?? lanes.indexOf(lane)) : -1;
	}
	return out;
}

/** Steps that carry a number: work steps and sub-processes */
export const isNumbered = (n: Node) => {
	const k = (n.data as StepData).kind;
	return k === 'task' || k === 'subprocess';
};

/**
 * Numbers the work steps (steps and sub-processes) in the order the process
 * flows, as labels: "7", or "9a", "9b" for alternatives on branches of one
 * decision that rejoin. Loops are ignored. The rule is in `src/lib/graph.ts`.
 * With the role and task grid on (`grid`), numbers come from columns instead:
 * see `gridNumbers` in `src/lib/grid.ts`.
 */
export function stepNumbers(nodes: Node[], edges: Edge[], grid = false): Record<string, string> {
	if (grid) return gridNumbers(nodes, edges, isNumbered);
	const numbers: Record<string, string> = {};
	for (const [id, n] of Object.entries(flowNumbers(nodes, edges, isNumbered))) numbers[id] = n.label;
	return numbers;
}
