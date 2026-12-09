/**
 * Graph helpers shared by the editor, the exporters and the measure script:
 * loops (back edges), flow order (ranks) and flow-order step numbers.
 *
 * Only steps (nodes of type `step`) and the edges between two steps count.
 * Positions break ties everywhere: left to right, then top to bottom.
 */
import type { Edge, Node } from '@xyflow/svelte';
import type { StepData } from '$lib/types';
import { gatewayOf } from '$lib/gateways';

const kindOf = (n: Node) => (n.data as StepData | undefined)?.kind;
const byPosition = (a: Node, b: Node) => a.position.x - b.position.x || a.position.y - b.position.y;

interface Graph {
	steps: Node[];
	byId: Map<string, Node>;
	/** Outgoing edges per step, targets left to right */
	out: Map<string, Edge[]>;
}

function graphOf(nodes: Node[], edges: Edge[]): Graph {
	const steps = nodes.filter((n) => n.type === 'step');
	const byId = new Map(steps.map((s) => [s.id, s]));
	const out = new Map<string, Edge[]>();
	for (const e of edges) {
		if (!byId.has(e.source) || !byId.has(e.target)) continue;
		const list = out.get(e.source) ?? [];
		list.push(e);
		out.set(e.source, list);
	}
	for (const list of out.values()) list.sort((a, b) => byPosition(byId.get(a.target)!, byId.get(b.target)!));
	return { steps, byId, out };
}

/**
 * Edges that point back to a step already on the current path (loops).
 * Depth-first search from the start events (left to right), then from any step
 * not reached; outgoing edges are followed in the order of their targets, left
 * to right.
 */
export function backEdges(nodes: Node[], edges: Edge[]): Set<string> {
	return backEdgesOf(graphOf(nodes, edges));
}

function backEdgesOf({ steps, out }: Graph): Set<string> {
	const state = new Map<string, 'open' | 'done'>();
	const back = new Set<string>();
	const visit = (root: string) => {
		const stack = [{ id: root, i: 0 }];
		state.set(root, 'open');
		while (stack.length) {
			const top = stack[stack.length - 1];
			const next = (out.get(top.id) ?? [])[top.i++];
			if (!next) {
				state.set(top.id, 'done');
				stack.pop();
				continue;
			}
			const s = state.get(next.target);
			if (s === 'open') back.add(next.id);
			else if (!s) {
				state.set(next.target, 'open');
				stack.push({ id: next.target, i: 0 });
			}
		}
	};
	const starts = steps.filter((s) => kindOf(s) === 'start').sort(byPosition);
	for (const s of [...starts, ...steps.slice().sort(byPosition)]) if (!state.has(s.id)) visit(s.id);
	return back;
}

/** Forward successors per step: the edges that are not back edges, duplicates removed */
function forwardOf(g: Graph): Map<string, string[]> {
	const back = backEdgesOf(g);
	const next = new Map<string, string[]>();
	for (const s of g.steps) next.set(s.id, []);
	for (const [id, list] of g.out) {
		const targets = next.get(id)!;
		for (const e of list) if (!back.has(e.id) && !targets.includes(e.target)) targets.push(e.target);
	}
	return next;
}

/**
 * Flow order: every step's position in a topological order of the map with
 * back edges ignored, so a step always comes after every step that leads to it.
 * Among steps that are ready at the same time, the leftmost goes first, then the
 * topmost. Returns step id to rank, 0 first.
 */
export function ranks(nodes: Node[], edges: Edge[]): Record<string, number> {
	const g = graphOf(nodes, edges);
	return ranksOf(g, forwardOf(g));
}

function ranksOf(g: Graph, next: Map<string, string[]>): Record<string, number> {
	const indegree = new Map(g.steps.map((s) => [s.id, 0]));
	for (const targets of next.values()) for (const t of targets) indegree.set(t, indegree.get(t)! + 1);
	const ready = g.steps.filter((s) => indegree.get(s.id) === 0);
	const out: Record<string, number> = {};
	let i = 0;
	while (ready.length) {
		// B82: take the first in position order (as a stable sort's first) without sorting the list each time
		let k = 0;
		for (let j = 1; j < ready.length; j++) if (byPosition(ready[j], ready[k]) < 0) k = j;
		const n = ready.splice(k, 1)[0];
		out[n.id] = i++;
		for (const t of next.get(n.id)!) {
			indegree.set(t, indegree.get(t)! - 1);
			if (indegree.get(t) === 0) ready.push(g.byId.get(t)!);
		}
	}
	return out;
}

/**
 * An alternative group: the branches of one decision that meet again at its join.
 * `regions[i]` holds the steps of branch i, from the decision up to (not
 * including) the join.
 */
export interface AlternativeGroup {
	decision: string;
	join: string;
	regions: Set<string>[];
}

/**
 * WHEN BRANCHES SHARE A NUMBER
 *
 * Steps are alternatives, and may share a number (9a, 9b), only when they sit on
 * different branches of the same decision and those branches rejoin before the
 * next shared step. Precisely, with back edges (loops) ignored:
 *
 * 1. A decision with two or more outgoing branches has a join: the step that the
 *    most of its branches lead to; if several do, the earliest in flow order.
 *    The join is the next shared step. A decision whose branches never meet has
 *    no join and no alternatives.
 * 2. A branch rejoins when every route from its first step reaches the join. A
 *    branch that never rejoins (it ends on its own, or meets the others only
 *    after the join) is not an alternative: its steps get numbers of their own.
 * 3. A branch's steps are the ones reachable from its first step without
 *    passing the join.
 * 4. Two steps are alternatives when some decision with at least two rejoining
 *    branches has both steps among its branches, and no branch holds both. (Two
 *    branches may merge before the join, as when two different answers both lead
 *    to a presentation; the shared steps then count as one route through that
 *    decision, but can still be alternatives to steps under a nested decision.)
 *
 * Numbers follow from that: each step gets the lowest number above every
 * numbered step before it in the flow, and above any step at that number that is
 * not its alternative. Steps that end up sharing a number get letters in flow
 * order (9a, 9b, ...); a number nobody shares has no letter.
 */
function alternativeGroups(g: Graph, next: Map<string, string[]>, rank: Record<string, number>): AlternativeGroup[] {
	const reach = new Map<string, Set<string>>();
	const reachOf = (id: string): Set<string> => {
		let r = reach.get(id);
		if (r) return r;
		r = new Set([id]);
		for (const t of next.get(id)!) for (const x of reachOf(t)) r.add(x);
		reach.set(id, r);
		return r;
	};
	// Fill bottom-up so the recursion stays shallow on long maps
	for (const id of Object.keys(rank).sort((a, b) => rank[b] - rank[a])) reachOf(id);

	const groups: AlternativeGroup[] = [];
	for (const d of g.steps) {
		// R14: only an exclusive decision's paths are alternatives (9a, 9b: only one happens); parallel and inclusive ones can all run
		if (kindOf(d) !== 'decision' || gatewayOf(d.data as StepData) !== 'exclusive') continue;
		const firsts = next.get(d.id)!;
		if (firsts.length < 2) continue;

		const count = new Map<string, number>();
		for (const f of firsts) for (const x of reachOf(f)) count.set(x, (count.get(x) ?? 0) + 1);
		let join: string | undefined;
		for (const [x, c] of count) {
			if (c < 2) continue;
			const best = join === undefined ? 0 : count.get(join)!;
			if (c > best || (c === best && rank[x] < rank[join!])) join = x;
		}
		if (join === undefined) continue;

		const reachesJoin = new Map<string, boolean>();
		const mustReach = (id: string): boolean => {
			if (id === join) return true;
			const known = reachesJoin.get(id);
			if (known !== undefined) return known;
			const succ = next.get(id)!;
			const ok = succ.length > 0 && succ.every(mustReach);
			reachesJoin.set(id, ok);
			return ok;
		};

		const regions: Set<string>[] = [];
		for (const f of firsts) {
			if (!mustReach(f)) continue;
			const region = new Set<string>();
			const stack: string[] = f === join ? [] : [f];
			while (stack.length) {
				const id = stack.pop()!;
				if (region.has(id)) continue;
				region.add(id);
				for (const t of next.get(id)!) if (t !== join) stack.push(t);
			}
			regions.push(region);
		}
		if (regions.length >= 2) groups.push({ decision: d.id, join, regions });
	}
	return groups;
}

export interface FlowNumber {
	/** The number without its letter: the step's place in the flow */
	rank: number;
	/** What is shown: "7", or "9a" when alternatives share the number */
	label: string;
}

/**
 * Flow-order numbers for the steps `numbered` accepts (see the rule above).
 * Every numbered step's rank is higher than that of every numbered step before
 * it in the flow, so numbers never run backwards along an arrow.
 */
/** Rule 4 above as a test: are two steps alternatives? */
function alternativesIn(groups: AlternativeGroup[]) {
	const branchesOf = (id: string, grp: AlternativeGroup) =>
		grp.regions.flatMap((r, i) => (r.has(id) ? [i] : []));
	return (a: string, b: string) =>
		groups.some((grp) => {
			const ba = branchesOf(a, grp);
			if (!ba.length) return false;
			const bb = branchesOf(b, grp);
			return bb.length > 0 && !bb.some((i) => ba.includes(i));
		});
}

/**
 * Are two steps alternatives (different answers of one decision whose branches
 * rejoin)? Used by the role and task grid (grid.ts) to letter steps that share a column.
 */
export function alternativesOf(nodes: Node[], edges: Edge[]): (a: string, b: string) => boolean {
	const g = graphOf(nodes, edges);
	const next = forwardOf(g);
	return alternativesIn(alternativeGroups(g, next, ranksOf(g, next)));
}

export function flowNumbers(
	nodes: Node[],
	edges: Edge[],
	numbered: (n: Node) => boolean
): Record<string, FlowNumber> {
	const g = graphOf(nodes, edges);
	const next = forwardOf(g);
	const rank = ranksOf(g, next);
	const alternatives = alternativesIn(alternativeGroups(g, next, rank));

	const prev = new Map<string, string[]>();
	for (const [id, targets] of next) for (const t of targets) prev.set(t, [...(prev.get(t) ?? []), id]);

	const order = Object.keys(rank).sort((a, b) => rank[a] - rank[b]);
	/** Lowest number the step (or, for unnumbered steps, the steps after it) may take */
	const floor = new Map<string, number>();
	const num = new Map<string, number>();
	const atNumber = new Map<number, string[]>();
	for (const id of order) {
		let lo = 1;
		for (const p of prev.get(id) ?? []) lo = Math.max(lo, num.has(p) ? num.get(p)! + 1 : floor.get(p)!);
		if (!numbered(g.byId.get(id)!)) {
			floor.set(id, lo);
			continue;
		}
		let n = lo;
		while ((atNumber.get(n) ?? []).some((other) => !alternatives(id, other))) n++;
		num.set(id, n);
		atNumber.set(n, [...(atNumber.get(n) ?? []), id]);
	}

	const out: Record<string, FlowNumber> = {};
	for (const [n, ids] of atNumber) {
		ids.forEach((id, i) => {
			out[id] = { rank: n, label: ids.length > 1 ? `${n}${letter(i)}` : `${n}` };
		});
	}
	return out;
}

/** a, b, ... z, then aa, ab, ... for very wide decisions */
export function letter(i: number): string {
	const a = 'abcdefghijklmnopqrstuvwxyz';
	return i < 26 ? a[i] : letter(Math.floor(i / 26) - 1) + a[i % 26];
}

/** The number part of a step label: "9a" and "9b" both give 9 */
export function labelRank(label: string): number {
	return parseInt(label, 10);
}
