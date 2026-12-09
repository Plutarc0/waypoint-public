<script lang="ts">
	/**
	 * The arrow between steps. Registered as the "smoothstep" edge type, so
	 * existing maps use it automatically. Adds in-place label editing and a
	 * quick-label toolbar when selected. Loop-backs (B10) are dotted with a return ring, or with
	 * Jump only a labelled stub at each end; arrows going back run clear of both cards, as in the exports.
	 * In BPMN view every sequence flow is solid and has no ring (R1).
	 */
	import {
		BaseEdge,
		EdgeLabel,
		EdgeToolbar,
		useSvelteFlow,
		type EdgeProps
	} from '@xyflow/svelte';
	import { ui } from '$lib/state.svelte';
	import { DASHED } from '$lib/util';
	import { defaultSlash, midpoint, roundedPath, type Side } from '$lib/geometry';
	import { JUMP_STUB, LOOP_DASH, RING_R, bpmnDotted, jumpText, outward } from '$lib/loopbacks';
	import { formOf } from '$lib/infographic';
	import type { StepData } from '$lib/types';
	import InlineText from '../InlineText.svelte';
	import { gatewayOf, takesDefault } from '$lib/gateways';

	let {
		id,
		source,
		target,
		label,
		data,
		style,
		selected = false,
		markerStart,
		markerEnd,
		sourceX,
		sourceY,
		targetX,
		targetY,
		sourcePosition,
		targetPosition
	}: EdgeProps = $props();

	const { updateEdge, deleteElements, getInternalNode, getEdges } = useSvelteFlow();

	const back = $derived(!!ui.backEdges[id]);
	const jump = $derived(back && ui.loopBacks === 'jump');
	/**
	 * The route the picture in this view draws (B11, B11b): Editor works out every arrow together
	 * (arrowRoutes()), each with its own point on its shapes' sides, round the cards and clear of
	 * the other arrows. Until it has, a straight line from handle to handle.
	 */
	const route = $derived(ui.routes[id]);
	/**
	 * A box-shaped card's side where the canvas really draws it (the middle of its handle on that
	 * side): the picture's Simple sizes follow the text only roughly, so an end moves onto it.
	 * Circles and diamonds have fixed sizes and keep their outline point.
	 */
	const onCard = (p: { x: number; y: number }, node: string, side: Side) => {
		const n = getInternalNode(node);
		const h = n?.internals.handleBounds?.source?.find((x) => x.id === side);
		if (!n || !h) return p;
		const at = n.internals.positionAbsolute;
		if (formOf((n.internals.userNode.data as StepData).kind, ui.notation) !== 'rect') return p;
		return side === 'l' || side === 'r' ? { x: at.x + h.x + h.width / 2, y: p.y } : { x: p.x, y: at.y + h.y + h.height / 2 };
	};
	const ends = $derived.by(() => {
		// The handle points change when a card's shape is measured again: read them so this follows
		void [sourceX, sourceY, targetX, targetY];
		if (!route) return null;
		const s = onCard(route.s, source, route.ss);
		const t = onCard(route.t, target, route.ts);
		// With Jump the route is only the leaving stub, drawn from the two ends below
		const p = route.pts.slice();
		p[0] = s;
		if (!jump) p[p.length - 1] = t;
		return { s, t, pts: p };
	});
	const sp = $derived(ends?.s ?? { x: sourceX, y: sourceY });
	const tp = $derived(ends?.t ?? { x: targetX, y: targetY });
	const pts = $derived(ends?.pts ?? [sp, tp]);
	const linePath = $derived(roundedPath(pts, 6));
	/** Handle positions are 'left', 'top', 'right', 'bottom': the first letter is the side */
	const ds = $derived(outward(route?.ss ?? (sourcePosition[0] as Side)));
	const dt = $derived(outward(route?.ts ?? (targetPosition[0] as Side)));
	// Jump: a stub out of the source and a stub into the target, each labelled
	const se = $derived({ x: sp.x + ds.x * JUMP_STUB, y: sp.y + ds.y * JUMP_STUB });
	const te = $derived({ x: tp.x + dt.x * JUMP_STUB, y: tp.y + dt.y * JUMP_STUB });
	const stubOut = $derived(`M${sp.x} ${sp.y} L${se.x} ${se.y}`);
	const stubIn = $derived(`M${te.x} ${te.y} L${tp.x} ${tp.y}`);
	const path = $derived(jump ? stubOut : linePath);
	/** Step number in the Infographic view (the only one that shows them), else the name */
	const numOf = (n: string) => (ui.notation === 'infographic' ? ui.numberOf[n] : undefined);
	const nameOf = (n: string) => {
		const d = getInternalNode(n)?.internals.userNode.data as StepData | undefined;
		return (d?.shortLabel || d?.label || '').trim();
	};
	const text = $derived(label ? String(label) : '');
	const toText = $derived(jump ? jumpText('to', numOf(target), nameOf(target)) : '');
	const fromText = $derived(jump ? jumpText('from', numOf(source), nameOf(source)) : '');
	/** Centre of a label just beyond a stub's end, about its width out */
	const beyond = (s: string, e: { x: number; y: number }, d: { x: number; y: number }) => ({ x: e.x + d.x * (s.length * 3.3 + 14), y: e.y + d.y * 14 });
	const outText = $derived(jump ? (text ? `${text}: ${toText}` : toText) : text);
	// On the line: where the picture puts it (B11c: placeLabels in arrowRoutes), clear of other labels and names
	const outAt = $derived(jump ? beyond(outText, se, ds) : (route?.label ?? midpoint(pts)));
	const inAt = $derived(beyond(fromText, te, dt));
	const labelX = $derived(outAt.x);
	const labelY = $derived(outAt.y);
	const kindOf = (n: string) => (getInternalNode(n)?.internals.userNode.data as StepData | undefined)?.kind;
	const bpmn = $derived(ui.notation === 'bpmn');
	/** R1: in BPMN a sequence flow is always solid; only a line to or from a document (a data association) is dotted */
	const dots = (s: string | undefined) => `${s ? s.replace(/;?\s*$/, ';') : ''}stroke-dasharray: ${LOOP_DASH}; stroke-linecap: round;`;
	const solid = (s: string | undefined) => s?.replace(/stroke-dasharray:[^;]*;?/g, '').trim() || undefined;
	const edgeStyle = $derived(bpmn ? (bpmnDotted(kindOf(source), kindOf(target)) ? dots(solid(style)) : solid(style)) : back ? dots(style) : style);
	const editing = $derived(ui.editingId === id);
	const dim = $derived(!!ui.highlight && !ui.highlight.edges[id]);
	// B75: an arrow of a hovered or selected card is drawn above that card's pills (app.css: .lift)
	const lift = $derived(!!ui.lifted[source] || !!ui.lifted[target]);
	const dashed = $derived(!!(data as { dashed?: boolean } | undefined)?.dashed);
	/**
	 * R6: the default answer of a decision, taken when no other answer applies. One per decision; BPMN view draws a slash
	 * across the line near its start and the export names it as the gateway's default
	 */
	const isDefault = $derived(!!(data as { default?: boolean } | undefined)?.default);
	// R14: only an exclusive or inclusive decision has a default answer; a parallel one takes every path
	const fromDecision = $derived.by(() => {
		const d = getInternalNode(source)?.internals.userNode.data as StepData | undefined;
		return d?.kind === 'decision' && takesDefault(gatewayOf(d));
	});
	const slash = $derived(bpmn && isDefault && fromDecision && pts.length > 1 ? defaultSlash(pts[0], jump ? se : pts[1]) : '');
	function toggleDefault() {
		const on = !isDefault;
		if (on) for (const e of getEdges()) if (e.id !== id && e.source === source && (e.data as { default?: boolean } | undefined)?.default) updateEdge(e.id, { data: { ...(e.data ?? {}), default: false } });
		updateEdge(id, { data: { ...(data ?? {}), default: on } });
	}
	const QUICK = ['Yes', 'No', 'Approved', 'Rejected'];

	function setLabel(v: string) {
		updateEdge(id, { label: v || undefined });
	}
	function stopEditing() {
		if (ui.editingId === id) ui.editingId = null;
	}
</script>

<BaseEdge {id} {path} {markerStart} markerEnd={jump ? undefined : markerEnd} style={edgeStyle} interactionWidth={0} class={[dim && 'dim', lift && 'lift'].filter(Boolean).join(' ')} />
{#if jump}
	<path d={stubIn} fill="none" class="svelte-flow__edge-path" class:dim style={edgeStyle} marker-end={markerEnd} />
{/if}
{#if slash}
	<path d={slash} fill="none" class="svelte-flow__edge-path default-slash" class:dim style="stroke-dasharray: none;" />
{/if}
{#if back && !bpmn}
	<circle cx={sp.x + ds.x * (RING_R + 1)} cy={sp.y + ds.y * (RING_R + 1)} r={RING_R} class="loop-ring" class:dim />
{/if}
<!-- Wide invisible path: easier to click, and double-click adds a label -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<path
	d={jump ? `${stubOut} ${stubIn}` : path}
	fill="none"
	stroke-opacity="0"
	stroke-width="20"
	class="svelte-flow__edge-interaction"
	ondblclick={(e) => {
		e.stopPropagation();
		ui.editingId = id;
	}}
/>

{#if editing}
	<EdgeLabel x={labelX} y={labelY} transparent class="nodrag nopan edge-edit">
		<InlineText value={text} placeholder="Label" allowEmpty onsave={(v) => { setLabel(v); stopEditing(); }} oncancel={stopEditing} />
	</EdgeLabel>
{:else if outText}
	<EdgeLabel
		x={labelX}
		y={labelY}
		class={dim ? 'dim' : undefined}
		selectEdgeOnClick
		ondblclick={(e: MouseEvent) => {
			e.stopPropagation();
			ui.editingId = id;
		}}
	>
		{outText}
	</EdgeLabel>
{/if}
{#if jump}
	<EdgeLabel x={inAt.x} y={inAt.y} class={[dim && 'dim', 'jump-from'].filter(Boolean).join(' ')} selectEdgeOnClick>{fromText}</EdgeLabel>
{/if}

<!-- Mounted only while selected: a hidden toolbar draws nothing, so no line carries one -->
{#if selected && !editing && ui.selectedCount === 1}
<EdgeToolbar x={labelX} y={labelY - (text ? 18 : 8)} alignY="bottom" isVisible>
	<div class="etb nodrag nopan" role="toolbar" aria-label="Arrow tools">
		{#each QUICK as q (q)}
			<button type="button" class="chip" class:on={text === q} onclick={() => setLabel(text === q ? '' : q)}>{q}</button>
		{/each}
		<button type="button" class="chip" onclick={() => (ui.editingId = id)}>{text ? 'Edit label' : 'Label…'}</button>
		{#if fromDecision}
			<button type="button" class="chip" class:on={isDefault} aria-pressed={isDefault} title={isDefault ? 'No longer the default answer' : 'Default answer: taken when no other answer applies (a slash in BPMN)'} onclick={toggleDefault}>Default</button>
		{/if}
		<span class="sep" aria-hidden="true"></span>
		<!-- R1: BPMN allows no dashed sequence flow, so the dashed choice is only offered in Simple and Infographic -->
		{#if !bpmn}
		<button
			type="button"
			class="icon"
			class:on={dashed}
			title={dashed ? 'Solid line' : 'Dashed line (information or documents)'}
			aria-label="Dashed line"
			aria-pressed={dashed}
			onclick={() => updateEdge(id, { data: { ...(data ?? {}), dashed: !dashed }, style: dashed ? undefined : DASHED })}
		>
			<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h3M10.5 12h3M18 12h3" /></svg>
		</button>
		{/if}
		<button type="button" class="icon danger" title="Delete arrow" aria-label="Delete arrow" onclick={() => deleteElements({ edges: [{ id }] })}>
			<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16" /><path d="M9 7V4h6v3" /><path d="M6 7l1 13h10l1-13" /></svg>
		</button>
	</div>
</EdgeToolbar>
{/if}

<style>
	.loop-ring {
		fill: var(--paper);
		stroke: var(--route);
		stroke-width: 2;
	}
	:global(.canvas.ig) .loop-ring {
		fill: var(--ig-bg);
		stroke: var(--ig-edge);
	}
	.loop-ring.dim {
		opacity: 0.12;
	}
	:global(.edge-edit) {
		width: 160px;
	}
	.etb {
		display: flex;
		align-items: center;
		gap: 4px;
		padding: 4px;
		background: var(--surface);
		color: var(--ink);
		border: 1px solid var(--rule-strong);
		border-radius: 10px;
		box-shadow: 0 8px 24px rgb(var(--shadow-rgb) / 0.16);
		font-family: var(--font-ui);
		font-size: 12.5px;
		white-space: nowrap;
	}
	.chip {
		height: 28px;
		padding: 0 10px;
		border: 1px solid var(--rule);
		border-radius: 999px;
		background: var(--surface);
		color: inherit;
		font: inherit;
		font-weight: 600;
		cursor: pointer;
	}
	.chip:hover {
		border-color: var(--route);
	}
	.chip.on {
		border-color: var(--route);
		background: var(--route-soft);
		color: var(--route);
	}
	.icon {
		display: grid;
		place-items: center;
		width: 30px;
		height: 28px;
		border: 0;
		border-radius: 6px;
		background: transparent;
		color: inherit;
		cursor: pointer;
	}
	.icon:hover,
	.icon.on {
		background: var(--route-soft);
	}
	.icon.danger:hover {
		background: var(--alert-soft);
		color: var(--alert-ink);
	}
	.icon svg {
		width: 18px;
		height: 18px;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.8;
		stroke-linecap: round;
	}
	.sep {
		width: 1px;
		height: 20px;
		margin: 0 2px;
		background: var(--rule);
	}
	button:focus-visible {
		outline: 2px solid var(--route);
		outline-offset: 1px;
	}
</style>
