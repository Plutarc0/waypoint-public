/**
 * The Overview's content: one card per phase with its steps in flow order, the counts and the
 * lanes involved, plus a "Not in a phase" card for steps outside every phase. Shown by
 * Overview.svelte and drawn as a picture by export/overview.ts (B14), so both list the same.
 */
import type { Node } from '@xyflow/svelte';
import { colourFor } from '$lib/infographic';
import { labelRank } from '$lib/graph';
import { lanesOf, phaseAt, phaseLetter, phasesOf } from '$lib/util';
import type { LaneData, PhaseData, StepData, StepKind } from '$lib/types';

export interface PhaseCard {
	id: string | null;
	letter: string;
	label: string;
	steps: number;
	decisions: number;
	documents: number;
	lanes: { id: string; label: string; colour: string }[];
	items: { number?: string; label: string; kind: StepKind }[];
}

/** numberOf: step number by step id; laneIdOf: lane id by step id (both from the map's state) */
export function phaseCards(nodes: Node[], numberOf: Record<string, string>, laneIdOf: Record<string, string | null | undefined>): PhaseCard[] {
	const lanes = lanesOf(nodes);
	const phases = phasesOf(nodes);
	const steps = nodes.filter((n) => n.type === 'step');
	const card = (id: string | null, letter: string, label: string, inside: Node[]): PhaseCard => {
		const kinds = inside.map((s) => (s.data as StepData).kind);
		const laneIds = [...new Set(inside.map((s) => laneIdOf[s.id]).filter((x): x is string => !!x))];
		const order = (s: Node) => (s.id in numberOf ? labelRank(numberOf[s.id]) : Infinity);
		const sorted = inside
			.slice()
			.sort((a, b) => a.position.x - b.position.x || order(a) - order(b) || (numberOf[a.id] ?? '').localeCompare(numberOf[b.id] ?? ''));
		return {
			id,
			letter,
			label,
			steps: kinds.filter((k) => k === 'task' || k === 'subprocess').length,
			decisions: kinds.filter((k) => k === 'decision').length,
			documents: kinds.filter((k) => k === 'document').length,
			lanes: lanes
				.filter((l) => laneIds.includes(l.id))
				.map((l) => ({ id: l.id, label: (l.data as LaneData).label, colour: colourFor((l.data as LaneData).tint ?? lanes.indexOf(l)) })),
			items: sorted.map((s) => ({ number: numberOf[s.id], label: (s.data as StepData).label, kind: (s.data as StepData).kind }))
		};
	};
	const cards = phases.map((p, i) => card(p.id, phaseLetter(i), (p.data as PhaseData).label, steps.filter((s) => phaseAt([p], s))));
	const loose = phases.length ? steps.filter((s) => !phaseAt(phases, s)) : [];
	if (loose.length) cards.push(card(null, '', 'Not in a phase', loose));
	return cards;
}

/** "5 steps, 2 decisions, 1 document" */
export function cardSummary(c: PhaseCard): string {
	const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
	const parts = [count(c.steps, 'step', 'steps')];
	if (c.decisions) parts.push(count(c.decisions, 'decision', 'decisions'));
	if (c.documents) parts.push(count(c.documents, 'document', 'documents'));
	return parts.join(', ');
}
