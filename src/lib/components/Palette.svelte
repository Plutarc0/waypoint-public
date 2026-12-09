<script lang="ts">
	import { Panel } from '@xyflow/svelte';
	import KindIcon from './KindIcon.svelte';
	import { KINDS, KIND_ORDER, DRAG_TYPE } from '$lib/kinds';
	import { ui, setPaletteCollapsed } from '$lib/state.svelte';
	import type { StepKind } from '$lib/types';

	let { onadd }: { onadd: (kind: StepKind) => void } = $props();

	function dragStart(e: DragEvent, kind: StepKind) {
		if (!e.dataTransfer) return;
		e.dataTransfer.setData(DRAG_TYPE, kind);
		e.dataTransfer.effectAllowed = 'move';
	}

	const nameOf = (kind: StepKind) => (ui.notation === 'bpmn' ? KINDS[kind].bpmn : KINDS[kind].name);
</script>

<Panel position="top-left">
	<div class="palette" class:collapsed={ui.paletteCollapsed}>
		<div class="head">
			{#if !ui.paletteCollapsed}<p class="title" id="palette-title">Add to map</p>{/if}
			<button
				type="button"
				class="collapse"
				aria-expanded={!ui.paletteCollapsed}
				aria-controls="palette-items"
				aria-label={ui.paletteCollapsed ? 'Show the Add to map names' : 'Shrink Add to map to icons'}
				title={ui.paletteCollapsed ? 'Show the names' : 'Shrink to icons'}
				onclick={() => setPaletteCollapsed(!ui.paletteCollapsed)}
			>
				<svg viewBox="0 0 16 16" aria-hidden="true"><path d={ui.paletteCollapsed ? 'M6 3.5 10.5 8 6 12.5' : 'M10 3.5 5.5 8 10 12.5'} /></svg>
			</button>
		</div>
		<ul id="palette-items" aria-label="Add to map">
			{#each KIND_ORDER as kind (kind)}
				<li>
					<!-- A div rather than a <button>: Firefox will not start a drag from a button -->
					<div
						class="item"
						role="button"
						tabindex="0"
						draggable="true"
						aria-label="Add {nameOf(kind)}"
						ondragstart={(e) => dragStart(e, kind)}
						onclick={() => onadd(kind)}
						onkeydown={(e) => {
							if (e.key === 'Enter' || e.key === ' ') {
								e.preventDefault();
								onadd(kind);
							}
						}}
						title="{ui.paletteCollapsed ? `${nameOf(kind)}: ` : ''}{KINDS[kind].hint}. Click to add, or drag onto the map."
					>
						<KindIcon {kind} notation={ui.notation} />
						{#if !ui.paletteCollapsed}<span>{nameOf(kind)}</span>{/if}
					</div>
				</li>
			{/each}
		</ul>
	</div>
</Panel>

<style>
	.palette {
		width: 184px;
		padding: 6px 8px 8px;
		background: color-mix(in srgb, var(--panel) 94%, transparent);
		backdrop-filter: blur(6px);
		border: 1px solid var(--rule-strong);
		border-radius: 10px;
		box-shadow: 0 6px 24px rgb(var(--shadow-rgb) / 0.08);
	}
	.palette.collapsed {
		width: 48px;
		padding: 6px 4px 6px;
	}
	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin: 0 0 4px 8px;
	}
	.collapsed .head {
		justify-content: center;
		margin: 0 0 4px;
	}
	.title {
		margin: 0;
		font-family: var(--font-display);
		font-size: 14px;
		font-weight: 600;
		color: var(--ink);
	}
	.collapse {
		display: grid;
		place-items: center;
		width: 26px;
		height: 26px;
		padding: 0;
		border: 0;
		border-radius: 6px;
		background: transparent;
		color: var(--ink-2);
		cursor: pointer;
	}
	.collapse:hover {
		background: var(--route-soft);
		color: var(--ink);
	}
	.collapse:focus-visible {
		outline: 2px solid var(--route);
		outline-offset: 1px;
	}
	.collapse svg {
		width: 14px;
		height: 14px;
	}
	.collapse path {
		fill: none;
		stroke: currentColor;
		stroke-width: 1.8;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.item {
		display: flex;
		align-items: center;
		gap: 10px;
		width: 100%;
		padding: 6px 8px;
		border-radius: 6px;
		color: var(--ink);
		font-size: 13px;
		cursor: grab;
		user-select: none;
	}
	.collapsed .item {
		justify-content: center;
		padding: 6px 0;
	}
	.item:hover {
		background: var(--route-soft);
	}
	.item:active {
		cursor: grabbing;
	}
	.item:focus-visible {
		outline: 2px solid var(--route);
		outline-offset: 1px;
	}
</style>
