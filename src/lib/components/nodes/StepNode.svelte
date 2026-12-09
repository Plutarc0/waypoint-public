<script module lang="ts">
	/**
	 * Cards that asked Svelte Flow to measure them again, sent together once the current work is done. Each ask on its
	 * own re-measures and replaces the whole node list, which reruns everything that follows the map; a map opening asks
	 * for every card at once
	 */
	let asked = new Set<string>();
	let send: ((ids: string[]) => void) | null = null;
	function askInternals(id: string, update: (ids: string[]) => void) {
		asked.add(id);
		if (send) return;
		send = update;
		queueMicrotask(() => {
			const ids = [...asked];
			const go = send!;
			asked = new Set();
			send = null;
			go(ids);
		});
	}
</script>

<script lang="ts">
	import { Handle, NodeToolbar, Position, useSvelteFlow, useUpdateNodeInternals } from '@xyflow/svelte';
	import { ui, actions } from '$lib/state.svelte';
	import { DEFAULT_ICON, ICONS } from '$lib/icons';
	import { colourFor, formOf, INFO_SIZE } from '$lib/infographic';
	import { shownName } from '$lib/export/arrows';
	import { descriptionBlocks } from '$lib/description';
	import Icon from '../Icon.svelte';
	import InlineText from '../InlineText.svelte';
	import StepToolbar from '../StepToolbar.svelte';
	import type { StepData } from '$lib/types';
	import { GATEWAYS, gatewayOf } from '$lib/gateways';

	let {
		id,
		data,
		selected = false,
		dragging = false
	}: { id: string; data: StepData; selected?: boolean; dragging?: boolean } = $props();

	const { updateNodeData } = useSvelteFlow();
	// The box keeps its size across views (B26), so Svelte Flow would not notice the handles moving
	// with the visible shape: tell it whenever the shape changes size (view switch, a longer name)
	const updateNodeInternals = useUpdateNodeInternals();
	const updateInternals = () => askInternals(id, updateNodeInternals);
	let shapeEl: HTMLDivElement | undefined = $state();
	$effect(() => {
		if (!shapeEl) return;
		const ro = new ResizeObserver(() => updateInternals());
		ro.observe(shapeEl);
		return () => ro.disconnect();
	});

	const editing = $derived(ui.editingId === id);
	// B75: pills instead of dots. Long pills along a box card's sides, short ones at a diamond's or circle's tips;
	// while an arrow is drawn, the card under the pointer shows its pills and the nearest side lights up
	const tipped = $derived(formOf(data.kind, ui.notation) !== 'rect');
	const pill = (side: string) => ['pill', tipped && 'tip', ui.dropHint?.id === id && 'drop', ui.dropHint?.id === id && ui.dropHint.side === side && 'hot'].filter(Boolean).join(' ');
	// A view switch can change the pills (along a side or at a tip): measure them again
	$effect(() => {
		void tipped;
		updateInternals();
	});
	const dim = $derived(!!ui.highlight && !ui.highlight.nodes[id] && !editing && !selected);
	/** B82: the zoomed-out labels (.zl) are drawn only when zoomed out */
	const zoomedOut = $derived(ui.zoomBucket !== 'near');
	const showToolbar = $derived(selected && !dragging && !editing && ui.selectedCount === 1);

	// Hover card: details in place, so reading a map never needs the side panel
	let hovered = $state(false);
	let hoverTimer: ReturnType<typeof setTimeout> | undefined;
	const lane = $derived(ui.laneLabel[ui.laneIdOf[id] ?? '']);
	const hasDetails = $derived(
		!!(data.owner || data.system || data.duration || data.description || data.link)
	);
	const desc = $derived(descriptionBlocks(data.description));
	const safeLink = $derived(data.link && /^https?:\/\//i.test(data.link) ? data.link : null);

	function enter() {
		clearTimeout(hoverTimer);
		hoverTimer = setTimeout(() => (hovered = true), 450);
	}
	function leave() {
		clearTimeout(hoverTimer);
		hovered = false;
	}

	const kind = $derived(data.kind);
	/** R14: a decision's gateway type, drawn as its marker (BPMN) or a badge (Simple) */
	const gw = $derived(gatewayOf(data));
	const bpmn = $derived(ui.notation === 'bpmn');
	const info = $derived(ui.notation === 'infographic');
	// In BPMN, events, gateways and data objects carry their name underneath the shape.
	const labelOutside = $derived(
		bpmn && (kind === 'start' || kind === 'end' || kind === 'decision' || kind === 'document')
	);
	const meta = $derived([data.owner, data.system].filter(Boolean).join(', '));
	/** The name is drawn under the shape (BPMN events, gateways, documents; infographic circles and diamonds) */
	const nameBelow = $derived(labelOutside || (info && (kind === 'start' || kind === 'end' || kind === 'decision')));
	/** The toolbar goes under the step when there is no room for it above, inside the canvas */
	let tbBelow = $state(false);

	/**
	 * Same centre in every view (B26): the step's box is its kind's Infographic size in every view,
	 * and the shape is drawn centred in it. Infographic shapes fill the box exactly.
	 */
	const box = $derived(INFO_SIZE[kind] ?? INFO_SIZE.task);
	/** Start and end names: narrower (still centred) where the lane name strip is near (B26) */
	const nameW = $derived.by(() => {
		const room = ui.nameRoom[id];
		return (kind === 'start' || kind === 'end') && room !== undefined ? Math.max(48, Math.floor(2 * room)) : 0;
	});

	// Infographic
	const colour = $derived(colourFor(ui.laneOf[id]));
	const num = $derived(ui.numberOf[id]);
	const icon = $derived(data.icon && ICONS[data.icon] ? data.icon : DEFAULT_ICON[kind]);
	const infoMeta = $derived([data.owner, data.duration].filter(Boolean).join(', '));
	// The short name when set (same rule as the export); the hover card keeps the full name
	const igName = $derived(shownName(data));
	/** An arrow on the bottom side: the name moves beside it, as in the picture (B11b, namesAside()) */
	const aside = $derived(!!ui.nameAside[id]);
	const shortened = $derived(info && igName !== (data.label ?? '').trim());
	const showCard = $derived(hovered && (hasDetails || shortened) && !selected && !editing && !dragging);

	// Card clicks (B52): one click selects; a second click on the selected card opens its details
	// after a short wait, which a double-click (rename) cancels, as PhaseNode does
	let wasSelected = false;
	let downAt = { x: 0, y: 0 };
	let detailsTimer: ReturnType<typeof setTimeout> | undefined;
	const details = $derived(ui.detailsId === id && selected && !editing && !dragging && ui.selectedCount === 1);
	$effect(() => {
		if (!selected && ui.detailsId === id) ui.detailsId = null;
	});
	function onpointerdown(e: PointerEvent) {
		wasSelected = selected && ui.selectedCount === 1 && !editing;
		downAt = { x: e.clientX, y: e.clientY };
	}
	function onclick(e: MouseEvent) {
		clearTimeout(detailsTimer);
		if (!wasSelected || e.detail > 1 || Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 4) return;
		if ((e.target as Element).closest?.('button, a, input, textarea, select, .details')) return;
		detailsTimer = setTimeout(() => (ui.detailsId = ui.detailsId === id ? null : id), 250);
	}
</script>

<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events (keys: Enter opens details, F2 renames) -->
<div
	class="step k-{kind}"
	class:bpmn
	class:info
	class:simple={!bpmn && !info}
	class:selected
	class:editing
	class:dim
	style:--c={colour}
	style:--bw="{box.w}px"
	style:--bh="{box.h}px"
	style:--name-w={nameW ? `${nameW}px` : undefined}
	ondblclick={(e) => {
		e.stopPropagation();
		clearTimeout(detailsTimer);
		ui.detailsId = null;
		ui.editingId = id;
	}}
	{onpointerdown}
	{onclick}
	onpointerenter={enter}
	onpointerleave={leave}
>
	<!-- The visible shape, centred in the step's fixed box (B26); the arrow handles sit on its edges -->
	<div class="shape" bind:this={shapeEl}>
	{#if info}
		{#if kind === 'start' || kind === 'end'}
			<div class="ig-circle">
				<Icon name={icon} size={28} stroke={2.2} />
			</div>
			<span class="ig-below" class:aside>{igName}</span>
		{:else if kind === 'decision'}
			<div class="ig-diamond">
				<span class="ig-diamond-shape"></span>
				<span class="ig-diamond-icon"><Icon name={icon} size={26} stroke={2.4} /></span>
			</div>
			<span class="ig-below" class:aside>{igName}</span>
		{:else if kind === 'document'}
			<div class="ig-doc">
				<Icon name={icon} size={20} />
				<span class="ig-label one">{igName}</span>
			</div>
		{:else}
			<div class="ig-card" class:sub={kind === 'subprocess'}>
				<span class="ig-icon"><Icon name={icon} size={24} /></span>
				<span class="ig-text">
					<span class="ig-label">{igName}</span>
					{#if infoMeta}<span class="ig-meta">{infoMeta}</span>{/if}
				</span>
				{#if num}<span class="ig-num" class:long={num.length > 2}>{num}</span>{/if}
			</div>
		{/if}
	{:else if bpmn}
		{#if kind === 'start' || kind === 'end'}
			<div class="event"></div>
		{:else if kind === 'decision'}
			<svg class="gateway" viewBox="0 0 52 52" aria-hidden="true">
				<title>{GATEWAYS[gw].bpmn}</title>
				<polygon points="26,1.5 50.5,26 26,50.5 1.5,26" />
				{#if gw === 'parallel'}
					<path d="M26 16 V36 M16 26 H36" />
				{:else if gw === 'inclusive'}
					<circle cx="26" cy="26" r="9.5" />
				{:else}
					<path d="M18 18 L34 34 M34 18 L18 34" />
				{/if}
			</svg>
		{:else if kind === 'document'}
			<svg class="data" viewBox="0 0 38 50" aria-hidden="true">
				<path class="page" d="M1 1 H27 L37 11 V49 H1 Z" />
				<path class="fold" d="M27 1 V11 H37" />
			</svg>
		{:else}
			<div class="task">
				<span class="label">{data.label}</span>
				{#if kind === 'subprocess'}<span class="plus" aria-hidden="true">+</span>{/if}
				{#if zoomedOut}<span class="zl" aria-hidden="true">{#if num}<span class="zl-num">{num}</span>{/if}<span class="zl-label">{data.label}</span></span>{/if}
			</div>
		{/if}
		{#if labelOutside}<span class="outside-label" class:aside>{data.label}</span>{/if}
	{:else if kind === 'start' || kind === 'end'}
		<div class="pill">
			<span class="pill-text">{data.label}</span>
			{#if zoomedOut}<span class="zl" aria-hidden="true"><span class="zl-label one">{data.label}</span></span>{/if}
		</div>
	{:else if kind === 'decision'}
		<div class="diamond">
			<svg viewBox="0 0 150 100" preserveAspectRatio="none" aria-hidden="true">
				<polygon points="75,2 148,50 75,98 2,50" />
			</svg>
			<span class="label">{data.label}</span>
			{#if gw !== 'exclusive'}<span class="gw-badge" title={GATEWAYS[gw].simple}>{gw === 'parallel' ? '+' : '○'}</span>{/if}
		</div>
	{:else if kind === 'document'}
		<div class="doc">
			<svg viewBox="0 0 170 70" preserveAspectRatio="none" aria-hidden="true">
				<path d="M1 1 H169 V58 C130 46 110 74 70 62 S25 52 1 62 Z" />
			</svg>
			<span class="label">{data.label}</span>
		</div>
	{:else}
		<div class="card" class:sub={kind === 'subprocess'}>
			<span class="label">{data.label}</span>
			{#if meta}<span class="meta">{meta}</span>{/if}
			<!-- Only a linked sub-process says it opens a map, and the words open it (B12) -->
			{#if kind === 'subprocess' && data.linkedMapId}<button type="button" class="sub-mark nodrag" title="Open the linked map" onclick={(e) => { e.stopPropagation(); actions.openLinked(data.linkedMapId!); }} ondblclick={(e) => e.stopPropagation()}>Opens another map ›</button>{/if}
			{#if zoomedOut}<span class="zl" aria-hidden="true">{#if num}<span class="zl-num">{num}</span>{/if}<span class="zl-label">{data.label}</span></span>{/if}
		</div>
	{/if}

	{#if editing}
		<div class="edit-overlay" class:below={nameBelow}>
			<InlineText
				value={data.label}
				onsave={(v) => {
					updateNodeData(id, { label: v });
					if (ui.editingId === id) ui.editingId = null;
				}}
				oncancel={() => {
					if (ui.editingId === id) ui.editingId = null;
				}}
				ontab={() => actions.addNext(id)}
			/>
		</div>
	{/if}

	{#if showCard}
		<div class="hover-card nodrag nopan" class:far={nameBelow} role="tooltip">
			<strong>{num ? `${num}. ` : ''}{data.label}</strong>
			{#if lane}<p><span>Lane</span>{lane}</p>{/if}
			{#if data.owner}<p><span>Done by</span>{data.owner}</p>{/if}
			{#if data.system}<p><span>System</span>{data.system}</p>{/if}
			{#if data.duration}<p><span>Typical time</span>{data.duration}</p>{/if}
			{#if desc.length === 1 && desc[0].type === 'line'}<p class="desc">{desc[0].text}</p>
			{:else if desc.length}
				<div class="desc-lines">
					{#each desc as b, i (i)}
						{#if b.type === 'line'}<p>{b.text}</p>{:else}<ul>{#each b.items as item, j (j)}<li>{item}</li>{/each}</ul>{/if}
					{/each}
				</div>
			{/if}
			{#if safeLink}<a href={safeLink} target="_blank" rel="noopener noreferrer">Open reference document</a>{/if}
		</div>
	{/if}

	<!-- Mounted only while shown: a hidden toolbar draws nothing, so no card carries one -->
	{#if showToolbar}
		<NodeToolbar isVisible position={tbBelow ? Position.Bottom : Position.Top} offset={tbBelow ? (nameBelow ? 44 : 12) : labelOutside ? 14 : 12}>
			<StepToolbar {id} {data} gap={labelOutside ? 14 : 12} bind:below={tbBelow} />
		</NodeToolbar>
	{/if}

	{#if details}
		<NodeToolbar isVisible position={tbBelow ? Position.Top : Position.Bottom} offset={12}>
			{#await import('../StepDetails.svelte') then M}<M.default {id} {data} />{/await}
		</NodeToolbar>
	{/if}

	<Handle type="source" position={Position.Top} id="t" class={pill('t')} />
	<Handle type="source" position={Position.Right} id="r" class={pill('r')} />
	<Handle type="source" position={Position.Bottom} id="b" class={pill('b')} />
	<Handle type="source" position={Position.Left} id="l" class={pill('l')} />
	</div>
</div>

<style>
	/* The fixed box (B26): the same size in every view, so a step's centre never moves on a switch.
	   Flex centring lets a wider or taller shape spill out evenly on both sides. */
	.step {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		width: var(--bw);
		height: var(--bh);
		color: var(--ink);
		font-family: var(--font-ui);
	}
	.shape {
		position: relative;
		flex: none;
		width: max-content;
	}
	.step.selected > .shape > :first-child {
		outline: 2px solid var(--route);
		outline-offset: 4px;
	}
	/* Hover outline (B53): shows what a click selects, now that the cursor stays an arrow */
	.step:not(.selected):hover > .shape > :first-child {
		outline: 1.5px solid color-mix(in srgb, var(--route) 45%, transparent);
		outline-offset: 4px;
	}
	.step:not(.selected):hover .diamond,
	.step:not(.selected):hover .doc,
	.step.bpmn:not(.selected):hover .gateway,
	.step.bpmn:not(.selected):hover .data {
		outline: none;
	}
	.step:not(.selected):hover .diamond polygon,
	.step:not(.selected):hover .doc path,
	.step.bpmn:not(.selected):hover .gateway polygon,
	.step.bpmn:not(.selected):hover .data .page {
		stroke: color-mix(in srgb, var(--route) 60%, var(--ink));
		stroke-width: 2;
	}
	.step.info:not(.selected):hover > .shape > :first-child {
		outline: 1.5px dashed color-mix(in srgb, var(--ig-text2) 60%, transparent);
		outline-offset: 7px;
	}
	.label {
		font-size: 13.5px;
		font-weight: 600;
		line-height: 1.3;
		overflow-wrap: anywhere;
	}

	/* Simple notation ---------------------------------------------------- */
	.card {
		position: relative;
		display: flex;
		flex-direction: column;
		gap: 3px;
		width: 184px;
		min-height: 68px;
		justify-content: center;
		padding: 10px 14px;
		background: var(--surface);
		border: 1.5px solid var(--ink);
		border-radius: 6px;
		box-shadow: 3px 3px 0 rgb(var(--shadow-rgb) / 0.08);
	}
	.card.sub {
		padding-inline: 22px;
	}
	.card.sub::before,
	.card.sub::after {
		content: '';
		position: absolute;
		top: 0;
		bottom: 0;
		width: 1.5px;
		background: var(--ink);
	}
	.card.sub::before {
		left: 8px;
	}
	.card.sub::after {
		right: 8px;
	}
	.meta {
		font-size: 11.5px;
		color: var(--ink-2);
		line-height: 1.3;
	}
	.sub-mark {
		padding: 0;
		border: 0;
		background: none;
		font-family: inherit;
		cursor: pointer;
		text-align: left;
		text-decoration: underline;
		text-underline-offset: 2px;
		font-size: 11px;
		color: var(--route);
		font-weight: 500;
	}

	.pill {
		min-width: min(124px, var(--name-w, 124px));
		/* Fits a grid cell (280, grid.ts) with room on both sides; a long name wraps, centred.
		   Narrower near the lane name strip (--name-w, B26) */
		max-width: min(232px, var(--name-w, 232px));
		overflow-wrap: anywhere;
		padding: 11px 20px;
		border-radius: 999px;
		font-size: 13px;
		font-weight: 600;
		text-align: center;
		color: var(--on-accent);
	}
	.k-start .pill {
		background: var(--moss);
	}
	.k-end .pill {
		background: var(--ink);
		color: var(--on-ink);
	}
	.step.selected .pill {
		outline-offset: 3px;
	}

	.diamond,
	.doc {
		position: relative;
		display: grid;
		place-items: center;
		text-align: center;
	}
	.diamond {
		width: 150px;
		height: 100px;
	}
	.diamond .label {
		max-width: 92px;
		font-size: 12.5px;
	}
	.doc {
		width: 170px;
		height: 70px;
		padding: 0 14px 10px;
	}
	.diamond svg,
	.doc svg {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		overflow: visible;
	}
	.diamond polygon {
		fill: var(--signal-soft);
		stroke: var(--signal);
		stroke-width: 2;
		vector-effect: non-scaling-stroke;
	}
	.doc path {
		fill: var(--surface);
		stroke: var(--ink);
		stroke-width: 1.5;
		vector-effect: non-scaling-stroke;
	}
	.diamond .label,
	.doc .label {
		position: relative;
	}
	.step.selected .diamond,
	.step.selected .doc {
		outline: none;
	}
	.step.selected .diamond polygon,
	.step.selected .doc path {
		stroke: var(--route);
		stroke-width: 2.5;
	}

	/* BPMN notation ------------------------------------------------------ */
	.event {
		width: 40px;
		height: 40px;
		border-radius: 50%;
		background: var(--surface);
	}
	.k-start .event {
		border: 2px solid var(--moss);
	}
	.k-end .event {
		border: 4.5px solid var(--ink);
	}
	.step.bpmn.selected .event {
		outline-offset: 3px;
		border-radius: 50%;
	}
	.gateway {
		display: block;
		width: 52px;
		height: 52px;
		overflow: visible;
	}
	.gateway polygon {
		fill: var(--signal-soft);
		stroke: var(--ink);
		stroke-width: 1.5;
	}
	.gateway path,
	.gateway circle {
		fill: none;
		stroke: var(--ink);
		stroke-width: 3;
		stroke-linecap: round;
	}
	/* R14: Simple view marks a parallel (+) or inclusive (○) decision at the diamond's top */
	.gw-badge {
		position: absolute;
		top: 9px;
		left: 50%;
		translate: -50% 0;
		font-size: 13px;
		font-weight: 700;
		line-height: 1;
		color: var(--ink);
	}
	.data {
		display: block;
		width: 38px;
		height: 50px;
		overflow: visible;
	}
	.data .page {
		fill: var(--surface);
		stroke: var(--ink);
		stroke-width: 1.5;
	}
	.data .fold {
		fill: none;
		stroke: var(--ink);
		stroke-width: 1.5;
	}
	.step.bpmn.selected .gateway,
	.step.bpmn.selected .data {
		outline: none;
	}
	.step.bpmn.selected .gateway polygon,
	.step.bpmn.selected .data .page {
		stroke: var(--route);
		stroke-width: 2.5;
	}
	.task {
		position: relative;
		display: grid;
		place-items: center;
		width: 150px;
		min-height: 80px;
		padding: 10px 12px 16px;
		background: var(--surface);
		border: 1.5px solid var(--ink);
		border-radius: 12px;
		text-align: center;
	}
	.task .label {
		font-size: 13px;
		font-weight: 500;
	}
	.plus {
		position: absolute;
		bottom: 4px;
		left: 50%;
		transform: translateX(-50%);
		width: 13px;
		height: 13px;
		border: 1.25px solid var(--ink);
		font-size: 12px;
		line-height: 10px;
		text-align: center;
	}
	.outside-label {
		position: absolute;
		top: calc(100% + 6px);
		left: 50%;
		transform: translateX(-50%);
		width: min(150px, var(--name-w, 150px));
		font-size: 12px;
		font-weight: 600;
		line-height: 1.25;
		text-align: center;
		pointer-events: none;
	}

	/* Dimmed when another path or phase is highlighted -------------------- */
	.step {
		transition: opacity 0.2s ease;
	}
	.step.dim {
		opacity: 0.16;
	}

	/* Zoom-aware detail ---------------------------------------------------
	   mid: names only. far: numbers and bigger names. The zoomed-out text is
	   drawn over the shape (.zl), so no shape ever changes size: arrows, lanes
	   and phases stay exactly where they are. */
	.zl {
		display: none;
		position: absolute;
		inset: 0;
		align-items: center;
		justify-content: center;
		gap: 10px;
		padding: 6px 12px;
		text-align: center;
		pointer-events: none;
	}
	.card > .zl {
		justify-content: flex-start;
		padding: 6px 14px;
		text-align: left;
	}
	.pill {
		position: relative;
	}
	.pill > .zl {
		padding: 0 10px;
		color: var(--on-accent);
	}
	:global(.zoom-mid) .card > :not(.zl),
	:global(.zoom-far) .card > :not(.zl),
	:global(.zoom-mid) .task > :not(.zl):not(.plus),
	:global(.zoom-far) .task > :not(.zl):not(.plus),
	:global(.zoom-far) .pill > .pill-text {
		visibility: hidden;
	}
	:global(.zoom-mid) .card > .zl,
	:global(.zoom-far) .card > .zl,
	:global(.zoom-mid) .task > .zl,
	:global(.zoom-far) .task > .zl,
	:global(.zoom-far) .pill > .zl {
		display: flex;
	}
	.zl-label {
		font-size: 15.5px;
		font-weight: 700;
		line-height: 1.2;
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
		overflow-wrap: anywhere;
	}
	.zl-label.one {
		-webkit-line-clamp: 1;
		line-clamp: 1;
	}
	.zl-num {
		display: none;
		flex: none;
		font-size: 28px;
		font-weight: 800;
		line-height: 1;
		color: var(--route);
	}
	:global(.zoom-far) .zl-num {
		display: block;
	}
	:global(.zoom-far) .zl-label {
		font-size: 18px;
	}
	/* Fixed-size shapes can simply use bigger text */
	:global(.zoom-mid) .ig-meta,
	:global(.zoom-far) .ig-meta {
		display: none;
	}
	:global(.zoom-far) .diamond .label {
		max-width: 112px;
		font-size: 16px;
	}
	:global(.zoom-far) .doc .label {
		font-size: 16px;
	}
	:global(.zoom-mid) .outside-label,
	:global(.zoom-mid) .ig-below {
		font-size: 15px;
		width: min(180px, var(--name-w, 180px));
	}
	:global(.zoom-far) .outside-label,
	:global(.zoom-far) .ig-below {
		font-size: 18px;
		width: min(210px, var(--name-w, 210px));
	}
	:global(.zoom-mid) .ig-label {
		font-size: 15.5px;
	}
	:global(.zoom-far) .ig-label {
		font-size: 18px;
		line-height: 1.2;
	}
	:global(.zoom-far) .ig-num {
		width: 40px;
		height: 40px;
		top: -20px;
		left: -20px;
		font-size: 19px;
	}
	:global(.zoom-far) .ig-doc .ig-label {
		font-size: 16px;
	}

	/* Editing and hover card --------------------------------------------- */
	.edit-overlay {
		position: absolute;
		top: 50%;
		left: 50%;
		z-index: var(--zn-edit);
		width: max(100%, 200px);
		transform: translate(-50%, -50%);
	}
	.edit-overlay.below {
		top: calc(100% + 4px);
		transform: translateX(-50%);
	}
	.step.editing .outside-label,
	.step.editing .ig-below {
		visibility: hidden;
	}
	.hover-card {
		position: absolute;
		top: calc(100% + 12px);
		left: 50%;
		z-index: var(--zn-card);
		width: 280px;
		padding: 12px 14px;
		transform: translateX(-50%);
		background: var(--surface);
		color: var(--ink);
		border: 1px solid var(--rule-strong);
		border-top: 4px solid var(--c, var(--route));
		border-radius: 10px;
		box-shadow: 0 12px 30px rgb(var(--shadow-rgb) / 0.2);
		font-size: 12.5px;
		line-height: 1.45;
		text-align: left;
		cursor: default;
		animation: card-in 0.12s ease-out;
	}
	.hover-card.far {
		top: calc(100% + 46px);
	}
	.hover-card strong {
		display: block;
		margin-bottom: 4px;
		font-size: 13.5px;
	}
	.hover-card p {
		margin: 0;
	}
	.hover-card p span {
		color: var(--ink-2);
		margin-right: 6px;
	}
	.hover-card .desc {
		margin-top: 6px;
		display: -webkit-box;
		-webkit-line-clamp: 6;
		line-clamp: 6;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	/* Several lines or bullets: up to about ten lines, the rest is in the details panel */
	.hover-card .desc-lines {
		margin-top: 6px;
		max-height: 14em;
		overflow: hidden;
	}
	.hover-card .desc-lines p + p,
	.hover-card .desc-lines ul + p,
	.hover-card .desc-lines p + ul {
		margin-top: 3px;
	}
	.hover-card .desc-lines ul {
		margin: 0;
		padding-left: 1.2em;
	}
	.hover-card .desc-lines li + li {
		margin-top: 1px;
	}
	.hover-card a {
		display: inline-block;
		margin-top: 8px;
		color: var(--route);
		font-weight: 600;
	}
	@keyframes card-in {
		from {
			opacity: 0;
			transform: translate(-50%, 4px);
		}
	}

	/* Infographic -------------------------------------------------------- */
	/* Sizes must match INFO_SIZE in $lib/infographic.ts (the exporter uses them). */
	.step.info {
		color: var(--ig-text);
	}
	.step.info.selected > .shape > :first-child {
		outline: 2px dashed var(--ig-text2);
		outline-offset: 7px;
	}

	.ig-circle {
		display: grid;
		place-items: center;
		width: 64px;
		height: 64px;
		border-radius: 50%;
		background: var(--c);
		color: var(--on-accent);
		box-shadow:
			0 0 0 4px var(--ig-bg),
			0 0 0 7px color-mix(in srgb, var(--c) 35%, transparent);
	}
	.k-end .ig-circle {
		background: var(--ig-surface);
		color: var(--c);
		border: 5px solid var(--c);
		box-shadow: none;
	}
	.step.info.selected .ig-circle {
		outline-offset: 10px;
		border-radius: 50%;
	}

	.ig-diamond {
		position: relative;
		width: 76px;
		height: 76px;
	}
	.ig-diamond-shape {
		position: absolute;
		left: 11px;
		top: 11px;
		width: 54px;
		height: 54px;
		border: 3px solid var(--c);
		border-radius: 12px;
		background: var(--ig-surface);
		transform: rotate(45deg);
	}
	.ig-diamond-icon {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		color: var(--c);
	}

	.ig-below {
		position: absolute;
		top: calc(100% + 10px);
		left: 50%;
		transform: translateX(-50%);
		width: min(160px, var(--name-w, 160px));
		font-size: 13px;
		font-weight: 700;
		line-height: 1.25;
		text-align: center;
		pointer-events: none;
	}

	/* NAME_ASIDE (infographic.ts): 24 px right of the centre, left-aligned (B11b; BPMN names since B64) */
	.outside-label.aside,
	.ig-below.aside {
		left: calc(50% + 24px);
		transform: none;
		text-align: left;
	}

	.ig-card {
		position: relative;
		display: flex;
		align-items: center;
		gap: 12px;
		width: 232px;
		height: 88px;
		padding: 0 16px 0 14px;
		background: var(--ig-surface);
		border: 3px solid var(--c);
		border-radius: 18px;
	}
	.ig-card.sub {
		box-shadow:
			0 0 0 4px var(--ig-bg),
			0 0 0 6px var(--c);
	}
	.step.info.selected .ig-card.sub {
		outline-offset: 11px;
	}
	.ig-icon {
		display: grid;
		place-items: center;
		flex: none;
		width: 44px;
		height: 44px;
		border-radius: 50%;
		background: color-mix(in srgb, var(--c) 18%, transparent);
		color: var(--c);
	}
	.ig-text {
		display: flex;
		flex-direction: column;
		gap: 3px;
		min-width: 0;
	}
	.ig-label {
		font-size: 14px;
		font-weight: 700;
		line-height: 1.25;
		display: -webkit-box;
		/* CARD_LINES in export/infographic.ts */
		-webkit-line-clamp: 3;
		line-clamp: 3;
		-webkit-box-orient: vertical;
		overflow: hidden;
		overflow-wrap: anywhere;
	}
	.ig-label.one {
		-webkit-line-clamp: 1;
		line-clamp: 1;
	}
	.ig-meta {
		font-size: 12px;
		color: var(--ig-text2);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.ig-num {
		position: absolute;
		top: -13px;
		left: -13px;
		display: grid;
		place-items: center;
		width: 28px;
		height: 28px;
		border-radius: 50%;
		background: var(--c);
		color: var(--on-accent);
		font-size: 13px;
		font-weight: 800;
		box-shadow: 0 0 0 3px var(--ig-bg);
	}
	/* "10b": three characters still fit the circle */
	.ig-num.long {
		font-size: 11px;
		letter-spacing: -0.02em;
	}
	:global(.zoom-far) .ig-num.long {
		font-size: 16px;
	}

	.ig-doc {
		display: flex;
		align-items: center;
		gap: 10px;
		width: 196px;
		height: 60px;
		padding: 0 14px;
		background: var(--ig-surface);
		border: 2px dashed color-mix(in srgb, var(--c) 70%, transparent);
		border-radius: 14px;
		color: var(--c);
	}
	.ig-doc .ig-label {
		color: var(--ig-text);
		font-size: 13px;
		font-weight: 600;
	}
</style>
