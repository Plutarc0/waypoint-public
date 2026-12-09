<script lang="ts">
	import { useSvelteFlow } from '@xyflow/svelte';
	import { ui, actions } from '$lib/state.svelte';
	import { phaseLetter } from '$lib/util';
	import InlineText from '../InlineText.svelte';
	import type { PhaseData } from '$lib/types';

	let { id, data }: { id: string; data: PhaseData } = $props();

	const { updateNodeData, getZoom, getNode } = useSvelteFlow();
	const index = $derived(ui.phases.findIndex((p) => p.id === id));
	const letter = $derived(index >= 0 ? phaseLetter(index) : '');
	const editing = $derived(ui.editingId === id);

	// A single click selects the phase (Delete then removes it, B52); wait briefly so a double-click can rename instead
	let clickTimer: ReturnType<typeof setTimeout> | undefined;
	function onclick() {
		clearTimeout(clickTimer);
		clickTimer = setTimeout(() => {
			ui.selectedLaneId = null;
			ui.selectedPhaseId = id;
		}, 230);
	}
	function ondblclick(e: MouseEvent) {
		e.stopPropagation();
		clearTimeout(clickTimer);
		ui.editingId = id;
	}

	// Dragging the line on the right moves the boundary; steps stay where they are
	let dragging = $state(false);
	function startDrag(e: PointerEvent) {
		if (e.button !== 0) return;
		const node = getNode(id);
		if (!node) return;
		e.preventDefault();
		e.stopPropagation();
		dragging = true;
		const pid = e.pointerId;
		const startX = e.clientX;
		const startRight = node.position.x + (node.width ?? 0);
		const zoom = getZoom();
		// Listen on the window: the band may be re-rendered mid-drag, which would drop pointer capture
		const move = (ev: PointerEvent) => {
			if (ev.pointerId === pid) actions.moveDivider(id, startRight + (ev.clientX - startX) / zoom);
		};
		const up = (ev: PointerEvent) => {
			if (ev.pointerId !== pid) return;
			dragging = false;
			window.removeEventListener('pointermove', move);
			window.removeEventListener('pointerup', up);
			window.removeEventListener('pointercancel', up);
		};
		window.addEventListener('pointermove', move);
		window.addEventListener('pointerup', up);
		window.addEventListener('pointercancel', up);
	}
</script>

<div class="phase" class:alt={index % 2 === 1} class:active={ui.selectedPhaseId === id}>
	<div class="head">
		<button type="button" class="title nodrag nopan" title="{data.label}: double-click to rename; click, then Delete, to remove" {onclick} {ondblclick}>
			<span class="letter">{letter}</span>
			<span class="name">{data.label}</span>
		</button>
		<button
			type="button"
			class="focus nodrag nopan"
			title="Show only this phase"
			aria-label="Show only phase {letter}, {data.label}"
			onclick={() => actions.focusPhase(id)}
			ondblclick={(e) => e.stopPropagation()}
		>
			<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>
		</button>
	</div>
	{#if editing}
		<div class="phase-edit">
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
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		class="divider nodrag nopan"
		class:dragging
		title="Drag to move the boundary between phases"
		onpointerdown={startDrag}
		ondblclick={(e) => e.stopPropagation()}
	></div>
</div>

<style>
	.phase {
		position: relative;
		width: 100%;
		height: 100%;
		/* Thin solid line: dashes mean information (dashed arrows) and nothing else */
		border-right: 1px solid rgb(var(--shade-rgb) / 0.22);
	}
	.phase.alt {
		background: linear-gradient(to bottom, transparent var(--phase-head, 56px), rgb(var(--shade-rgb) / 0.035) var(--phase-head, 56px));
	}
	.head {
		position: absolute;
		left: 0;
		right: 0;
		top: 0;
		height: 48px;
		display: flex;
		align-items: flex-end;
		gap: 6px;
		padding: 0 10px 6px 14px;
	}
	.title {
		display: flex;
		align-items: center;
		gap: 10px;
		min-width: 0;
		max-width: calc(100% - 40px);
		padding: 4px 10px 4px 4px;
		border: 0;
		border-radius: 999px;
		background: transparent;
		color: var(--ink);
		font: inherit;
		text-align: left;
		cursor: pointer;
		pointer-events: all;
		transform-origin: left bottom;
		/* Stays readable when zoomed out: grows as the zoom shrinks */
		font-size: clamp(15px, calc(15px / var(--z, 1)), 84px);
	}
	.title:hover,
	.phase.active .title {
		background: color-mix(in srgb, var(--route) 10%, transparent);
	}
	.title:focus-visible,
	.focus:focus-visible {
		outline: 2px solid var(--route);
		outline-offset: 2px;
	}
	.letter {
		display: grid;
		place-items: center;
		flex: none;
		width: 1.9em;
		height: 1.9em;
		border-radius: 50%;
		background: var(--ink);
		color: var(--on-ink);
		font-weight: 800;
		font-size: 0.9em;
	}
	.name {
		font-family: var(--font-display);
		font-weight: 700;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.focus {
		display: grid;
		place-items: center;
		flex: none;
		width: 28px;
		height: 28px;
		margin-left: auto;
		border: 0;
		border-radius: 6px;
		background: transparent;
		color: var(--ink-2);
		cursor: pointer;
		pointer-events: all;
		opacity: 0;
	}
	.phase:hover .focus,
	.focus:focus-visible {
		opacity: 1;
	}
	.focus:hover {
		background: color-mix(in srgb, var(--route) 10%, transparent);
		color: var(--ink);
	}
	.focus svg {
		width: 18px;
		height: 18px;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.8;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.phase-edit {
		position: absolute;
		left: 12px;
		top: 6px;
		z-index: var(--zn-edit);
		width: min(280px, calc(100% - 24px));
		pointer-events: all;
	}
	.divider {
		position: absolute;
		top: 0;
		right: -8px;
		bottom: 0;
		width: 16px;
		cursor: col-resize;
		pointer-events: all;
	}
	.divider:hover,
	.divider.dragging {
		background: linear-gradient(to right, transparent 7px, var(--route) 7px, var(--route) 9px, transparent 9px);
	}

	/* Infographic view colours */
	:global(.canvas.ig) .phase {
		border-right-color: color-mix(in srgb, var(--ig-text2) 40%, transparent);
	}
	:global(.canvas.ig) .phase.alt {
		background: linear-gradient(to bottom, transparent 56px, color-mix(in srgb, var(--ig-text) 4%, transparent) 56px);
	}
	:global(.canvas.ig) .title {
		color: var(--ig-text);
	}
	:global(.canvas.ig) .letter {
		background: var(--ig-text);
		color: var(--ig-bg);
	}
	:global(.canvas.ig) .focus {
		color: var(--ig-text2);
	}
</style>
