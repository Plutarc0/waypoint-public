/**
 * Mermaid export (B40): the map as a Mermaid flowchart, for wikis, Markdown and text diffs.
 * Compatible syntax (Open question 15a): documents as a parallelogram, the title as a `%%`
 * comment, so it works in older viewers too. Lanes become subgraphs; phases are not drawn.
 */
import type { Edge, Node } from '@xyflow/svelte';
import type { LaneData, ProcessMeta, StepData, StepKind } from '$lib/types';
import { STATUS_LABEL, laneAt, lanesOf } from '$lib/util';
import { shortDate } from '$lib/export/infographic';

export interface MermaidOptions {
	direction: 'LR' | 'TB';
	/** Lanes as subgraphs */
	lanes: boolean;
	/** Fill and edge colours by kind of step */
	colours: boolean;
}

/** Text inside a quoted Mermaid label: entity codes for the characters Mermaid reads itself */
export function mermaidText(t: string): string {
	return t
		.replace(/#/g, '#35;')
		.replace(/"/g, '#quot;')
		.replace(/</g, '#lt;')
		.replace(/>/g, '#gt;')
		.replace(/`/g, '#96;')
		.replace(/\r?\n/g, '<br/>');
}

/** One line for a `%%` comment */
const commentText = (t: string) => t.replace(/\s+/g, ' ').trim();

const SHAPE: Record<StepKind, [string, string]> = {
	start: ['(["', '"])'],
	end: ['(["', '"])'],
	task: ['["', '"]'],
	decision: ['{"', '"}'],
	subprocess: ['[["', '"]]'],
	document: ['[/"', '"/]']
};

const CLASS: Record<StepKind, string> = {
	start: 'start',
	end: 'finish',
	decision: 'decision',
	task: 'task',
	subprocess: 'task',
	document: 'document'
};

const CLASS_DEFS = [
	'  classDef start fill:#e3f1e9,stroke:#009e73,color:#1c2b33',
	'  classDef finish fill:#e3f1e9,stroke:#009e73,stroke-width:3px,color:#1c2b33',
	'  classDef decision fill:#fbefd5,stroke:#e69f00,color:#1c2b33',
	'  classDef task fill:#ffffff,stroke:#1c2b33,color:#1c2b33',
	'  classDef document fill:#dce7f4,stroke:#0072b2,color:#1c2b33'
];

/** The header lines: the title and the B05 facts as comments */
export function mermaidHeader(meta: ProcessMeta): string[] {
	const date = shortDate(meta.updatedAt);
	const facts = [`version ${meta.version}`, STATUS_LABEL[meta.status] ?? meta.status, date && `updated ${date}`].filter(Boolean).join(', ');
	return [`  %% ${commentText(meta.title) || 'Process'}`, `  %% Waypoint export: ${facts}`];
}

/**
 * Steps are named s1, s2, ... in map order, so ids stay unique whatever the step ids hold.
 * Lane membership comes from position, as everywhere else (steps have no parent).
 */
export function toMermaid(meta: ProcessMeta, nodes: Node[], edges: Edge[], opt: MermaidOptions): string {
	const steps = nodes.filter((n) => n.type === 'step');
	const id = new Map(steps.map((s, i) => [s.id, `s${i + 1}`]));
	const kindOf = (n: Node) => ((n.data as StepData).kind in SHAPE ? (n.data as StepData).kind : 'task');
	const line = (n: Node, pad: string) => {
		const [open, close] = SHAPE[kindOf(n)];
		return `${pad}${id.get(n.id)}${open}${mermaidText(String((n.data as StepData).label ?? ''))}${close}`;
	};

	const out = [`flowchart ${opt.direction}`, ...mermaidHeader(meta)];
	if (opt.lanes) {
		const lanes = lanesOf(nodes);
		const byLane = new Map<Node | null, Node[]>();
		for (const s of steps) {
			const lane = laneAt(lanes, s);
			byLane.set(lane, [...(byLane.get(lane) ?? []), s]);
		}
		lanes.forEach((lane, i) => {
			const inLane = byLane.get(lane);
			if (!inLane?.length) return;
			out.push(`  subgraph lane${i + 1}["${mermaidText((lane.data as LaneData).label || 'Lane')}"]`);
			for (const s of inLane) out.push(line(s, '    '));
			out.push('  end');
		});
		for (const s of byLane.get(null) ?? []) out.push(line(s, '  '));
	} else for (const s of steps) out.push(line(s, '  '));

	for (const e of edges) {
		const a = id.get(e.source);
		const b = id.get(e.target);
		if (!a || !b) continue;
		const dashed = !!(e.data as { dashed?: boolean } | undefined)?.dashed;
		const label = e.label ? String(e.label).trim() : '';
		out.push(`  ${a} ${dashed ? '-.->' : '-->'}${label ? `|"${mermaidText(label)}"|` : ''} ${b}`);
	}

	if (opt.colours && steps.length) {
		out.push(...CLASS_DEFS);
		const by = new Map<string, string[]>();
		for (const s of steps) {
			const c = CLASS[kindOf(s)];
			by.set(c, [...(by.get(c) ?? []), id.get(s.id)!]);
		}
		for (const [c, ids] of by) out.push(`  class ${ids.join(',')} ${c}`);
	}
	return out.join('\n') + '\n';
}
