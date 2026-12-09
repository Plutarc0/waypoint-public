/**
 * Loop-backs (B10): arrows that go back to an earlier step (backEdges() in graph.ts).
 * Always dotted, with a small ring where they leave their step (the return marker).
 * "Line" draws the whole route; "Jump" draws only a short stub at each end, labelled
 * "back to step 2" and "from step 7", instead of a long line across the map.
 * The editor (FlowEdge), the picture exporter and measure share these.
 */
import type { Side } from './geometry';

export type LoopBacks = 'line' | 'jump';

/** Dots: very short dashes with round caps. Kept apart from the information dash (6 5) */
export const LOOP_DASH = '0.5 6';
/** Length of each Jump stub, in map px */
export const JUMP_STUB = 30;
/** Radius of the return ring at the start of a loop-back */
export const RING_R = 4;

/**
 * BPMN line styles (R1): the specification says a sequence flow MUST be a solid single line and line styles MUST NOT be
 * changed, so in BPMN view and BPMN pictures loop-backs and arrows marked dashed are drawn solid, with no return ring.
 * Only a line to or from a document is dotted: it is exported as a data association, which BPMN draws dotted.
 */
export const bpmnDotted = (sourceKind: string | undefined, targetKind: string | undefined) => sourceKind === 'document' || targetKind === 'document';

/** "back to step 2" at the leaving end, "from step 7" at the arriving end; the name when there are no numbers */
export function jumpText(end: 'to' | 'from', number: string | undefined, name: string): string {
	const what = number ? `step ${number}` : `“${name.trim() || 'Untitled step'}”`;
	return end === 'to' ? `back to ${what}` : `from ${what}`;
}

/** Unit vector pointing out of a shape's side */
export function outward(side: Side): { x: number; y: number } {
	return side === 'l' ? { x: -1, y: 0 } : side === 't' ? { x: 0, y: -1 } : side === 'b' ? { x: 0, y: 1 } : { x: 1, y: 0 };
}
