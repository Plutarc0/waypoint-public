/**
 * Path view: follows the map from its start, taking only the chosen arrow at
 * each decision, and returns what lies on that route.
 */
import type { Edge, Node } from '@xyflow/svelte';
import type { StepData } from './types';

export interface PathOption {
	edgeId: string;
	label: string;
}

export interface PathDecision {
	id: string;
	label: string;
	options: PathOption[];
	/** The chosen arrow, if one has been picked and still exists */
	chosen?: string;
}

export interface PathResult {
	nodes: Record<string, true>;
	edges: Record<string, true>;
	/** Decisions met along the route, in the order they are reached */
	decisions: PathDecision[];
	/** Steps on the route (excluding documents) */
	stepCount: number;
	/** True when the route reaches an end without an unanswered decision */
	complete: boolean;
}

export function computePath(nodes: Node[], edges: Edge[], choices: Record<string, string>): PathResult {
	const steps = nodes.filter((n) => n.type === 'step');
	const byId = new Map(steps.map((s) => [s.id, s]));
	const data = (n: Node) => n.data as StepData;
	const out = new Map<string, Edge[]>();
	const incoming = new Set<string>();
	for (const e of edges) {
		if (!byId.has(e.source) || !byId.has(e.target)) continue;
		const list = out.get(e.source) ?? [];
		list.push(e);
		out.set(e.source, list);
		incoming.add(e.target);
	}
	const byX = (a: Node, b: Node) => a.position.x - b.position.x || a.position.y - b.position.y;

	let starts = steps.filter((s) => data(s).kind === 'start');
	if (!starts.length) starts = steps.filter((s) => !incoming.has(s.id));
	starts.sort(byX);

	const onNodes: Record<string, true> = {};
	const onEdges: Record<string, true> = {};
	const decisions: PathDecision[] = [];
	let unanswered = false;
	const queue = [...starts];
	for (const s of starts) onNodes[s.id] = true;

	while (queue.length) {
		const n = queue.shift()!;
		const next = (out.get(n.id) ?? []).slice().sort((a, b) => byX(byId.get(a.target)!, byId.get(b.target)!));
		let follow = next;
		if (data(n).kind === 'decision' && next.length > 1) {
			const options = next.map((e, i) => ({
				edgeId: e.id,
				label: e.label ? String(e.label) : data(byId.get(e.target)!).label || `Option ${i + 1}`
			}));
			const chosen = options.some((o) => o.edgeId === choices[n.id]) ? choices[n.id] : undefined;
			decisions.push({ id: n.id, label: data(n).label || 'Decision', options, chosen });
			if (!chosen) unanswered = true;
			follow = chosen ? next.filter((e) => e.id === chosen) : [];
		}
		for (const e of follow) {
			onEdges[e.id] = true;
			if (!onNodes[e.target]) {
				onNodes[e.target] = true;
				queue.push(byId.get(e.target)!);
			}
		}
	}

	const stepCount = Object.keys(onNodes).filter((id) => data(byId.get(id)!).kind !== 'document').length;
	return { nodes: onNodes, edges: onEdges, decisions, stepCount, complete: !unanswered };
}

/** A readable name for a route, from the answers chosen, e.g. "Category 3, Yes". */
export function describePath(result: PathResult): string {
	const parts = result.decisions.map((d) => d.options.find((o) => o.edgeId === d.chosen)?.label).filter(Boolean);
	return parts.length ? parts.join(', ') : 'Main route';
}
