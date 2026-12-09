/**
 * R14: the kind of gateway a decision is. Waypoint had one decision shape, always an exclusive gateway, so a
 * parallel or inclusive split could not be drawn and never reached the BPMN file. A decision now carries its type
 * (StepData.gateway, missing = exclusive): the step toolbar sets it, BPMN view, pictures and the key draw its
 * marker, and the export writes it, with joins that match the split they close.
 */
import type { StepData } from './types';

export type GatewayType = 'exclusive' | 'parallel' | 'inclusive';

export const GATEWAY_ORDER: GatewayType[] = ['exclusive', 'parallel', 'inclusive'];

export const GATEWAYS: Record<GatewayType, { bpmn: string; simple: string; hint: string; tag: string }> = {
	exclusive: { bpmn: 'Exclusive gateway', simple: 'Either/or', hint: 'exactly one answer is taken', tag: 'exclusiveGateway' },
	parallel: { bpmn: 'Parallel gateway', simple: 'All at once', hint: 'every path runs, at the same time', tag: 'parallelGateway' },
	inclusive: { bpmn: 'Inclusive gateway', simple: 'One or more', hint: 'one or more paths run', tag: 'inclusiveGateway' }
};

/** A decision's gateway type; anything else, or none set, is exclusive */
export function gatewayOf(d: Pick<StepData, 'kind'> & { gateway?: unknown }): GatewayType {
	return d.kind === 'decision' && (d.gateway === 'parallel' || d.gateway === 'inclusive') ? d.gateway : 'exclusive';
}

/** Only exclusive and inclusive gateways may name a default path; a parallel one takes every path */
export const takesDefault = (g: GatewayType) => g !== 'parallel';

/**
 * The marker inside the diamond, as SVG, centred on (cx, cy): X for exclusive, + for parallel, a ring for inclusive.
 * `s` is half the marker's size; `attrs` styles it (stroke colour and width).
 */
export function gatewayMarker(g: GatewayType, cx: number, cy: number, s: number, attrs: string): string {
	const r = (v: number) => Math.round(v * 10) / 10;
	if (g === 'parallel') return `<path d="M${r(cx)} ${r(cy - s * 1.25)} V${r(cy + s * 1.25)} M${r(cx - s * 1.25)} ${r(cy)} H${r(cx + s * 1.25)}" fill="none" stroke-linecap="round" ${attrs}/>`;
	if (g === 'inclusive') return `<circle cx="${r(cx)}" cy="${r(cy)}" r="${r(s * 1.15)}" fill="none" ${attrs}/>`;
	return `<path d="M${r(cx - s)} ${r(cy - s)} L${r(cx + s)} ${r(cy + s)} M${r(cx + s)} ${r(cy - s)} L${r(cx - s)} ${r(cy + s)}" fill="none" stroke-linecap="round" ${attrs}/>`;
}
