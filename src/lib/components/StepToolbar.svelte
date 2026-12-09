<script lang="ts">
	import { useSvelteFlow, useViewport } from '@xyflow/svelte';
	import { tick } from 'svelte';
	import { ui, actions } from '$lib/state.svelte';
	import { KINDS, KIND_ORDER } from '$lib/kinds';
	import { ICONS, ICON_KEYS, DEFAULT_ICON } from '$lib/icons';
	import KindIcon from './KindIcon.svelte';
	import Icon from './Icon.svelte';
	import type { StepData, StepKind } from '$lib/types';
	import { GATEWAYS, GATEWAY_ORDER, gatewayOf } from '$lib/gateways';

	let {
		id,
		data,
		gap = 12,
		below = $bindable(false)
	}: { id: string; data: StepData; gap?: number; below?: boolean } = $props();

	const { updateNodeData } = useSvelteFlow();
	let open = $state<null | 'shape' | 'icon'>(null);
	let root = $state<HTMLElement>();
	/** Sideways shift that keeps the toolbar inside the canvas, in pixels */
	let shift = $state(0);

	/**
	 * Keeps the toolbar inside the canvas: under the step when there is no room above,
	 * and moved sideways at the left and right edges. Runs when the view moves, the window or
	 * the toolbar resizes, or the step changes (B82: no longer every frame).
	 */
	function place() {
		const flow = root?.closest('.svelte-flow');
		const node = flow?.querySelector(`.svelte-flow__node[data-id="${CSS.escape(id)}"]`);
		if (!root || !flow || !node) return;
		const f = flow.getBoundingClientRect();
		const n = node.getBoundingClientRect();
		const r = root.getBoundingClientRect();
		const M = 8;
		// Svelte Flow centres the toolbar over the step; shift only what would stick out
		const natural = n.left + n.width / 2 - r.width / 2;
		let dx = 0;
		if (natural + r.width > f.right - M) dx = f.right - M - r.width - natural;
		// Nor over the "Add to map" panel at the left, where the two would meet (B52: "Details" made it wider)
		const pal = root.closest('.canvas')?.querySelector('.palette')?.getBoundingClientRect();
		const minLeft = pal && pal.width && pal.top < r.bottom && pal.bottom > r.top ? Math.max(f.left, pal.right) + M : f.left + M;
		if (natural + dx < minLeft) dx = minLeft - natural;
		dx = Math.round(dx);
		if (dx !== shift) shift = dx;
		// Above, unless it would leave the canvas or slide under the view bar (B35: the grid tools live there)
		const top = n.top - gap - r.height;
		const bar = root.closest('.canvas')?.querySelector('.view-pill')?.getBoundingClientRect();
		const left = natural + dx;
		const underBar = !!bar && left < bar.right + M && left + r.width > bar.left - M && top < bar.bottom + M;
		const fitsAbove = top >= f.top + M && !underBar;
		if (below === fitsAbove) below = !fitsAbove;
	}

	const viewport = useViewport();
	$effect(() => {
		// pan, zoom, the step's text or the open menu changed: place it after the DOM updates
		void [viewport.current.x, viewport.current.y, viewport.current.zoom, data, open, ui.detailsId];
		const raf = requestAnimationFrame(place);
		return () => cancelAnimationFrame(raf);
	});
	$effect(() => {
		if (!root) return;
		const ro = new ResizeObserver(() => place());
		ro.observe(root);
		const flow = root.closest('.svelte-flow');
		if (flow) ro.observe(flow);
		return () => ro.disconnect();
	});

	const kindName = (k: StepKind) => (ui.notation === 'bpmn' ? KINDS[k].bpmn : KINDS[k].name);
	const currentIcon = $derived(data.icon && ICONS[data.icon] ? data.icon : DEFAULT_ICON[data.kind]);
	const hasOwner = $derived(data.kind === 'task' || data.kind === 'subprocess');

	function onWindowPointer(e: PointerEvent) {
		if (open && root && !root.contains(e.target as Node)) open = null;
	}

	/**
	 * One pop-up per card at a time (B65): a menu closes the details editor, and focus goes to the
	 * menu's current choice. The description saves on every keystroke, so nothing typed is lost.
	 */
	async function toggle(which: 'shape' | 'icon') {
		open = open === which ? null : which;
		if (!open) return;
		if (ui.detailsId === id) ui.detailsId = null;
		await tick();
		(root?.querySelector<HTMLElement>('.pop [aria-checked="true"]') ?? root?.querySelector<HTMLElement>('.pop button'))?.focus();
	}
	// The icon picker belongs to the Infographic view: leaving it closes the picker
	$effect(() => {
		if (ui.notation !== 'infographic' && open === 'icon') open = null;
	});
	// ...and the details editor (second click, Enter or "Details") closes an open menu
	$effect(() => {
		if (ui.detailsId === id) open = null;
	});
</script>

<svelte:window onpointerdown={onWindowPointer} />

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
	class="tb nodrag nopan"
	role="toolbar"
	aria-label="Step tools"
	tabindex="-1"
	style:translate={shift ? `${shift}px 0` : null}
	bind:this={root}
	onkeydown={(e) => {
		if (e.key === 'Escape' && open) {
			e.stopPropagation();
			open = null;
		}
	}}
>
	<div class="group">
		<button
			type="button"
			class="btn"
			class:on={open === 'shape'}
			title="Shape: {kindName(data.kind)}"
			aria-label="Shape: {kindName(data.kind)}"
			aria-haspopup="menu"
			aria-expanded={open === 'shape'}
			onclick={() => toggle('shape')}
		>
			<KindIcon kind={data.kind} notation={ui.notation === 'infographic' ? 'simple' : ui.notation} />
			<svg class="caret" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 L6 7.5 L9 4.5" /></svg>
		</button>
		{#if open === 'shape'}
			<div class="pop menu" role="menu">
				{#each KIND_ORDER as k (k)}
					<button
						type="button"
						role="menuitemradio"
						aria-checked={data.kind === k}
						class:on={data.kind === k}
						onclick={() => {
							updateNodeData(id, { kind: k });
							open = null;
						}}
					>
						<KindIcon kind={k} notation={ui.notation === 'infographic' ? 'simple' : ui.notation} />
						<span>{kindName(k)}</span>
					</button>
				{/each}
			</div>
		{/if}
	</div>

	{#if data.kind === 'decision'}
		<!-- R14: the decision's gateway type: either/or (X), all at once (+), one or more (ring) -->
		<div class="group gw" role="radiogroup" aria-label="Gateway type">
			{#each GATEWAY_ORDER as g (g)}
				<button
					type="button"
					class="btn gw-btn"
					role="radio"
					aria-checked={gatewayOf(data) === g}
					class:on={gatewayOf(data) === g}
					title="{GATEWAYS[g].bpmn} ({GATEWAYS[g].simple}): {GATEWAYS[g].hint}"
					aria-label={GATEWAYS[g].bpmn}
					onclick={() => updateNodeData(id, { gateway: g === 'exclusive' ? undefined : g })}
				>
					<KindIcon kind="decision" notation="bpmn" gateway={g} />
				</button>
			{/each}
		</div>
	{/if}

	<!-- The icon only shows in the Infographic view, so its picker is only offered there -->
	{#if ui.notation === 'infographic'}
	<div class="group">
		<button
			type="button"
			class="btn"
			class:on={open === 'icon'}
			title="Icon"
			aria-label="Icon"
			aria-haspopup="menu"
			aria-expanded={open === 'icon'}
			onclick={() => toggle('icon')}
		>
			<Icon name={currentIcon} size={18} />
			<svg class="caret" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 L6 7.5 L9 4.5" /></svg>
		</button>
		{#if open === 'icon'}
			<div class="pop icons" role="menu" aria-label="Icon">
				{#each ICON_KEYS as key (key)}
					<button
						type="button"
						role="menuitemradio"
						aria-checked={currentIcon === key}
						class:on={currentIcon === key}
						title={ICONS[key].label}
						aria-label={ICONS[key].label}
						onclick={() => {
							updateNodeData(id, { icon: key === DEFAULT_ICON[data.kind] ? undefined : key });
							open = null;
						}}
					>
						<Icon name={key} size={18} />
					</button>
				{/each}
			</div>
		{/if}
	</div>
	{/if}

	{#if ui.lanes.length}
		{@const laneName = ui.laneLabel[ui.laneIdOf[id] ?? '']}
		<!-- B63: a long role name ends in "…" in the box; the tooltip gives it in full -->
		<select
			class="lane"
			aria-label="Lane"
			title={laneName ? `Lane: ${laneName}` : 'Lane'}
			value={ui.laneIdOf[id] ?? ''}
			onchange={(e) => actions.setLane(id, e.currentTarget.value)}
		>
			<option value="" disabled>No lane</option>
			{#each ui.lanes as l (l.id)}<option value={l.id} title={l.label}>{l.label}</option>{/each}
		</select>
	{/if}

	{#if hasOwner}
		<input
			class="owner"
			placeholder="Done by"
			aria-label="Done by"
			value={data.owner ?? ''}
			oninput={(e) => updateNodeData(id, { owner: e.currentTarget.value })}
		/>
	{/if}

	<span class="sep" aria-hidden="true"></span>

	<button type="button" class="btn" title={ui.grid ? 'Rename (F2)' : 'Rename (Enter)'} aria-label="Rename" onclick={() => (ui.editingId = id)}>
		<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1-4L16 5l3 3L8 19z" /><path d="M14 7l3 3" /></svg>
	</button>
	<button type="button" class="btn" title={ui.grid ? 'Add a task in the next column (Tab)' : 'Add next step (Tab)'} aria-label="Add next step" onclick={() => actions.addNext(id)}>
		<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h11" /><path d="M10 8l4 4-4 4" /><rect x="16" y="7" width="5" height="10" rx="1.5" /></svg>
	</button>
	{#if ui.grid}
		<!-- Role and task grid: make room next to this card (grid.ts insertColumn) -->
		<button type="button" class="btn" title="Insert a column before this card" aria-label="Insert a column before this card" onclick={() => actions.insertColumn(id, 'before')}>
			<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="13" y="5" width="7" height="14" rx="1.5" /><path d="M7 5v14" stroke-dasharray="2.5 2.5" /><path d="M2.5 12h7" /><path d="M6 8.5v7" /></svg>
		</button>
		<button type="button" class="btn" title="Insert a column after this card" aria-label="Insert a column after this card" onclick={() => actions.insertColumn(id, 'after')}>
			<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="5" width="7" height="14" rx="1.5" /><path d="M17 5v14" stroke-dasharray="2.5 2.5" /><path d="M14.5 12h7" /><path d="M18 8.5v7" /></svg>
		</button>
	{/if}
	<button type="button" class="btn" title="Duplicate (Ctrl+D)" aria-label="Duplicate" onclick={() => actions.duplicate(id)}>
		<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" /></svg>
	</button>
	<button type="button" class="btn danger" title="Delete (Delete)" aria-label="Delete" onclick={() => actions.remove(id)}>
		<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16" /><path d="M9 7V4h6v3" /><path d="M6 7l1 13h10l1-13" /></svg>
	</button>

	<span class="sep" aria-hidden="true"></span>

	{#if data.kind === 'subprocess' && data.linkedMapId}<button type="button" class="text" onclick={() => actions.openLinked(data.linkedMapId!)}>Open linked process</button>{/if}
	<button type="button" class="text" class:on={ui.detailsId === id} aria-expanded={ui.detailsId === id} title="Details ({ui.grid ? 'click the card again' : 'Enter'})" onclick={() => (ui.detailsId = ui.detailsId === id ? null : id)}>Details</button>
</div>

<style>
	.tb {
		position: relative;
		display: flex;
		align-items: center;
		gap: 2px;
		padding: 4px;
		background: var(--surface);
		color: var(--ink);
		border: 1px solid var(--rule-strong);
		border-radius: 10px;
		box-shadow: 0 8px 24px rgb(var(--shadow-rgb) / 0.16);
		font-family: var(--font-ui);
		font-size: 13px;
		white-space: nowrap;
	}
	.group {
		position: relative;
	}
	/* R14: the three gateway types side by side */
	.group.gw {
		display: inline-flex;
		gap: 1px;
	}
	.gw-btn {
		padding: 0 3px;
	}
	.btn,
	.text {
		display: inline-flex;
		align-items: center;
		gap: 2px;
		height: 32px;
		padding: 0 7px;
		border: 0;
		border-radius: 6px;
		background: transparent;
		color: inherit;
		font: inherit;
		cursor: pointer;
	}
	.btn:hover,
	.btn.on,
	.text.on,
	.text:hover {
		background: var(--route-soft);
	}
	.btn svg {
		width: 18px;
		height: 18px;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.8;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.btn :global(.glyph) {
		width: 26px;
		height: 20px;
	}
	.btn .caret {
		width: 10px;
		height: 10px;
		stroke-width: 1.6;
		color: var(--ink-3);
	}
	.btn.danger:hover {
		background: var(--alert-soft);
		color: var(--alert-ink);
	}
	.text {
		font-weight: 600;
		color: var(--route);
	}
	.sep {
		width: 1px;
		height: 22px;
		margin: 0 3px;
		background: var(--rule);
	}
	.lane,
	.owner {
		height: 30px;
		margin: 0 2px;
		padding: 0 7px;
		border: 1px solid var(--rule);
		border-radius: 6px;
		background: var(--surface);
		color: inherit;
		font: inherit;
	}
	.lane {
		max-width: 150px;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	.owner {
		width: 120px;
	}
	.pop {
		position: absolute;
		top: calc(100% + 8px);
		left: 0;
		z-index: var(--zn-popover);
		padding: 6px;
		background: var(--surface);
		border: 1px solid var(--rule-strong);
		border-radius: 10px;
		box-shadow: 0 12px 28px rgb(var(--shadow-rgb) / 0.18);
	}
	.menu {
		display: flex;
		flex-direction: column;
		min-width: 190px;
	}
	.menu button {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 6px 8px;
		border: 0;
		border-radius: 6px;
		background: transparent;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.menu button:hover,
	.menu button.on {
		background: var(--route-soft);
	}
	.icons {
		display: grid;
		grid-template-columns: repeat(6, 34px);
		gap: 3px;
	}
	.icons button {
		display: grid;
		place-items: center;
		height: 34px;
		border: 1px solid transparent;
		border-radius: 6px;
		background: transparent;
		color: var(--ink-2);
		cursor: pointer;
	}
	.icons button:hover {
		background: var(--route-soft);
		color: var(--ink);
	}
	.icons button.on {
		border-color: var(--route);
		background: var(--route-soft);
		color: var(--route);
	}
	button:focus-visible,
	select:focus-visible,
	input:focus-visible {
		outline: 2px solid var(--route);
		outline-offset: 1px;
	}
</style>
