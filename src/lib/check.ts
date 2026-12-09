/**
 * Map check: things on a map worth fixing before it is shared. Pure: takes the
 * map's nodes and edges and returns a list, changes nothing and needs no screen,
 * so the export preview, the review loop (B18) and the flow brief (B19) can all
 * use it.
 *
 * Cut names are judged with the exporter's own layout functions
 * (`stepNameLines`, `laneNameLines`, `phaseNameLines` in export/infographic.ts),
 * so this list and `npm run measure` always agree.
 */
import type { Edge, Node } from '@xyflow/svelte';
import type { LaneData, PhaseData, ProcessMap, StepData } from './types';
import { contentBox, isCut, laneNameLines, nameBoxes, phaseNameLines, phaseSpan, shownName, stepNameLines } from './export/arrows';
import { plainNameLines, type PlainNotation } from './export/notations';
import { LANE_H, laneAt, lanesOf, phaseAt, phasesOf } from './util';
import { LONG_DESCRIPTION, descriptionSize } from './description';
import { backwardArrows, sameColumnArrows } from './grid';
import { formOf, isNumbered, namesAside, stepNumbers } from './infographic';
import { alternativesOf, backEdges, labelRank } from './graph';
import { edgesCrossingShapes } from './router';
import { gatewayOf } from './gateways';

export type IssueKind =
	| 'truncated-label'
	| 'unlabelled-branch'
	| 'edge-crosses-shape'
	| 'dead-end'
	| 'no-way-in'
	| 'outside-lane'
	| 'outside-phase'
	| 'backward-arrow'
	| 'same-column-arrow'
	| 'alternatives-apart'
	| 'long-description';

/** All kinds, in the order the list shows them */
export const ISSUE_KINDS: IssueKind[] = [
	'truncated-label',
	'unlabelled-branch',
	'edge-crosses-shape',
	'dead-end',
	'no-way-in',
	'outside-lane',
	'outside-phase',
	'backward-arrow',
	'same-column-arrow',
	'alternatives-apart',
	'long-description'
];

export interface MapIssue {
	kind: IssueKind;
	/** The step concerned, if any */
	stepId?: string;
	/** For a cut lane or phase name */
	laneId?: string;
	phaseId?: string;
	/** For an arrow (backward-arrow: `stepId` is the step it starts from; same-column-arrow: the step it leads to) */
	edgeId?: string;
	/** One sentence for people, British English */
	message: string;
}

export interface CheckOptions {
	/** Only these kinds (all when omitted) */
	kinds?: IssueKind[];
	/** The map's role and task grid is on: arrows going back a column or within one column are listed (grid.ts) */
	grid?: boolean;
	/** Cut names as the Simple or BPMN picture draws them (B44); the infographic's when omitted */
	notation?: PlainNotation;
}

const quote = (name: string, what: string) => (name ? `${what} "${name}"` : `An unnamed ${what.toLowerCase()}`);
const plain = (s: string) => s.trim().split(/\s+/).filter(Boolean).join(' ');

export function checkMap(map: Pick<ProcessMap, 'nodes' | 'edges'>, opts: CheckOptions = {}): MapIssue[] {
	const want = new Set(opts.kinds ?? ISSUE_KINDS);
	const nodes: Node[] = map.nodes;
	const edges: Edge[] = map.edges;
	const steps = nodes.filter((n) => n.type === 'step');
	const stepIds = new Set(steps.map((s) => s.id));
	const lanes = lanesOf(nodes);
	const phases = phasesOf(nodes);
	const data = (n: Node) => n.data as StepData;
	const name = (n: Node) => plain(data(n).label || '');
	const out: { issue: MapIssue; x: number }[] = [];
	const add = (issue: MapIssue, x: number) => out.push({ issue, x });

	if (want.has('truncated-label')) {
		const pn = opts.notation;
		const where = pn ? `the ${pn === 'bpmn' ? 'BPMN' : 'Simple'} picture` : 'the infographic';
		for (const s of steps) {
			// Simple and BPMN draw the full name; the infographic its short name if it has one
			const shown = pn ? name(s) : shownName(data(s));
			if (!shown) continue;
			const lines = pn ? plainNameLines(s, pn) : stepNameLines(data(s));
			if (!isCut(lines, shown)) continue;
			const short = !!plain(data(s).shortLabel || '');
			add(
				{
					kind: 'truncated-label',
					stepId: s.id,
					message: `${quote(name(s), 'Step')} is cut short in ${where}, as "${plain(lines.join(' '))}". ${pn ? 'Shorten its name.' : short ? 'Shorten its short name.' : 'Give it a short name.'}`
				},
				s.position.x
			);
		}
		for (const [i, l] of lanes.entries()) {
			const label = plain((l.data as LaneData).label || 'Lane');
			const lines = laneNameLines(label, l.height ?? LANE_H);
			if (isCut(lines, label)) {
				add(
					{
						kind: 'truncated-label',
						laneId: l.id,
						message: `Lane "${label}" is cut short in ${where}, as "${plain(lines.join(' '))}". Shorten the name.`
					},
					// Lanes first, top to bottom
					-1e9 + i
				);
			}
		}
		const { x0, x1 } = contentBox(nodes);
		for (const ph of phases) {
			const label = plain((ph.data as PhaseData).label || '');
			if (!label) continue;
			const span = phaseSpan(ph, x0, x1);
			const lines = span ? phaseNameLines(label, span.room) : [];
			if (!isCut(lines, label)) continue;
			add(
				{
					kind: 'truncated-label',
					phaseId: ph.id,
					message: span
						? `Phase "${label}" is cut short in ${where}, as "${plain(lines.join(' '))}". Shorten the name or widen the phase.`
						: `Phase "${label}" is too narrow to show in ${where}. Widen the phase.`
				},
				ph.position.x
			);
		}
	}

	// Arrows out of each step, to other steps (the only arrows the map draws), and the steps an arrow reaches
	const outOf = new Map<string, Edge[]>();
	const reached = new Set<string>();
	for (const e of edges) {
		if (!stepIds.has(e.source) || !stepIds.has(e.target)) continue;
		outOf.set(e.source, [...(outOf.get(e.source) ?? []), e]);
		reached.add(e.target);
	}

	for (const s of steps) {
		const kind = data(s).kind;
		const x = s.position.x;
		const outs = outOf.get(s.id) ?? [];

		// R14: a parallel decision takes every path, so its arrows need no answers
		if (want.has('unlabelled-branch') && kind === 'decision' && gatewayOf(data(s)) !== 'parallel' && outs.length >= 2) {
			const bare = outs.filter((e) => !plain(String(e.label ?? ''))).length;
			if (bare) {
				add(
					{
						kind: 'unlabelled-branch',
						stepId: s.id,
						message: `${quote(name(s), 'Decision')} has ${bare} of ${outs.length} branches without a label. Name each answer, such as Yes or No.`
					},
					x
				);
			}
		}

		// End events finish the process; a document is an output and may stand alone
		if (want.has('dead-end') && kind !== 'end' && kind !== 'document' && !outs.length) {
			add({ kind: 'dead-end', stepId: s.id, message: `${quote(name(s), 'Step')} leads nowhere: it has no arrow out and is not an end.` }, x);
		}

		// B57: a start begins the process; a document may stand alone
		if (want.has('no-way-in') && kind !== 'start' && kind !== 'document' && !reached.has(s.id)) {
			add({ kind: 'no-way-in', stepId: s.id, message: `${quote(name(s), 'Step')} has no way in: no arrow leads to it and it is not a start.` }, x);
		}

		if (want.has('outside-lane') && lanes.length && !laneAt(lanes, s)) {
			add({ kind: 'outside-lane', stepId: s.id, message: `${quote(name(s), 'Step')} is not in a lane, so no one is shown doing it.` }, x);
		}

		if (want.has('outside-phase') && phases.length && !phaseAt(phases, s)) {
			add({ kind: 'outside-phase', stepId: s.id, message: `${quote(name(s), 'Step')} is not in a phase.` }, x);
		}

		// Advice, not an error: long text is hard to scan in the details
		if (want.has('long-description')) {
			const { words, lines } = descriptionSize(data(s).description);
			if (words > LONG_DESCRIPTION.words || lines > LONG_DESCRIPTION.lines) {
				add(
					{
						kind: 'long-description',
						stepId: s.id,
						message: `${quote(name(s), 'Step')} has a long description (${words} words, ${lines} ${lines === 1 ? 'line' : 'lines'}). Consider a few short "- " points instead.`
					},
					x
				);
			}
		}
	}

	// Arrows the router could not take round a shape (B11): listed so the picture is not trusted blindly
	if (want.has('edge-crosses-shape')) {
		const byId = new Map(steps.map((s) => [s.id, s]));
		const ends = new Map(edges.map((e) => [e.id, e]));
		for (const c of edgesCrossingShapes(nodes, edges, (b) => nameBoxes(nodes, b, namesAside(nodes, edges)))) {
			const e = ends.get(c.edgeId)!;
			const a = byId.get(e.source)!;
			const b = byId.get(e.target)!;
			const hit = byId.get(c.stepId)!;
			const q = (n: Node) => quote(name(n), 'step').replace(/^An u/, 'an u');
			add(
				{
					kind: 'edge-crosses-shape',
					stepId: hit.id,
					edgeId: e.id,
					message: `The arrow from ${q(a)} to ${q(b)} runs behind ${q(hit)}, so it looks as if they are connected. Move a step to make room.`
				},
				hit.position.x
			);
		}
	}

	if (want.has('backward-arrow') && opts.grid) {
		const byId = new Map(steps.map((s) => [s.id, s]));
		for (const e of backwardArrows(nodes, edges)) {
			const a = byId.get(e.source)!;
			const b = byId.get(e.target)!;
			add(
				{
					kind: 'backward-arrow',
					stepId: a.id,
					edgeId: e.id,
					message: `The arrow from ${quote(name(a), 'step').replace(/^An u/, 'an u')} to ${quote(name(b), 'step').replace(/^An u/, 'an u')} goes back to an earlier column. Does it loop back, or is a card in the wrong column?`
				},
				a.position.x
			);
		}
	}

	// R5: a forward arrow that still leaves a box on its left or arrives on its right reads against the flow, whatever the
	// columns (Camunda: no outgoing flows on the left of a symbol, no incoming ones on its right). Circles and diamonds
	// are left out: the router always puts those ends on an allowed tip
	if (want.has('backward-arrow')) {
		const byId = new Map(steps.map((s) => [s.id, s]));
		const back = backEdges(nodes, edges);
		const boxy = (n: Node) => formOf((n.data as StepData).kind, opts.notation ?? 'infographic') === 'rect';
		const q = (n: Node) => quote(name(n), 'step').replace(/^An u/, 'an u');
		for (const e of edges) {
			const a = byId.get(e.source);
			const b = byId.get(e.target);
			if (!a || !b || a === b || back.has(e.id)) continue;
			const outLeft = e.sourceHandle === 'l' && boxy(a);
			const inRight = e.targetHandle === 'r' && boxy(b);
			if (!outLeft && !inRight) continue;
			const where = outLeft && inRight ? `leaves ${q(a)} on its left and arrives on the right of ${q(b)}` : outLeft ? `leaves ${q(a)} on its left` : `arrives on the right of ${q(b)}`;
			add(
				{
					kind: 'backward-arrow',
					stepId: a.id,
					edgeId: e.id,
					message: `The arrow from ${q(a)} to ${q(b)} ${where}, against the reading direction. Draw it out of a right, top or bottom side and into a left, top or bottom side.`
				},
				a.position.x
			);
		}
	}

	// Numbered steps in one column share a number, so an arrow between them contradicts it
	if (want.has('same-column-arrow') && opts.grid) {
		const byId = new Map(steps.map((s) => [s.id, s]));
		for (const e of sameColumnArrows(nodes, edges, isNumbered)) {
			const a = byId.get(e.source)!;
			const b = byId.get(e.target)!;
			add(
				{
					kind: 'same-column-arrow',
					stepId: b.id,
					edgeId: e.id,
					message: `${quote(name(b), 'Step')} shares a number with ${quote(name(a), 'step').replace(/^An u/, 'an u')}, which leads to it. Should it move one column right?`
				},
				b.position.x
			);
		}
	}

	// The first steps of two answers of one decision, alternatives by the arrows (9a, 9b),
	// that the columns give different numbers: the grid then reads as one after the other
	if (want.has('alternatives-apart') && opts.grid) {
		const byArrows = stepNumbers(nodes, edges, false);
		const byColumn = stepNumbers(nodes, edges, true);
		const alternatives = alternativesOf(nodes, edges);
		const byId = new Map(steps.map((s) => [s.id, s]));
		for (const d of steps.filter((s) => data(s).kind === 'decision')) {
			const firsts = [...new Set((outOf.get(d.id) ?? []).map((e) => e.target))]
				.filter((id) => byColumn[id] && byArrows[id])
				.sort((a, b) => labelRank(byColumn[a]) - labelRank(byColumn[b]) || byId.get(a)!.position.y - byId.get(b)!.position.y);
			for (let i = 0; i < firsts.length; i++) {
				for (let j = i + 1; j < firsts.length; j++) {
					const [a, b] = [firsts[i], firsts[j]];
					if (labelRank(byArrows[a]) !== labelRank(byArrows[b]) || labelRank(byColumn[a]) === labelRank(byColumn[b]) || !alternatives(a, b)) continue;
					const [sa, sb] = [byId.get(a)!, byId.get(b)!];
					add(
						{
							kind: 'alternatives-apart',
							stepId: b,
							message: `${quote(name(sb), 'Step')} (${byColumn[b]}) and ${quote(name(sa), 'step').replace(/^An u/, 'an u')} (${byColumn[a]}) are different answers of ${quote(name(d), 'decision').replace(/^An u/, 'an u')} but have different numbers. Put them in the same column?`
						},
						sb.position.x
					);
				}
			}
		}
	}

	const order = (k: IssueKind) => ISSUE_KINDS.indexOf(k);
	return out.sort((a, b) => order(a.issue.kind) - order(b.issue.kind) || a.x - b.x).map((o) => o.issue);
}

/** Headings for each kind, for lists */
export const ISSUE_TITLE: Record<IssueKind, string> = {
	'truncated-label': 'Names cut short',
	'unlabelled-branch': 'Answers without a label',
	'edge-crosses-shape': 'Arrows behind a step',
	'dead-end': 'Steps that lead nowhere',
	'no-way-in': 'Steps nothing leads to',
	'outside-lane': 'Steps outside every lane',
	'outside-phase': 'Steps outside every phase',
	'backward-arrow': 'Arrows going back a column',
	'same-column-arrow': 'Arrows within one column',
	'alternatives-apart': 'Alternatives with different numbers',
	'long-description': 'Descriptions that could be shorter'
};
