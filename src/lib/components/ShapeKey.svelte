<script lang="ts">
	import { Panel, type Edge, type Node } from '@xyflow/svelte';
	import KindIcon from './KindIcon.svelte';
	import { keyItems } from '$lib/legend';
	import { ui } from '$lib/state.svelte';

	/** The canvas key: the same items as the export's shape key (legend.ts), in the notation on screen */
	let { nodes, edges }: { nodes: Node[]; edges: Edge[] } = $props();

	const items = $derived(keyItems(nodes, edges, ui.notation, ui.numberOf));
</script>

<Panel position="bottom-left" class="shape-key-panel">
	<section class="shape-key" aria-label="Key">
		<h2>Key</h2>
		{#if items.length}
			<ul>
				{#each items as it (it.id)}
					<li>
						{#if it.kind}
							<KindIcon kind={it.kind} notation={ui.notation} gateway={it.gateway} />
						{:else if it.id === 'dashed'}
							<svg viewBox="0 0 32 24" width="32" height="24" aria-hidden="true" class="line"><path d="M3 12 H23" /><path d="M21 7.5 L29 12 L21 16.5 Z" class="head" /></svg>
						{:else if it.id === 'loopback'}
							<svg viewBox="0 0 32 24" width="32" height="24" aria-hidden="true" class="line loop"><circle cx="6" cy="12" r="3.2" /><path d="M12 12 H22" /><path d="M21 7.5 L29 12 L21 16.5 Z" class="head" /></svg>
						{:else if it.id === 'default'}
							<svg viewBox="0 0 32 24" width="32" height="24" aria-hidden="true" class="line solid"><path d="M3 12 H23" /><path d="M5 17 L11 7" /><path d="M21 7.5 L29 12 L21 16.5 Z" class="head" /></svg>
						{:else}
							<span class="badge" aria-hidden="true">9a</span>
						{/if}
						<span>{it.label}</span>
					</li>
				{/each}
			</ul>
		{:else}
			<p>Only steps and solid arrows so far: nothing to explain.</p>
		{/if}
		<!-- How to move round the map (B48) and select several steps (B53) -->
		<p class="how-move">Scroll or two fingers: move. Pinch or Ctrl + scroll: zoom. Space + drag or middle drag: move. Drag: select several.</p>
	</section>
</Panel>

<style>
	/* Beside the zoom buttons */
	:global(.svelte-flow__panel.shape-key-panel) {
		margin-left: 58px;
	}
	.shape-key {
		max-width: 300px;
		padding: 10px 12px;
		background: var(--surface);
		border: 1px solid var(--rule-strong);
		border-radius: 10px;
		box-shadow: 0 6px 18px rgb(var(--scrim-rgb) / 0.12);
		color: var(--ink);
		font-size: 12.5px;
	}
	h2 {
		margin: 0 0 6px;
		font-size: 12px;
		font-weight: 600;
		color: var(--ink-2);
	}
	ul {
		display: flex;
		flex-direction: column;
		gap: 4px;
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		display: flex;
		align-items: center;
		gap: 8px;
		line-height: 1.3;
	}
	p {
		margin: 0;
		color: var(--ink-2);
	}
	.how-move {
		margin-top: 8px;
		padding-top: 6px;
		border-top: 1px solid var(--rule);
		font-size: 12px;
	}
	.line {
		flex: none;
	}
	.line path {
		fill: none;
		stroke: var(--ink);
		stroke-width: 1.8;
		stroke-dasharray: 4 3;
	}
	.line .head {
		fill: var(--ink);
		stroke: none;
	}
	.solid path {
		stroke-dasharray: none;
	}
	.loop path:not(.head) {
		stroke-width: 2;
		stroke-linecap: round;
		stroke-dasharray: 0.5 6;
	}
	.loop circle {
		fill: none;
		stroke: var(--ink);
		stroke-width: 1.6;
	}
	.badge {
		display: grid;
		place-items: center;
		flex: none;
		width: 22px;
		height: 22px;
		margin: 0 5px;
		border-radius: 50%;
		background: var(--route);
		color: var(--on-route);
		font-size: 9.5px;
		font-weight: 800;
	}
</style>
