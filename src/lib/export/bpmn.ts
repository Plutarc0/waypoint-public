/**
 * BPMN 2.0 XML export with diagram layout (BPMNDI), so the file opens with
 * shapes in place in Camunda Modeler, bpmn.io, Signavio and similar tools.
 *
 * Mapping:
 *   lanes        -> participant + laneSet
 *   start / end  -> startEvent / endEvent
 *   step         -> task
 *   decision     -> exclusiveGateway, or parallelGateway / inclusiveGateway as set on it (R14); its default answer
 *                   named as the gateway's default (R6), except on a parallel one
 *   sub-process  -> collapsed subProcess
 *   document     -> dataObjectReference, linked by data associations
 *   phases       -> group per phase, named "A: Submission" through one shared category;
 *                   in the collaboration when there are lanes, otherwise in the process
 *   joins        -> a gateway in front of every shape with two or more incoming sequence flows (R8), unlabelled:
 *                   parallel when the paths come from a step with several arrows out (they run at the same time),
 *                   otherwise exclusive (a decision's answers, a loop-back); the exclusive ones can be switched off
 *                   (R13, Export menu: "Join gateways in BPMN")
 *   splits       -> a parallel gateway after every step with two or more outgoing sequence flows (R8), as BPMN
 *                   reads them; a decision's answers leave its own exclusive gateway
 *   loop-back    -> with Jump on, a pair of link events (R7): a throw event after the step it leaves and a catch
 *                   event before the step it returns to, instead of a long line across the map
 *
 * Every flow and every name drawn under a shape carries its label position (BPMNLabel bounds, R2), so other
 * tools show the labels where Waypoint placed them instead of their own default.
 */
import type { Edge, Node } from '@xyflow/svelte';
import type { LaneData, PhaseData, ProcessMeta, StepData, StepKind } from '$lib/types';
import { LANE_H, laneAt, lanesOf, phaseLetter, phasesOf, sizeOf } from '$lib/util';
import { anchor, asSide, boxAt, type Box, type Form, type Point, type Side } from '$lib/geometry';
import { bordersOf, drawnPoints, routeAll, type Link, type Route } from '$lib/router';
import { JUMP_STUB, jumpText, outward, type LoopBacks } from '$lib/loopbacks';
import { backEdges } from '$lib/graph';
import { NAME_ASIDE, formOf } from '$lib/infographic';
import { descriptionText } from '$lib/description';
import { placeLabels, type LabelAsk } from '$lib/labels';
import { labelSize, textWidth, wrap } from '$lib/export/arrows';
import { GATEWAYS, gatewayOf, takesDefault } from '$lib/gateways';

const TAG: Record<StepKind, string> = {
	start: 'startEvent',
	end: 'endEvent',
	task: 'task',
	subprocess: 'subProcess',
	decision: 'exclusiveGateway',
	document: 'dataObjectReference'
};

/** Standard BPMN shape sizes */
const SIZE: Record<StepKind, [number, number]> = {
	start: [36, 36],
	end: [36, 36],
	task: [100, 80],
	subprocess: [100, 80],
	decision: [50, 50],
	document: [36, 50]
};

/** Names drawn under events, gateways and data objects, as bpmn-js draws them: up to 90 px wide, 11 px text */
const NAME_W = 90;
const NAME_SIZE = 11;
const NAME_LH = 14;

const esc = (s: string) =>
	s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const xid = (prefix: string, id: string) => `${prefix}_${id.replace(/[^A-Za-z0-9_.-]/g, '_')}`;
const rnd = (v: number) => Math.round(v);

/** A shape in the exported process: a step, or one the export adds */
interface FlowNode {
	/** Key used for routing: the step id, or a made-up key for an added shape */
	key: string;
	/** XML id */
	id: string;
	tag: string;
	name: string;
	box: Box;
	form: Form;
	/** The lane it belongs to, if any */
	lane?: string;
	/** True when BPMN tools draw its name under it (events, gateways, data objects) */
	nameBelow: boolean;
	/** Lines inside the element before its incoming and outgoing refs (documentation) */
	head: string[];
	/** Lines inside the element after them (data associations, event definitions) */
	tail: string[];
	/** Extra attributes on the element */
	attrs: string;
}

/** A sequence flow or data association between two shapes */
interface Flow {
	/** Key used for routing */
	key: string;
	/** XML id of the flow element (sequenceFlow, dataInputAssociation or dataOutputAssociation) */
	id: string;
	source: string;
	target: string;
	name: string;
	/** Data association, not a sequence flow */
	data: boolean;
	ss: Link['ss'];
	ts: Link['ts'];
	back: boolean;
}

/** Size of an event shape */
const EVENT = 36;

const opposite = (sd: Side): Side => (sd === 'l' ? 'r' : sd === 'r' ? 'l' : sd === 't' ? 'b' : 't');
const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export function exportBpmn(meta: ProcessMeta, nodes: Node[], edges: Edge[], opts: { loopBacks?: LoopBacks; joins?: boolean } = {}): string {
	const lanes = lanesOf(nodes);
	const phases = phasesOf(nodes);
	const steps = nodes.filter((n) => n.type === 'step');
	const byId = new Map(steps.map((s) => [s.id, s]));
	const kindOf = (n: Node) => (n.data as StepData).kind;
	const isData = (n: Node | undefined) => !!n && kindOf(n) === 'document';
	const isActivity = (n: Node | undefined) => !!n && (kindOf(n) === 'task' || kindOf(n) === 'subprocess');

	const valid = edges.filter((e) => byId.has(e.source) && byId.has(e.target));
	const seq = valid.filter((e) => !isData(byId.get(e.source)) && !isData(byId.get(e.target)));
	// Data associations: only between an activity and a document (BPMN rule)
	const dataLinks = valid.filter((e) => {
		const s = byId.get(e.source);
		const t = byId.get(e.target);
		return (isData(s) && isActivity(t)) || (isActivity(s) && isData(t));
	});
	const back = backEdges(nodes, edges);

	// The shapes, in BPMN sizes, centred where each step sits on the canvas
	const flowNodes = new Map<string, FlowNode>();
	for (const s of steps) {
		const d = s.data as StepData;
		const { w: cw, h: ch } = sizeOf(s);
		const [w, h] = SIZE[d.kind] ?? SIZE.task;
		const box = boxAt(rnd(s.position.x + cw / 2), rnd(s.position.y + ch / 2), w, h);
		// Plain text: the description's line breaks and "- " bullets are kept as they are
		const notes = [descriptionText(d.description), d.owner && `Owner: ${d.owner}`, d.system && `System: ${d.system}`, d.duration && `Duration: ${d.duration}`, d.link && `Reference: ${d.link}`]
			.filter(Boolean)
			.join('\n');
		flowNodes.set(s.id, {
			key: s.id,
			id: xid('Node', s.id),
			// R14: a decision is the gateway type it was given (exclusive unless set)
			tag: d.kind === 'decision' ? GATEWAYS[gatewayOf(d)].tag : (TAG[d.kind] ?? 'task'),
			name: d.label ?? '',
			box,
			form: formOf(d.kind, 'bpmn'),
			lane: d.kind === 'document' ? undefined : laneAt(lanes, s)?.id,
			nameBelow: d.kind === 'start' || d.kind === 'end' || d.kind === 'decision' || d.kind === 'document',
			head: notes && d.kind !== 'document' ? [`      <bpmn:documentation>${esc(notes)}</bpmn:documentation>`] : [],
			tail: [],
			attrs: ''
		});
	}

	// R6: a decision's default answer is named on its gateway (the slash marker in BPMN tools); one per decision
	for (const s of steps) {
		// R14: a parallel gateway takes every path, so it has no default
		if (kindOf(s) !== 'decision' || !takesDefault(gatewayOf(s.data as StepData))) continue;
		const e = seq.find((e) => e.source === s.id && (e.data as { default?: boolean } | undefined)?.default);
		if (e) flowNodes.get(s.id)!.attrs = ` default="${xid('Flow', e.id)}"`;
	}

	const flows: Flow[] = [];
	for (const e of seq) {
		flows.push({ key: e.id, id: xid('Flow', e.id), source: e.source, target: e.target, name: e.label ? String(e.label) : '', data: false, ss: asSide(e.sourceHandle, 'r'), ts: asSide(e.targetHandle, 'l'), back: back.has(e.id) });
	}
	for (const e of dataLinks) {
		const input = isData(byId.get(e.source));
		const id = input ? xid('DataIn', e.id) : xid('DataOut', e.id);
		flows.push({ key: e.id, id, source: e.source, target: e.target, name: '', data: true, ss: asSide(e.sourceHandle, 'r'), ts: asSide(e.targetHandle, 'l'), back: back.has(e.id) });
		const owner = flowNodes.get(input ? e.target : e.source)!;
		owner.tail.push(
			input ? `      <bpmn:dataInputAssociation id="${id}">` : `      <bpmn:dataOutputAssociation id="${id}">`,
			input ? `        <bpmn:sourceRef>${xid('Node', e.source)}</bpmn:sourceRef>` : `        <bpmn:targetRef>${xid('Node', e.target)}</bpmn:targetRef>`,
			input ? '      </bpmn:dataInputAssociation>' : '      </bpmn:dataOutputAssociation>'
		);
	}

	if (opts.loopBacks === 'jump') linkEvents(flowNodes, flows, lanes, (id) => (byId.get(id)?.data as StepData | undefined)?.label ?? '', bordersOf([...lanes, ...phases]));

	gateways(flowNodes, flows, lanes, opts.joins !== false);

	return write(meta, lanes, phases, [...flowNodes.values()], flows);
}

/** Size of a gateway, and the room kept between an added gateway and the shape it serves */
const GATEWAY = 50;
const GATEWAY_GAP = 30;

/**
 * R8: explicit splits and joins, as Camunda advises (every join with its own gateway) and Silver's rules (joins are not
 * labelled). A shape with two or more incoming sequence flows gets a merge gateway in front of it; a step that is not a
 * gateway and has two or more outgoing ones gets a parallel gateway after it. The merge matches the split its paths
 * share: Camunda warns that parallel paths joined by an exclusive merge make the next step run twice, so paths from a
 * parallel split join at a parallel gateway; paths from a decision, and any loop-back, join at an exclusive one.
 * R13: with "Join gateways" off (`allJoins` false) the exclusive joins are left out: the specification needs no gateway
 * where every incoming path is an alternative. Parallel and inclusive joins stay, as without one the next step would run
 * once per path. R14: a decision set to parallel or inclusive is closed by a join of the same type.
 */
function gateways(flowNodes: Map<string, FlowNode>, flows: Flow[], lanes: Node[], allJoins = true) {
	const seq = flows.filter((f) => !f.data);
	const outs = (k: string) => seq.filter((f) => f.source === k);
	const ins = (k: string) => seq.filter((f) => f.target === k);
	const isGateway = (n: FlowNode) => /Gateway$/.test(n.tag);
	// Forward flows (loop-backs left out): what each shape is reached from, and a rank in flow order
	const forward = seq.filter((f) => !f.back);
	const prev = new Map<string, string[]>();
	for (const f of forward) prev.set(f.target, [...(prev.get(f.target) ?? []), f.source]);
	const rank = new Map<string, number>();
	const rankOf = (k: string, seen = new Set<string>()): number => {
		if (rank.has(k)) return rank.get(k)!;
		if (seen.has(k)) return 0;
		seen.add(k);
		const r = Math.max(-1, ...(prev.get(k) ?? []).map((p) => rankOf(p, seen))) + 1;
		rank.set(k, r);
		return r;
	};
	const ancestors = (k: string) => {
		const out = new Set<string>([k]);
		const todo = [k];
		while (todo.length) for (const p of prev.get(todo.pop()!) ?? []) if (!out.has(p)) out.add(p), todo.push(p);
		return out;
	};
	const forks = (k: string) => forward.filter((f) => f.source === k).length > 1;
	/** The join's type: from the nearest shape all its paths come from that splits the flow */
	const joinType = (into: Flow[]): string => {
		if (into.some((f) => f.back)) return 'exclusiveGateway';
		const sets = into.map((f) => ancestors(f.source));
		const common = [...sets[0]].filter((k) => sets.every((st) => st.has(k)) && forks(k));
		if (!common.length) return 'exclusiveGateway';
		const split = common.sort((a, b) => rankOf(b) - rankOf(a))[0];
		// R14: a join closes its split with the same type: a decision's own type, a plain step's implicit parallel split
		const tag = flowNodes.get(split)!.tag;
		return isGateway(flowNodes.get(split)!) ? tag : 'parallelGateway';
	};
	const add = (key: string, id: string, tag: string, cx: number, cy: number) => {
		const box = boxAt(Math.round(cx), Math.round(cy), GATEWAY, GATEWAY);
		flowNodes.set(key, { key, id, tag, name: '', box, form: 'diamond', lane: laneAtY(lanes, cy)?.id, nameBelow: false, head: [], tail: [], attrs: '' });
	};
	// Work out every join's type on the map as drawn, before any gateway is added
	const joins = [...flowNodes.values()]
		.filter((n) => n.tag !== 'dataObjectReference' && ins(n.key).length > 1)
		.map((n) => ({ n, tag: joinType(ins(n.key)) }))
		.filter((j) => allJoins || j.tag !== 'exclusiveGateway');
	const splits = [...flowNodes.values()].filter((n) => !isGateway(n) && outs(n.key).length > 1);
	for (const n of splits) {
		const key = `${n.key} split`;
		add(key, xid('Split', n.key), 'parallelGateway', n.box.x + n.box.w + GATEWAY_GAP + GATEWAY / 2, n.box.cy);
		for (const f of outs(n.key)) f.source = key;
		flows.push({ key: `${n.key} to split`, id: xid('Flow', `${n.key}_split`), source: n.key, target: key, name: '', data: false, ss: 'r', ts: 'l', back: false });
	}
	for (const { n, tag } of joins) {
		const key = `${n.key} merge`;
		add(key, xid('Merge', n.key), tag, n.box.x - GATEWAY_GAP - GATEWAY / 2, n.box.cy);
		for (const f of flows) if (!f.data && f.target === n.key) f.target = key;
		flows.push({ key: `merge to ${n.key}`, id: xid('Flow', `${n.key}_merge`), source: key, target: n.key, name: '', data: false, ss: 'r', ts: 'l', back: false });
	}
}

/** The lane whose band holds the point, if any */
const laneAtY = (lanes: Node[], y: number) => lanes.find((l) => y >= l.position.y && y < l.position.y + (l.height ?? LANE_H));

/**
 * R7: each loop-back becomes a pair of link events, as Jump draws it: the line out of its step ends in a throw event, and
 * a catch event with the same link name leads into the step it returns to. Each event sits where Jump draws the stub, on
 * the side the router gives the loop-back, a stub's length out. A throw link has no outgoing flow and a catch link no
 * incoming one, so the long line across the map is gone.
 */
function linkEvents(flowNodes: Map<string, FlowNode>, flows: Flow[], lanes: Node[], nameOf: (id: string) => string, borders: ReturnType<typeof bordersOf>) {
	const loops = flows.filter((f) => f.back && !f.data);
	if (!loops.length) return;
	// The sides the router gives each loop-back (a shared side moves to a free one), as the Jump stubs use them
	const boxes = new Map([...flowNodes].map(([k, n]) => [k, n.box]));
	const links: Link[] = flows.map((f) => ({ id: f.key, source: f.source, target: f.target, ss: f.ss, ts: f.ts, back: f.back, jump: f.back && !f.data }));
	const sides = routeAll(links, boxes, [...boxes.values()], borders, (k) => flowNodes.get(k)?.form);
	const eventAt = (n: FlowNode, sd: Side) => {
		const p = anchor(n.box, sd);
		const d = outward(sd);
		const k = JUMP_STUB + EVENT / 2;
		return boxAt(Math.round(p.x + d.x * k), Math.round(p.y + d.y * k), EVENT, EVENT);
	};
	for (const f of loops) {
		const r = sides.get(f.key);
		const src = flowNodes.get(f.source)!;
		const tgt = flowNodes.get(f.target)!;
		const ss = r?.ss ?? f.ss;
		const ts = r?.ts ?? f.ts;
		const link = capital(jumpText('to', undefined, nameOf(f.target)));
		const def = (suffix: string) => `      <bpmn:linkEventDefinition id="${xid('LinkDef', f.key)}_${suffix}" name="${esc(link)}" />`;
		const throwKey = `${f.key} link out`;
		const catchKey = `${f.key} link in`;
		const tb = eventAt(src, ss);
		const cb = eventAt(tgt, ts);
		flowNodes.set(throwKey, { key: throwKey, id: xid('LinkThrow', f.key), tag: 'intermediateThrowEvent', name: link, box: tb, form: 'circle', lane: laneAtY(lanes, tb.cy)?.id, nameBelow: true, head: [], tail: [def('out')], attrs: '' });
		flowNodes.set(catchKey, { key: catchKey, id: xid('LinkCatch', f.key), tag: 'intermediateCatchEvent', name: capital(jumpText('from', undefined, nameOf(f.source))), box: cb, form: 'circle', lane: laneAtY(lanes, cb.cy)?.id, nameBelow: true, head: [], tail: [def('in')], attrs: '' });
		// The step's line now ends at the throw event (keeping its id and label); a new line runs from the catch event
		f.target = throwKey;
		f.ss = ss;
		f.ts = opposite(ss);
		f.back = false;
		flows.push({ key: `${f.key} in`, id: `${f.id}_in`, source: catchKey, target: tgt.key, name: '', data: false, ss: opposite(ts), ts, back: false });
	}
}

/** Where each shape's name goes and where each flow's label goes (R2), with the routes */
function layout(list: FlowNode[], flows: Flow[], borders: ReturnType<typeof bordersOf>) {
	const byKey = new Map(list.map((n) => [n.key, n]));
	const boxes = new Map(list.map((n) => [n.key, n.box]));
	// The same router as the pictures (B11, B11b), with the BPMN shapes as obstacles; all arrows together
	const links: Link[] = flows.map((f) => ({ id: f.key, source: f.source, target: f.target, ss: f.ss, ts: f.ts, back: f.back }));
	const routed = routeAll(links, boxes, [...boxes.values()], borders, (k) => byKey.get(k)?.form);
	const pts = new Map<string, Point[]>();
	for (const f of flows) {
		const r: Route | undefined = routed.get(f.key);
		if (!r) continue;
		const a = byKey.get(f.source)!;
		const b = byKey.get(f.target)!;
		pts.set(f.key, drawnPoints(r, a.box, a.form, b.box, b.form).map((p) => ({ x: rnd(p.x), y: rnd(p.y) })));
	}
	// A name under a shape moves beside it when a flow uses the shape's bottom (B11b, as the pictures)
	const bottom = new Set<string>();
	for (const f of flows) {
		const r = routed.get(f.key);
		if (r?.ss === 'b') bottom.add(f.source);
		if (r?.ts === 'b') bottom.add(f.target);
	}
	const names = new Map<string, Box>();
	for (const n of list) {
		if (!n.nameBelow || !n.name.trim()) continue;
		const lines = wrap(n.name, NAME_W, NAME_SIZE, false, 3);
		const w = Math.min(NAME_W, Math.max(...lines.map((l) => textWidth(l, NAME_SIZE))) + 4);
		const h = lines.length * NAME_LH;
		const x = bottom.has(n.key) ? n.box.cx + NAME_ASIDE : n.box.cx - w / 2;
		const y = n.box.y + n.box.h + 5;
		names.set(n.key, { x: rnd(x), y: rnd(y), w: rnd(w), h, cx: x + w / 2, cy: y + h / 2 });
	}
	// Flow labels placed together, clear of the shapes, their names and each other (B11c)
	const asks: LabelAsk[] = [];
	const sizes = new Map<string, { w: number; h: number }>();
	for (const f of flows) {
		const p = pts.get(f.key);
		if (!f.name || !p) continue;
		const { w, h } = labelSize(f.name, 'bpmn');
		sizes.set(f.key, { w, h });
		// Beside the line, as bpmn-js puts flow labels (R10)
		asks.push({ id: f.key, pts: p, w, h, early: /^(exclusive|inclusive)Gateway$/.test(byKey.get(f.source)?.tag ?? '') && !f.back, beside: true });
	}
	const labels = new Map<string, Box>();
	if (asks.length) {
		const lines = [...pts].map(([id, p]) => ({ id, pts: p }));
		for (const [id, c] of placeLabels(asks, [...boxes.values(), ...names.values()], lines)) {
			const { w, h } = sizes.get(id)!;
			labels.set(id, { x: rnd(c.x - w / 2), y: rnd(c.y - h / 2), w: rnd(w), h: rnd(h), cx: c.x, cy: c.y });
		}
	}
	return { pts, names, labels };
}

const bounds = (b: Box) => `<dc:Bounds x="${rnd(b.x)}" y="${rnd(b.y)}" width="${rnd(b.w)}" height="${rnd(b.h)}" />`;

function write(meta: ProcessMeta, lanes: Node[], phases: Node[], list: FlowNode[], flows: Flow[]): string {
	const pid = 'Process_1';
	const hasLanes = lanes.length > 0;
	const byKey = new Map(list.map((n) => [n.key, n]));
	const seq = flows.filter((f) => !f.data);
	const x: string[] = [];

	x.push('<?xml version="1.0" encoding="UTF-8"?>');
	x.push(
		'<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" ' +
			'xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" ' +
			'xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" ' +
			'xmlns:di="http://www.omg.org/spec/DD/20100524/DI" ' +
			'id="Definitions_1" targetNamespace="https://waypoint.local/bpmn" ' +
			'exporter="Waypoint" exporterVersion="0.1.0">'
	);

	// Phases: one group each, named through a category value ("A: Submission")
	const phaseName = (p: Node, i: number) => {
		const label = ((p.data as PhaseData).label ?? '').trim();
		return label ? `${phaseLetter(i)}: ${label}` : phaseLetter(i);
	};
	const groups = () => phases.map((p) => `    <bpmn:group id="${xid('Group', p.id)}" categoryValueRef="${xid('Phase', p.id)}" />`);
	if (phases.length) {
		x.push('  <bpmn:category id="Category_Phases" name="Phases">');
		phases.forEach((p, i) => x.push(`    <bpmn:categoryValue id="${xid('Phase', p.id)}" value="${esc(phaseName(p, i))}" />`));
		x.push('  </bpmn:category>');
	}

	if (hasLanes) {
		x.push('  <bpmn:collaboration id="Collaboration_1">');
		x.push(`    <bpmn:participant id="Participant_1" name="${esc(meta.title)}" processRef="${pid}" />`);
		x.push(...groups());
		x.push('  </bpmn:collaboration>');
	}

	x.push(`  <bpmn:process id="${pid}" name="${esc(meta.title)}" isExecutable="false">`);
	if (meta.description) x.push(`    <bpmn:documentation>${esc(meta.description)}</bpmn:documentation>`);

	if (hasLanes) {
		x.push('    <bpmn:laneSet id="LaneSet_1">');
		for (const l of lanes) {
			x.push(`      <bpmn:lane id="${xid('Lane', l.id)}" name="${esc((l.data as LaneData).label ?? '')}">`);
			for (const n of list) if (n.lane === l.id) x.push(`        <bpmn:flowNodeRef>${n.id}</bpmn:flowNodeRef>`);
			x.push('      </bpmn:lane>');
		}
		x.push('    </bpmn:laneSet>');
	}

	for (const n of list) {
		const name = esc(n.name);
		if (n.tag === 'dataObjectReference') {
			const obj = n.id.replace(/^Node_/, 'DataObject_');
			x.push(`    <bpmn:dataObject id="${obj}" />`);
			x.push(`    <bpmn:dataObjectReference id="${n.id}" name="${name}" dataObjectRef="${obj}" />`);
			continue;
		}
		const inner = [
			...n.head,
			...seq.filter((f) => f.target === n.key).map((f) => `      <bpmn:incoming>${f.id}</bpmn:incoming>`),
			...seq.filter((f) => f.source === n.key).map((f) => `      <bpmn:outgoing>${f.id}</bpmn:outgoing>`),
			...n.tail
		];
		const open = `    <bpmn:${n.tag} id="${n.id}"${name ? ` name="${name}"` : ''}${n.attrs}`;
		if (inner.length) x.push(`${open}>`, ...inner, `    </bpmn:${n.tag}>`);
		else x.push(`${open} />`);
	}

	for (const f of seq) {
		const name = f.name ? ` name="${esc(f.name)}"` : '';
		x.push(`    <bpmn:sequenceFlow id="${f.id}" sourceRef="${byKey.get(f.source)!.id}" targetRef="${byKey.get(f.target)!.id}"${name} />`);
	}
	// Artifacts come after the flow elements; with lanes the groups sit in the collaboration
	if (!hasLanes) x.push(...groups());
	x.push('  </bpmn:process>');

	// Diagram layout --------------------------------------------------------
	x.push('  <bpmndi:BPMNDiagram id="BPMNDiagram_1">');
	x.push(`    <bpmndi:BPMNPlane id="BPMNPlane_1" bpmnElement="${hasLanes ? 'Collaboration_1' : pid}">`);

	if (hasLanes) {
		const right = Math.max(800, ...list.map((n) => n.box.x + n.box.w + 120));
		const top = lanes[0].position.y;
		const total = lanes.reduce((sum, l) => sum + (l.height ?? LANE_H), 0);
		x.push(`      <bpmndi:BPMNShape id="Participant_1_di" bpmnElement="Participant_1" isHorizontal="true">`);
		x.push(`        <dc:Bounds x="-30" y="${top}" width="${right + 30}" height="${total}" />`);
		x.push('      </bpmndi:BPMNShape>');
		for (const l of lanes) {
			x.push(`      <bpmndi:BPMNShape id="${xid('Lane', l.id)}_di" bpmnElement="${xid('Lane', l.id)}" isHorizontal="true">`);
			x.push(`        <dc:Bounds x="0" y="${l.position.y}" width="${right}" height="${l.height ?? LANE_H}" />`);
			x.push('      </bpmndi:BPMNShape>');
		}
	}

	// Each group covers its phase band, the strip with the phase name included
	for (const p of phases) {
		const id = xid('Group', p.id);
		const [gx, gy, gw, gh] = [p.position.x, p.position.y, p.width ?? 0, p.height ?? 0].map(Math.round);
		x.push(`      <bpmndi:BPMNShape id="${id}_di" bpmnElement="${id}">`);
		x.push(`        <dc:Bounds x="${gx}" y="${gy}" width="${gw}" height="${gh}" />`);
		x.push('      </bpmndi:BPMNShape>');
	}

	const { pts, names, labels } = layout(list, flows, bordersOf([...lanes, ...phases]));

	for (const n of list) {
		const expanded = n.tag === 'subProcess' ? ' isExpanded="false"' : '';
		const marker = n.tag === 'exclusiveGateway' ? ' isMarkerVisible="true"' : '';
		x.push(`      <bpmndi:BPMNShape id="${n.id}_di" bpmnElement="${n.id}"${expanded}${marker}>`);
		x.push(`        ${bounds(n.box)}`);
		const nb = names.get(n.key);
		if (nb) x.push(`        <bpmndi:BPMNLabel>${bounds(nb)}</bpmndi:BPMNLabel>`);
		x.push('      </bpmndi:BPMNShape>');
	}

	for (const f of flows) {
		const p = pts.get(f.key);
		if (!p) continue;
		x.push(`      <bpmndi:BPMNEdge id="${f.id}_di" bpmnElement="${f.id}">`);
		for (const q of p) x.push(`        <di:waypoint x="${q.x}" y="${q.y}" />`);
		const lb = labels.get(f.key);
		if (lb) x.push(`        <bpmndi:BPMNLabel>${bounds(lb)}</bpmndi:BPMNLabel>`);
		x.push('      </bpmndi:BPMNEdge>');
	}

	x.push('    </bpmndi:BPMNPlane>');
	x.push('  </bpmndi:BPMNDiagram>');
	x.push('</bpmn:definitions>');
	return x.join('\n');
}
