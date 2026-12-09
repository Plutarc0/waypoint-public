<script lang="ts">
	// Canvas-first editing of roles and phases (B50, mock-up v3): the ghost, pill or move buttons for
	// the band under the pointer (bands.ts). Drawn in screen pixels from a snapshot of the view taken
	// when the pointer settled, so nothing here runs per zoom frame (B48); a pan or zoom hides it.
	import { LANE_HEAD_W, addPhaseWidth, firstLines, type Band, type BandFrame } from '$lib/bands';
	import { BTN_H, btnScale } from './bands-size';
	import { tick } from 'svelte';
	import { PHASE_HEAD } from '$lib/util';

	let {
		band,
		vp,
		frame,
		onaddrole,
		onsplit,
		onfirstsplit,
		onturngridon,
		onmovelane,
		onmovephase,
		onleave
	}: {
		band: Band;
		vp: { x: number; y: number; zoom: number };
		frame: BandFrame;
		onaddrole: (index: number) => void;
		onsplit: (id: string, x: number) => void;
		/** No phases yet (B67): two phases split on the column line at `x` */
		onfirstsplit: (x: number) => void;
		onturngridon: () => void;
		onmovelane: (id: string, dir: -1 | 1) => void;
		onmovephase: (id: string, dir: -1 | 1) => void;
		/** Keyboard: leave the buttons for the name they belong to */
		onleave: (toNext: boolean) => void;
	} = $props();

	const z = $derived(vp.zoom);
	const k = $derived(btnScale(z));
	const X = (x: number) => x * z + vp.x;
	const Y = (y: number) => y * z + vp.y;
	const h = $derived(Math.round(BTN_H * k));
	const w = $derived(Math.round(BTN_H * 2.2 * k));
	const pad = $derived(Math.max(2, Math.round(5 * k)));
	const font = $derived(Math.round(15 * k));

	const lanes = $derived(frame.lanes);
	const top = $derived(lanes.length ? lanes[0].y : 0);
	const bottom = $derived(lanes.length ? lanes[lanes.length - 1].y + lanes[lanes.length - 1].h : 0);
	const width = $derived(Math.max(0, ...lanes.map((l) => l.w)));
	const lastPhase = $derived(frame.phases[frame.phases.length - 1]);
	const laneIndex = $derived(band.kind === 'laneName' ? lanes.findIndex((l) => l.id === band.id) : -1);
	const phaseIndex = $derived(band.kind === 'phaseName' ? frame.phases.findIndex((p) => p.id === band.id) : -1);

	// A pill adds a role or phase and opens its name box: it must not keep focus, or its focusout
	// (when the box takes focus) would end the undo step that joins the add and the name
	function noFocus(e: MouseEvent) {
		e.preventDefault();
		(document.activeElement as HTMLElement | null)?.blur?.();
	}

	/** A move button: when the move takes its row or column to the end, the button turns off; focus goes to the other one */
	function move(e: MouseEvent, fn: () => void) {
		const btn = e.currentTarget as HTMLButtonElement;
		const bar = btn.parentElement;
		const had = document.activeElement === btn;
		fn();
		if (had) tick().then(() => btn.disabled && (bar?.querySelector('button:not(:disabled)') as HTMLElement | null)?.focus());
	}

	/** Keyboard inside a bar: Tab past the last button and Shift+Tab before the first go back to the name */
	function barKey(e: KeyboardEvent) {
		const bar = e.currentTarget as HTMLElement;
		const btns = [...bar.querySelectorAll('button:not(:disabled)')] as HTMLElement[];
		const i = btns.indexOf(document.activeElement as HTMLElement);
		if (e.key === 'Escape') {
			e.preventDefault();
			e.stopPropagation();
			onleave(false);
		} else if (e.key === 'Tab' && e.shiftKey && i === 0) {
			e.preventDefault();
			onleave(false);
		} else if (e.key === 'Tab' && !e.shiftKey && i === btns.length - 1) {
			// Back on the name without preventDefault: the browser's Tab then moves on from there
			onleave(true);
		}
	}
</script>

<div class="bands" style:--h="{h}px" style:--w="{w}px" style:--pad="{pad}px" style:--font="{font}px">
	{#if band.kind === 'roleBelow' && lanes.length}
		{@const last = lanes[lanes.length - 1]}
		<div class="ghost" style:left="{X(0)}px" style:top="{Y(bottom + 8)}px" style:width="{width * z}px" style:height="{(last.h / 2 - 16) * z}px">
			<span style:font-size="{Math.round(14 * k)}px">Click to add a role</span>
		</div>
	{:else if band.kind === 'roleAt' && lanes[band.index]}
		{@const y = Y(lanes[band.index].y)}
		{@const index = band.index}
		<div class="hline" style:left="{X(0)}px" style:top="{y - 1}px" style:width="{width * z}px"></div>
		<button
			type="button"
			class="pill ui"
			onmousedown={noFocus}
			style:left="{Math.max(4, X(LANE_HEAD_W) - w)}px"
			style:top="{y - h / 2}px"
			title="Add a role here"
			onclick={() => onaddrole(index)}>+ Role</button
		>
	{:else if band.kind === 'laneName' && laneIndex >= 0}
		<!-- Left of the name strip, touching it, so the name stays clickable and the pointer can reach them -->
		{@const lane = lanes[laneIndex]}
		{@const id = band.id}
		<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
		<div
			class="bar ui row col"
			role="group"
			aria-label="Move role"
			style:left="{X(0) + 1 - h - 2 * pad}px"
			style:top="{Y(lane.y + lane.h) - 6 * k - 2 * h - 3 * pad}px"
			onkeydown={barKey}
		>
			<button type="button" title="Move up" aria-label="Move role up" disabled={laneIndex === 0} onclick={(e) => move(e, () => onmovelane(id, -1))}>▲</button>
			<button type="button" title="Move down" aria-label="Move role down" disabled={laneIndex === lanes.length - 1} onclick={(e) => move(e, () => onmovelane(id, 1))}>▼</button>
		</div>
	{:else if band.kind === 'addPhase' && lastPhase}
		{@const x = lastPhase.x + lastPhase.w}
		<div class="ghost" style:left="{X(x + 8)}px" style:top="{Y(top - PHASE_HEAD)}px" style:width="{(addPhaseWidth(frame.grid) - 16) * z}px" style:height="{(PHASE_HEAD - 8) * z}px">
			<span style:font-size="{Math.round(14 * k)}px">Add phase</span>
		</div>
	{:else if band.kind === 'firstStrip' || band.kind === 'firstSplit'}
		<!-- B67: faint ticks show where the column lines are; on a line, it lights up through the map -->
		{#each firstLines(width) as x (x)}<div class="tick" style:left="{X(x) - 1}px" style:top="{Y(top - PHASE_HEAD) + 6 * z}px" style:height="{(PHASE_HEAD - 12) * z}px"></div>{/each}
		{#if band.kind === 'firstSplit'}
			{@const x = band.x}
			<div class="vline" style:left="{X(x) - 1}px" style:top="{Y(top - PHASE_HEAD)}px" style:height="{(bottom - top + PHASE_HEAD) * z}px"></div>
			<button
				type="button"
				class="pill ui"
				onmousedown={noFocus}
				style:left="{X(x) - w}px"
				style:top="{Math.max(4, Y(top - PHASE_HEAD / 2) - h / 2)}px"
				title="Make two phases, split on this line"
				onclick={() => onfirstsplit(x)}>✂ Phases from here</button
			>
		{/if}
	{:else if band.kind === 'firstAdd'}
		<div class="ghost tall" style:left="{X(width + 8)}px" style:top="{Y(top - PHASE_HEAD)}px" style:width="{(addPhaseWidth(true) - 16) * z}px" style:height="{(PHASE_HEAD - 8) * z}px">
			<span style:font-size="{Math.round(14 * k)}px">Add phases</span>
			<small style:font-size="{Math.max(12, Math.round(11 * k))}px">Two phases: everything so far, then these two columns</small>
		</div>
	{:else if band.kind === 'phaseHint'}
		<div class="hint ui" style:left="{X(LANE_HEAD_W) + 8}px" style:top="{Math.max(4, Y(top - PHASE_HEAD / 2) - h / 2)}px" style:height="{h}px">
			<svg class="bulb" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M6 12.5h4M6.5 14.5h3M8 1.5a4.5 4.5 0 0 0-2.6 8.2c.4.3.6.8.6 1.3v.5h4V11c0-.5.2-1 .6-1.3A4.5 4.5 0 0 0 8 1.5z" /></svg>
			<span>Please enable the Grid to add phases</span>
			<button type="button" onmousedown={noFocus} onclick={onturngridon}>Enable the Grid</button>
		</div>
	{:else if band.kind === 'split'}
		{@const id = band.id}
		{@const x = band.x}
		<div class="vline" style:left="{X(x) - 1}px" style:top="{Y(top - PHASE_HEAD)}px" style:height="{(bottom - top + PHASE_HEAD) * z}px"></div>
		<button
			type="button"
			class="pill ui"
			onmousedown={noFocus}
			style:left="{X(x) - w / 2}px"
			style:top="{Math.max(4, Y(top - PHASE_HEAD / 2) - h / 2)}px"
			title="Split the phase on this line"
			onclick={() => onsplit(id, x)}>✂ Split here</button
		>
	{:else if band.kind === 'phaseName' && phaseIndex >= 0 && frame.grid}
		{@const p = frame.phases[phaseIndex]}
		{@const id = band.id}
		<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
		<div
			class="bar ui row"
			role="group"
			aria-label="Move phase"
			style:left="{X(p.x) + 8}px"
			style:top="{Math.max(4, Y(top - PHASE_HEAD) - 2 - h - 2 * pad)}px"
			onkeydown={barKey}
		>
			<button type="button" title="Move left" aria-label="Move phase left" disabled={phaseIndex === 0} onclick={(e) => move(e, () => onmovephase(id, -1))}>◀</button>
			<button type="button" title="Move right" aria-label="Move phase right" disabled={phaseIndex === frame.phases.length - 1} onclick={(e) => move(e, () => onmovephase(id, 1))}>▶</button>
		</div>
	{/if}
</div>

<style>
	.bands {
		position: absolute;
		inset: 0;
		/* Below Svelte Flow panels (zoom controls, palette, view bar: 5): a role's buttons left of the
		   map must never cover the controls (b53 clicked Fit and pressed "Down") */
		z-index: 4;
		pointer-events: none;
		overflow: hidden;
	}
	.ui {
		pointer-events: auto;
	}
	.ghost {
		position: absolute;
		display: grid;
		place-items: center;
		border: 2px dashed var(--route);
		border-radius: 12px;
		background: color-mix(in srgb, var(--route-soft) 55%, transparent);
	}
	.ghost.tall {
		gap: 0;
		line-height: 1.15;
		align-content: center;
	}
	.ghost small {
		color: var(--route);
		line-height: 1.15;
		white-space: nowrap;
	}
	.tick {
		position: absolute;
		width: 0;
		border-left: 2px dashed color-mix(in srgb, var(--route) 45%, transparent);
		pointer-events: none;
	}
	.hint {
		position: absolute;
		display: flex;
		align-items: center;
		gap: var(--pad);
		padding: 0 var(--pad) 0 calc(var(--pad) * 2);
		border-radius: calc(var(--h) / 4);
		background: var(--surface);
		box-shadow: 0 2px 10px rgb(var(--shadow-rgb) / 0.16);
		color: var(--ink-2, var(--ink));
		font: 500 calc(var(--font) * 0.9) / 1 var(--font-display);
		white-space: nowrap;
	}
	.hint .bulb {
		flex: none;
		margin-right: calc(var(--pad) * -0.5);
		fill: none;
		stroke: currentColor;
		stroke-width: 1.5;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.hint button {
		height: calc(var(--h) - 2 * var(--pad));
		padding: 0 calc(var(--h) / 4);
		border: 1px solid var(--route);
		border-radius: calc(var(--h) / 5);
		background: var(--route);
		color: var(--on-route);
		font: 600 calc(var(--font) * 0.9) / 1 var(--font-display);
		cursor: pointer;
	}
	.ghost span {
		color: var(--route);
		font-weight: 600;
		white-space: nowrap;
	}
	.hline,
	.vline {
		position: absolute;
		background: var(--route);
	}
	.hline {
		height: 2px;
	}
	.vline {
		width: 2px;
	}
	.pill,
	.bar button {
		height: var(--h);
		min-width: var(--w);
		padding: 0 calc(var(--h) / 4);
		border: 1px solid var(--route);
		border-radius: calc(var(--h) / 4);
		background: var(--surface);
		color: var(--route);
		font: 600 var(--font) / 1 var(--font-display);
		white-space: nowrap;
		cursor: pointer;
		box-shadow: 0 2px 8px rgb(var(--shadow-rgb) / 0.18);
	}
	.pill {
		position: absolute;
		background: var(--route);
		color: var(--on-route);
	}
	.bar {
		position: absolute;
		display: flex;
		gap: var(--pad);
		padding: var(--pad);
		border-radius: calc(var(--h) / 3);
		background: color-mix(in srgb, var(--surface) 92%, transparent);
		box-shadow: 0 2px 10px rgb(var(--shadow-rgb) / 0.16);
	}
	/* B66: arrows only, square buttons; the role bar stacks ▲ over ▼ (it moves up and down), the phase bar sits side by side */
	.bar.col {
		flex-direction: column;
	}
	.bar button {
		width: var(--h);
		min-width: var(--h);
		padding: 0;
		box-shadow: none;
	}
	.bar button:hover:not(:disabled),
	.pill:hover {
		filter: brightness(0.95);
	}
	.bar button:disabled {
		opacity: 0.4;
		cursor: default;
	}
	.pill:focus-visible,
	.bar button:focus-visible {
		outline: 3px solid var(--route);
		outline-offset: 2px;
	}
</style>
