import { MarkerType, type Node, type Edge } from '@xyflow/svelte';
import type { LaneData, PhaseData, ProcessMap, ProcessStatus, ProcessSummary, StepData, StepKind } from './types';

export const LANE_W = 2400;
export const LANE_H = 220;
export const ROUTE = '#0072B2';
export const DASHED = 'stroke-dasharray: 6 5;';

/** Pastel lane colours, worked out from INFO_COLOURS (see palette.ts) */
export { LANE_TINTS, laneTint, nextTint } from './palette';

export const STATUS_LABEL: Record<ProcessStatus, string> = {
	draft: 'Draft',
	review: 'In review',
	// Stored as 'published' so older files still open; Waypoint itself publishes nothing
	published: 'Saved'
};

export const EDGE_DEFAULTS = {
	type: 'smoothstep' as const,
	markerEnd: { type: MarkerType.ArrowClosed, color: ROUTE, width: 18, height: 18 }
};

export function uid(prefix = 'n') {
	const r =
		typeof crypto !== 'undefined' && 'randomUUID' in crypto
			? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
			: Math.random().toString(36).slice(2, 12);
	return `${prefix}${r}`;
}

export const snap = (v: number, grid = 20) => Math.round(v / grid) * grid;

export function laneNode(id: string, label: string, tint: number, y: number, height = LANE_H): Node {
	const data: LaneData = { label, tint };
	return {
		id,
		type: 'lane',
		position: { x: 0, y },
		width: LANE_W,
		height,
		data,
		draggable: false,
		selectable: false,
		connectable: false,
		deletable: false,
		focusable: false,
		zIndex: -2
	};
}

export function stepNode(
	id: string,
	kind: StepKind,
	label: string,
	x: number,
	y: number,
	extra: Partial<StepData> = {}
): Node {
	const data: StepData = { kind, label, ...extra };
	return { id, type: 'step', position: { x, y }, data, zIndex: 1 };
}

export function makeEdge(
	id: string,
	source: string,
	sourceHandle: string,
	target: string,
	targetHandle: string,
	opts: { label?: string; dashed?: boolean } = {}
): Edge {
	return {
		id,
		source,
		sourceHandle,
		target,
		targetHandle,
		...EDGE_DEFAULTS,
		label: opts.label,
		style: opts.dashed ? DASHED : undefined,
		data: { dashed: !!opts.dashed }
	};
}

/** Height of the phase name strip above the lanes */
export const PHASE_HEAD = 56;
export const MIN_PHASE_W = 160;

/** A phase band. Its height is set by syncFrame in the editor to cover all lanes. */
export function phaseNode(id: string, label: string, x: number, width: number, lanesHeight: number): Node {
	const data: PhaseData = { label };
	return {
		id,
		type: 'phase',
		position: { x, y: -PHASE_HEAD },
		width,
		height: lanesHeight + PHASE_HEAD,
		data,
		draggable: false,
		selectable: false,
		connectable: false,
		deletable: false,
		focusable: false,
		zIndex: -1
	};
}

export function phasesOf(nodes: Node[]) {
	return nodes.filter((n) => n.type === 'phase').sort((a, b) => a.position.x - b.position.x);
}

/** The phase a step sits in, judged by its horizontal centre. */
export function phaseAt(phases: Node[], n: Node): Node | null {
	const { w } = sizeOf(n);
	const cx = n.position.x + w / 2;
	return phases.find((p) => cx >= p.position.x && cx < p.position.x + (p.width ?? 0)) ?? null;
}

/** Phase letters: A, B, C ... Z, then AA, AB ... */
export function phaseLetter(i: number): string {
	return i < 26 ? String.fromCharCode(65 + i) : phaseLetter(Math.floor(i / 26) - 1) + phaseLetter(i % 26);
}

export function lanesOf(nodes: Node[]) {
	return nodes.filter((n) => n.type === 'lane').sort((a, b) => a.position.y - b.position.y);
}

export function sizeOf(n: Node) {
	return {
		w: n.measured?.width ?? n.width ?? 160,
		h: n.measured?.height ?? n.height ?? 72
	};
}

/** The lane a step sits in, judged by its vertical centre. */
export function laneAt(lanes: Node[], n: Node): Node | null {
	const { h } = sizeOf(n);
	const cy = n.position.y + h / 2;
	return (
		lanes.find((l) => cy >= l.position.y && cy < l.position.y + (l.height ?? LANE_H)) ?? null
	);
}

export function summary(m: ProcessMap): ProcessSummary {
	return {
		id: m.id,
		title: m.title,
		status: m.status,
		version: m.version,
		updatedAt: m.updatedAt,
		owner: m.owner
	};
}

export function download(filename: string, text: string | Blob, type: string) {
	const blob = new Blob([text], { type });
	const url = URL.createObjectURL(blob);
	const a = document.createElement('a');
	a.href = url;
	a.download = filename;
	document.body.appendChild(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function slug(s: string) {
	return (
		(s || 'process')
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-|-$/g, '') || 'process'
	);
}

export function errorText(e: unknown) {
	return e instanceof Error ? e.message : String(e);
}
