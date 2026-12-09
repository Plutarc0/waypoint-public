<script lang="ts">
	import { useSvelteFlow } from '@xyflow/svelte';
	import { ui } from '$lib/state.svelte';
	import { laneTint } from '$lib/util';
	import { colourFor } from '$lib/infographic';
	import { COL_W, GRID_X0 } from '$lib/grid';
	import InlineText from '../InlineText.svelte';
	import type { LaneData } from '$lib/types';

	let { id, data }: { id: string; data: LaneData } = $props();

	const { updateNodeData } = useSvelteFlow();
	const editing = $derived(ui.editingId === id);

	// A single click selects the role (Delete then removes it, B52); wait briefly so a double-click can rename instead
	let clickTimer: ReturnType<typeof setTimeout> | undefined;
	function onclick() {
		clearTimeout(clickTimer);
		clickTimer = setTimeout(() => {
			ui.selectedLaneId = id;
		}, 230);
	}
	function ondblclick(e: MouseEvent) {
		e.stopPropagation();
		clearTimeout(clickTimer);
		ui.editingId = id;
	}

	// Pastel tint and bold colour come from the same palette entry (palette.ts)
	const tint = $derived(laneTint(data.tint, ui.infoTheme === 'dark'));
	const colour = $derived(colourFor(data.tint ?? 0));
</script>

<div
	class="lane"
	class:info={ui.notation === 'infographic'}
	class:active={ui.selectedLaneId === id}
	class:grid={ui.grid}
	style:--col="{COL_W}px"
	style:--x0="{GRID_X0}px"
	style:--tint={tint.fill}
	style:--tint-edge={tint.edge}
	style:--c={colour}
>
	<button
		type="button"
		class="lane-head nodrag nopan"
		title="{data.label}: double-click to rename; click, then Delete, to remove"
		{onclick}
		{ondblclick}
	>
		<span>{data.label}</span>
	</button>
	{#if editing}
		<div class="lane-edit">
			<InlineText
				value={data.label}
				onsave={(v) => {
					updateNodeData(id, { label: v });
					if (ui.editingId === id) ui.editingId = null;
				}}
				oncancel={() => {
					if (ui.editingId === id) ui.editingId = null;
				}}
			/>
		</div>
	{/if}
</div>

<style>
	.lane-edit {
		position: absolute;
		top: 10px;
		left: 60px;
		z-index: var(--zn-edit);
		width: 240px;
		pointer-events: all;
	}
	.lane {
		position: relative;
		width: 100%;
		height: 100%;
		background: color-mix(in srgb, var(--tint) 55%, transparent);
		border-top: 1px solid var(--tint-edge);
		border-bottom: 1px solid var(--tint-edge);
		margin-top: -1px;
	}
	.lane.active {
		background: color-mix(in srgb, var(--tint) 85%, transparent);
	}
	.lane-head {
		position: sticky;
		left: 0;
		display: grid;
		place-items: center;
		width: 52px;
		height: 100%;
		padding: 0;
		border: 0;
		border-right: 1px solid var(--tint-edge);
		background: var(--tint);
		color: var(--ink);
		cursor: pointer;
	}
	.lane-head:hover,
	.lane.active .lane-head {
		background: color-mix(in srgb, var(--tint) 70%, var(--tint-edge));
	}
	.lane-head:focus-visible {
		outline: 2px solid var(--route);
		outline-offset: -2px;
	}
	.lane-head span {
		writing-mode: vertical-rl;
		transform: rotate(180deg);
		font-family: var(--font-display);
		font-size: 16px;
		font-weight: 600;
		letter-spacing: 0.01em;
		line-height: 1.15;
		/* Up to two lines along the lane, as in the export (laneNameLines); the full name is in the tooltip */
		max-height: calc(100% - 20px);
		max-width: 2.3em;
		overflow: hidden;
		overflow-wrap: anywhere;
		text-align: center;
	}

	/* Zoom-aware: bigger lane names when zoomed out */
	:global(.zoom-mid) .lane-head span {
		font-size: 21px;
	}
	:global(.zoom-far) .lane-head span {
		font-size: 30px;
	}
	/* Zoomed out the bigger name keeps to one line */
	:global(.zoom-mid) .lane-head span,
	:global(.zoom-far) .lane-head span {
		max-width: none;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	/* Infographic: a faint wash of the lane colour, name in the colour */
	.lane.info {
		background: color-mix(in srgb, var(--c) var(--ig-lane, 7%), transparent);
		border-color: color-mix(in srgb, var(--c) 22%, transparent);
	}
	.lane.info.active {
		background: color-mix(in srgb, var(--c) 14%, transparent);
	}
	.lane.info .lane-head {
		background: transparent;
		border-right: 0;
		border-left: 6px solid var(--c);
		color: var(--c);
	}
	/* Dark (B51): the lane colour lightened, so blue names read on the dark canvas */
	:global([data-theme='dark']) .lane.info .lane-head {
		color: color-mix(in srgb, var(--c) 60%, #fff);
	}
	.lane.info .lane-head:hover,
	.lane.info.active .lane-head {
		background: color-mix(in srgb, var(--c) 12%, transparent);
	}
	.lane.info .lane-head span {
		font-weight: 700;
	}

	/* Role and task grid: a faint line on each column boundary (grid.ts). Last, so
	   the background shorthands above do not clear it */
	.lane.grid,
	.lane.grid.active {
		background-image: repeating-linear-gradient(
			to right,
			transparent 0 calc(var(--col) - 1px),
			color-mix(in srgb, var(--tint-edge) 70%, transparent) calc(var(--col) - 1px) var(--col)
		);
		background-position: var(--x0) 0;
	}
	.lane.info.grid,
	.lane.info.grid.active {
		background-image: repeating-linear-gradient(
			to right,
			transparent 0 calc(var(--col) - 1px),
			color-mix(in srgb, var(--c) 18%, transparent) calc(var(--col) - 1px) var(--col)
		);
		background-position: var(--x0) 0;
	}
</style>
