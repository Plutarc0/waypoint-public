/**
 * The key for shapes and line styles: what a reader needs to know to read this
 * map, and nothing it does not use. Pure, like checkMap(): the infographic
 * export and the canvas key both draw from this one list, so they never differ.
 */
import type { Edge, Node } from '@xyflow/svelte';
import type { Notation, StepData, StepKind } from './types';
import { KINDS } from './kinds';
import { stepNumbers } from './infographic';
import { backEdges } from './graph';
import { GATEWAYS, gatewayOf, type GatewayType } from './gateways';

export type KeyItemId = 'start' | 'end' | 'decision' | 'parallel' | 'inclusive' | 'subprocess' | 'document' | 'dashed' | 'loopback' | 'default' | 'alternatives';

export interface KeyItem {
	id: KeyItemId;
	/** The shape to draw, for shape items */
	kind?: StepKind;
	/** R14: for decision items, the gateway type whose marker is drawn */
	gateway?: GatewayType;
	/** Shown next to the symbol, British English */
	label: string;
}

/** Fixed order of the key. The plain step is left out: every map has one. */
export const KEY_ORDER: KeyItemId[] = ['start', 'end', 'decision', 'parallel', 'inclusive', 'subprocess', 'document', 'dashed', 'loopback', 'default', 'alternatives'];

const SHAPE_TEXT: Partial<Record<StepKind, string>> = {
	decision: 'the answers label the arrows',
	subprocess: 'opens another map',
	document: 'a form, file or record'
};

/**
 * The items this map uses, in KEY_ORDER. Only steps and arrows between steps
 * count, as only those are drawn. `numbers` are the step numbers shown
 * (worked out from the map when omitted); letters such as 9a add the
 * "alternatives" item. Shape names follow the notation (BPMN names in BPMN).
 */
export function keyItems(nodes: Node[], edges: Edge[], notation: Notation, numbers?: Record<string, string>): KeyItem[] {
	const steps = nodes.filter((n) => n.type === 'step');
	const ids = new Set(steps.map((s) => s.id));
	const kinds = new Set(steps.map((s) => (s.data as StepData).kind));
	// R14: one decision item per gateway type the map uses ('decision' is the exclusive one)
	const gws = new Set(steps.filter((s) => (s.data as StepData).kind === 'decision').map((s) => gatewayOf(s.data as StepData)));
	// R1: BPMN draws every sequence flow solid, so it has no dashed or dotted arrow to explain
	const plainBpmn = notation === 'bpmn';
	const dashed = !plainBpmn && edges.some((e) => ids.has(e.source) && ids.has(e.target) && !!(e.data as { dashed?: boolean } | undefined)?.dashed);
	const loops = !plainBpmn && backEdges(steps, edges.filter((e) => ids.has(e.source) && ids.has(e.target))).size > 0;
	// R6: only BPMN draws the default answer's slash
	const dataById = new Map(steps.map((s) => [s.id, s.data as StepData]));
	const defaults =
		plainBpmn &&
		edges.some((e) => {
			const d = dataById.get(e.source);
			return ids.has(e.target) && d?.kind === 'decision' && gatewayOf(d) !== 'parallel' && !!(e.data as { default?: boolean } | undefined)?.default;
		});
	const nums = Object.values(numbers ?? stepNumbers(nodes, edges));
	const letters = nums.some((n) => /[a-z]$/i.test(n));
	const name = (k: StepKind) => (notation === 'bpmn' ? KINDS[k].bpmn : KINDS[k].name);

	const out: KeyItem[] = [];
	for (const id of KEY_ORDER) {
		if (id === 'dashed') {
			if (dashed) out.push({ id, label: 'Dashed arrow: information or a document handed over' });
		} else if (id === 'loopback') {
			if (loops) out.push({ id, label: 'Dotted arrow from a ring: goes back to an earlier step' });
		} else if (id === 'default') {
			if (defaults) out.push({ id, label: 'Slash at the start of an arrow: the default answer, taken when no other applies' });
		} else if (id === 'alternatives') {
			if (letters) out.push({ id, label: '9a, 9b: alternatives, only one of them happens' });
		} else if (id === 'decision' || id === 'parallel' || id === 'inclusive') {
			const g: GatewayType = id === 'decision' ? 'exclusive' : id;
			if (!gws.has(g)) continue;
			// A map whose decisions are all exclusive keeps the old wording
			const only = gws.size === 1 && g === 'exclusive';
			const label = only ? `${name('decision')}: ${SHAPE_TEXT.decision}` : notation === 'bpmn' ? `${GATEWAYS[g].bpmn}: ${GATEWAYS[g].hint}` : `Decision, ${GATEWAYS[g].simple.toLowerCase()}: ${GATEWAYS[g].hint}`;
			out.push({ id, kind: 'decision', gateway: g, label });
		} else if (kinds.has(id)) {
			const text = SHAPE_TEXT[id];
			out.push({ id, kind: id, label: text ? `${name(id)}: ${text}` : name(id) });
		}
	}
	return out;
}
