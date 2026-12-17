/**
 * Map compiler (B86): turns a text spec into a .waypoint.json that Waypoint (and Waypoint Mini) opens
 * as if a person had drawn it. Scripts only: never shipped in the app.
 *
 *   node scripts/run.mjs scripts/compile.ts <spec.wpt> [out.waypoint.json] [--date YYYY-MM-DD]
 *
 * Nodes and arrows are made with the app's own helpers (laneNode, stepNode, phaseNode, makeEdge),
 * laid out with Tidy (tidyLayout) and saved with toProcessJson, so the file format cannot drift.
 * The same spec and date always give the same bytes. The spec format is in README.md.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import type { Edge, Node } from '@xyflow/svelte';
import type { ProcessMap, ProcessStatus, SavedPath, StepData, StepKind } from '$lib/types';
import { LANE_H, LANE_W, MIN_PHASE_W, PHASE_HEAD, laneNode, makeEdge, nextTint, phaseNode, stepNode } from '$lib/util';
import { tidyLayout } from '$lib/layout';
import { checkMap, type MapIssue } from '$lib/check';
import { toProcessJson } from '$lib/export/json';
import { COL_W, GRID_X0 } from '$lib/grid';
import { INFO_SIZE } from '$lib/infographic';
import { ICONS } from '$lib/icons';

export const KINDS: StepKind[] = ['start', 'task', 'decision', 'subprocess', 'document', 'end'];
const STATUSES: ProcessStatus[] = ['draft', 'review', 'published'];
const STEP_KEYS = ['owner', 'system', 'duration', 'link', 'icon', 'shortLabel', 'description'] as const;
type StepKey = (typeof STEP_KEYS)[number];
const HEADER_KEYS = ['title', 'description', 'owner', 'status', 'id'] as const;

/** Map check kinds that make the compiler exit with 1 (the file is still written) */
export const FAILING_ISSUES = ['dead-end', 'no-way-in', 'unlabelled-branch', 'unknown-id'] as const;

/** A mistake in the spec: nothing is written */
export class SpecError extends Error {
	constructor(readonly errors: { line: number; message: string }[]) {
		super(errors.map((e) => `line ${e.line}: ${e.message}`).join('\n'));
	}
}

export interface CompileIssue {
	kind: MapIssue['kind'] | 'unknown-id';
	message: string;
	stepId?: string;
}

export interface CompileResult {
	map: ProcessMap;
	json: string;
	issues: CompileIssue[];
	/** True when an issue in FAILING_ISSUES was found */
	failed: boolean;
}

interface StepSpec {
	line: number;
	id: string;
	kind: StepKind;
	label: string;
	lane?: string;
	phase?: string;
	extra: Partial<Record<StepKey, string>>;
}
interface ArrowSpec {
	line: number;
	from: string;
	to: string;
	label?: string;
	dashed: boolean;
}
interface PathSpec {
	line: number;
	name: string;
	choices: { decision: string; target: string }[];
}

/** The line without its comment: `#` at the start or after a space, outside double quotes */
function stripComment(line: string): string {
	let quoted = false;
	for (let i = 0; i < line.length; i++) {
		const c = line[i];
		if (c === '"') quoted = !quoted;
		else if (c === '#' && !quoted && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i);
	}
	return line;
}

const unquote = (s: string) => {
	const t = s.trim();
	return t.length >= 2 && t.startsWith('"') && t.endsWith('"') ? t.slice(1, -1) : t;
};

const ID = '[A-Za-z0-9_][A-Za-z0-9_.-]*';
const STEP_RE = new RegExp(`^(\\S+)\\s+(${ID})\\s+"([^"]*)"(?:\\s+@(\\S+))?\\s*$`);
const LANE_RE = new RegExp(`^lane\\s+(${ID})\\s+"([^"]*)"\\s*$`);
const PHASE_RE = new RegExp(`^phase\\s+(?:(${ID})\\s+)?"([^"]*)"\\s*$`);
const ARROW_RE = new RegExp(`^(${ID})\\s*(->|\\.\\.>)\\s*(${ID})\\s*(?::\\s*(.*))?$`);
const PATH_RE = /^path\s+"([^"]*)"\s*:\s*(.*)$/;
const KEY_RE = /^([A-Za-z]+)\s*:\s?(.*)$/;

export interface ParsedSpec {
	meta: { title: string; description: string; owner: string; status: ProcessStatus; id?: string };
	lanes: { line: number; id: string; label: string }[];
	phases: { line: number; id: string; label: string }[];
	steps: StepSpec[];
	arrows: ArrowSpec[];
	paths: PathSpec[];
}

/** Reads a spec; throws SpecError listing every mistake with its line number. */
export function parseSpec(text: string): ParsedSpec {
	const errors: { line: number; message: string }[] = [];
	const err = (line: number, message: string) => errors.push({ line, message });
	const out: ParsedSpec = {
		meta: { title: 'Untitled process', description: '', owner: '', status: 'draft' },
		lanes: [],
		phases: [],
		steps: [],
		arrows: [],
		paths: []
	};
	let phase: string | undefined;
	let step: StepSpec | undefined;
	let lastKey: StepKey | undefined;

	text.replace(/\r\n?/g, '\n')
		.split('\n')
		.forEach((raw, i) => {
			const no = i + 1;
			const body = stripComment(raw).replace(/\s+$/, '');
			if (!body.trim()) return;
			const indented = /^\s/.test(body);
			const line = body.trim();

			if (indented) {
				if (!step) return err(no, 'an indented line must follow a step');
				if (line.startsWith('- ') || line === '-') {
					if (lastKey !== 'description') return err(no, 'a "- " bullet must follow a description line');
					step.extra.description = `${step.extra.description ? step.extra.description + '\n' : ''}${line}`;
					return;
				}
				const m = KEY_RE.exec(line);
				if (!m) return err(no, `cannot read "${line}": expected key: value`);
				const key = m[1] as StepKey;
				if (!STEP_KEYS.includes(key)) return err(no, `unknown step field "${m[1]}" (known: ${STEP_KEYS.join(', ')})`);
				const value = unquote(m[2]);
				if (key === 'icon' && value && !ICONS[value]) return err(no, `unknown icon "${value}" (known: ${Object.keys(ICONS).join(', ')})`);
				if (key === 'description' && step.extra.description) step.extra.description += `\n${value}`;
				else step.extra[key] = value;
				lastKey = key;
				return;
			}
			step = undefined;
			lastKey = undefined;

			let m: RegExpExecArray | null;
			if ((m = LANE_RE.exec(line))) {
				out.lanes.push({ line: no, id: m[1], label: m[2] });
			} else if ((m = PHASE_RE.exec(line))) {
				const id = m[1] ?? `phase-${out.phases.length + 1}`;
				out.phases.push({ line: no, id, label: m[2] });
				phase = id;
			} else if ((m = PATH_RE.exec(line))) {
				const choices: PathSpec['choices'] = [];
				for (const part of m[2].split(',').map((s) => s.trim()).filter(Boolean)) {
					const pm = new RegExp(`^(${ID})\\s*=\\s*(${ID})$`).exec(part);
					if (!pm) err(no, `cannot read path choice "${part}": expected decisionId=targetId`);
					else choices.push({ decision: pm[1], target: pm[2] });
				}
				out.paths.push({ line: no, name: m[1], choices });
			} else if ((m = ARROW_RE.exec(line))) {
				const label = m[4] !== undefined ? unquote(m[4]) : '';
				out.arrows.push({ line: no, from: m[1], to: m[3], dashed: m[2] === '..>', ...(label ? { label } : {}) });
			} else if ((m = STEP_RE.exec(line))) {
				const kind = m[1] as StepKind;
				if (!KINDS.includes(kind)) return err(no, `unknown kind "${m[1]}" (known: ${KINDS.join(', ')})`);
				step = { line: no, id: m[2], kind, label: m[3], lane: m[4], phase, extra: {} };
				out.steps.push(step);
			} else if ((m = KEY_RE.exec(line)) && (HEADER_KEYS as readonly string[]).includes(m[1])) {
				const key = m[1] as (typeof HEADER_KEYS)[number];
				const value = unquote(m[2]);
				if (key === 'status') {
					if (!STATUSES.includes(value as ProcessStatus)) err(no, `unknown status "${value}" (known: ${STATUSES.join(', ')})`);
					else out.meta.status = value as ProcessStatus;
				} else if (key === 'id') out.meta.id = value;
				else out.meta[key] = value;
			} else {
				err(no, `cannot read "${line}"`);
			}
		});

	// Ids: unique across lanes, phases and steps
	const seen = new Map<string, number>();
	for (const x of [...out.lanes, ...out.phases, ...out.steps]) {
		const first = seen.get(x.id);
		if (first !== undefined) err(x.line, `duplicate id "${x.id}" (first used on line ${first})`);
		else seen.set(x.id, x.line);
	}
	const laneIds = new Set(out.lanes.map((l) => l.id));
	for (const s of out.steps) {
		if (s.lane && !laneIds.has(s.lane)) err(s.line, `unknown lane "${s.lane}" for step "${s.id}"`);
		else if (!s.lane && out.lanes.length) err(s.line, `step "${s.id}" has no lane: add @laneId`);
	}
	const stepIds = new Set(out.steps.map((s) => s.id));
	for (const a of out.arrows) {
		for (const end of [a.from, a.to]) if (!stepIds.has(end)) err(a.line, `arrow ${a.from} -> ${a.to}: no step "${end}"`);
	}
	if (errors.length) throw new SpecError(errors.sort((a, b) => a.line - b.line));
	return out;
}

/** Compiles a spec. `date` (YYYY-MM-DD) is the map's created and updated date, so the output is repeatable. */
export function compileSpec(text: string, opts: { date?: string } = {}): CompileResult {
	const spec = parseSpec(text);
	const date = opts.date ?? '2026-01-01';
	if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(Date.parse(date))) throw new Error(`--date "${date}" is not a date like 2026-01-01`);
	const stamp = new Date(`${date}T00:00:00.000Z`).toISOString();

	// Lanes top to bottom, tinted as the editor tints new lanes
	const tints: number[] = [];
	const lanes = spec.lanes.map((l, i) => {
		const t = nextTint(tints);
		tints.push(t);
		return laneNode(l.id, l.label, t, i * LANE_H);
	});
	const lanesHeight = lanes.length * LANE_H;
	const laneY = new Map(lanes.map((l) => [l.id, l.position.y]));

	// Rough placement, so each step sits inside its lane and phase; Tidy then sets the real positions.
	// Steps before the first phase line sit to the left of all phases.
	const inPhase = (p: string | undefined) => spec.steps.filter((s) => s.phase === p);
	const pre = inPhase(undefined);
	const phases: Node[] = [];
	let x = GRID_X0 + pre.length * COL_W;
	for (const p of spec.phases) {
		const width = Math.max(MIN_PHASE_W, inPhase(p.id).length * COL_W);
		phases.push(phaseNode(p.id, p.label, x, width, lanesHeight));
		x += width;
	}
	const phaseLeft = new Map(phases.map((p) => [p.id, p.position.x]));
	const steps = spec.steps.map((s) => {
		const group = inPhase(s.phase);
		const left = s.phase ? phaseLeft.get(s.phase)! : GRID_X0;
		const size = INFO_SIZE[s.kind];
		const cx = left + (group.indexOf(s) + 0.5) * COL_W;
		const cy = (s.lane ? laneY.get(s.lane)! : 0) + LANE_H / 2;
		const extra: Partial<StepData> = {};
		for (const k of STEP_KEYS) if (s.extra[k] !== undefined && s.extra[k] !== '') extra[k] = s.extra[k];
		const n = stepNode(s.id, s.kind, s.label, Math.round(cx - size.w / 2), Math.round(cy - size.h / 2), extra);
		// The size the app draws a new shape at (the editor's newSize), only for the layout: a saved map has no sizes
		return { ...n, measured: { width: size.w, height: size.h } };
	});

	// Arrows: e1, e2 ... in spec order. No sides (handles): the compiler does not choose them, and
	// Waypoint treats an arrow without them as it always has (router.ts linksOf), so the app decides.
	const edges: Edge[] = spec.arrows.map((a, i) => {
		const { sourceHandle: _s, targetHandle: _t, ...e } = makeEdge(`e${i + 1}`, a.from, '', a.to, '', { label: a.label, dashed: a.dashed });
		return e as Edge;
	});

	let nodes: Node[] = tidyLayout([...lanes, ...phases, ...steps], edges);
	nodes = syncFrame(nodes).map((n) => {
		if (n.type !== 'step') return n;
		const { measured: _m, ...rest } = n;
		return rest as Node;
	});

	// Saved paths: each choice resolved to the arrow from the decision to that target
	const issues: CompileIssue[] = [];
	const paths: SavedPath[] = [];
	spec.paths.forEach((p, i) => {
		const choices: Record<string, string> = {};
		for (const c of p.choices) {
			const e = edges.find((e) => e.source === c.decision && e.target === c.target);
			if (e) choices[c.decision] = e.id;
			else
				issues.push({
					kind: 'unknown-id',
					message: `Path "${p.name}" (line ${p.line}): no arrow from "${c.decision}" to "${c.target}", so that choice is left out.`
				});
		}
		paths.push({ id: `path-${i + 1}`, name: p.name, choices });
	});

	const map: ProcessMap = {
		schema: 1,
		id: spec.meta.id || `map-${slugOf(spec.meta.title)}`,
		title: spec.meta.title,
		description: spec.meta.description,
		owner: spec.meta.owner,
		status: spec.meta.status,
		version: 1,
		createdAt: stamp,
		updatedAt: stamp,
		paths: paths.length ? paths : undefined,
		nodes,
		edges
	};

	for (const i of checkMap(map)) issues.push({ kind: i.kind, message: i.message, stepId: i.stepId });
	const failed = issues.some((i) => (FAILING_ISSUES as readonly string[]).includes(i.kind));
	return { map, json: toProcessJson(map) + '\n', issues, failed };
}

/** As the editor's syncFrame does on open: phases span all lanes, lanes reach past the last phase */
function syncFrame(list: Node[]): Node[] {
	const lanes = list.filter((n) => n.type === 'lane');
	const phases = list.filter((n) => n.type === 'phase');
	if (!phases.length || !lanes.length) return list;
	const top = Math.min(...lanes.map((l) => l.position.y));
	const bottom = Math.max(...lanes.map((l) => l.position.y + (l.height ?? LANE_H)));
	const right = Math.max(...phases.map((p) => p.position.x + (p.width ?? 0)));
	return list.map((n) => {
		if (n.type === 'phase') return { ...n, position: { x: n.position.x, y: top - PHASE_HEAD }, height: bottom - top + PHASE_HEAD };
		if (n.type === 'lane') return { ...n, width: Math.max(n.width ?? LANE_W, right) };
		return n;
	});
}

const slugOf = (s: string) =>
	(s || 'process').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'process';

const USAGE = 'Usage: compile <spec.wpt> [out.waypoint.json] [--date YYYY-MM-DD]';

/** Command line. Exit code 2: the spec has mistakes, nothing written. 1: map check found a failing issue, file written. */
export async function main(args: string[]) {
	const pos: string[] = [];
	let date: string | undefined;
	for (let i = 0; i < args.length; i++) {
		const a = args[i];
		if (a === '--date') date = args[++i];
		else if (a.startsWith('--date=')) date = a.slice(7);
		else if (a === '-h' || a === '--help') return void console.log(USAGE);
		else pos.push(a);
	}
	const [input, output] = pos;
	if (!input || pos.length > 2) {
		console.error(USAGE);
		process.exitCode = 2;
		return;
	}
	const outFile = output ?? input.replace(/\.wpt$/i, '') + '.waypoint.json';
	let result: CompileResult;
	try {
		result = compileSpec(readFileSync(input, 'utf8'), { date });
	} catch (e) {
		if (e instanceof SpecError) for (const x of e.errors) console.error(`${input}:${x.line}: ${x.message}`);
		else console.error(e instanceof Error ? e.message : String(e));
		process.exitCode = 2;
		return;
	}
	writeFileSync(outFile, result.json);
	const steps = result.map.nodes.filter((n) => n.type === 'step').length;
	console.log(`Wrote ${outFile}: ${steps} steps, ${result.map.edges.length} arrows, ${Buffer.byteLength(result.json)} bytes.`);
	for (const i of result.issues) console.log(`${(FAILING_ISSUES as readonly string[]).includes(i.kind) ? 'ERROR' : 'note '} ${i.kind}: ${i.message}`);
	if (result.failed) process.exitCode = 1;
}
