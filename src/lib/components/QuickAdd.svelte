<script lang="ts">
	import { onMount } from 'svelte';
	import { KINDS, KIND_ORDER } from '$lib/kinds';
	import { ui } from '$lib/state.svelte';
	import KindIcon from './KindIcon.svelte';
	import type { StepKind } from '$lib/types';

	interface Props {
		/** Position inside the canvas, in screen pixels */
		x: number;
		y: number;
		onpick: (kind: StepKind) => void;
		onclose: () => void;
	}
	let { x, y, onpick, onclose }: Props = $props();

	let root = $state<HTMLElement>();
	// Steps first: it is by far the most common choice
	const ORDER: StepKind[] = ['task', 'decision', 'end', 'subprocess', 'document', 'start'];
	const kinds = ORDER.filter((k) => KIND_ORDER.includes(k));

	onMount(() => {
		root?.querySelector<HTMLElement>('button')?.focus();
	});

	function onWindowPointer(e: PointerEvent) {
		if (root && !root.contains(e.target as Node)) onclose();
	}
	function onkeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			e.stopPropagation();
			onclose();
		} else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			const items = [...(root?.querySelectorAll<HTMLElement>('button') ?? [])];
			const i = items.indexOf(document.activeElement as HTMLElement);
			items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
		}
	}
</script>

<svelte:window onpointerdown={onWindowPointer} />

<div class="quick" role="menu" aria-label="Add a connected shape" tabindex="-1" style:left="{x}px" style:top="{y}px" bind:this={root} {onkeydown}>
	<p>Add here</p>
	{#each kinds as k (k)}
		<button type="button" role="menuitem" onclick={() => onpick(k)}>
			<KindIcon kind={k} notation={ui.notation === 'infographic' ? 'simple' : ui.notation} />
			<span>{ui.notation === 'bpmn' ? KINDS[k].bpmn : KINDS[k].name}</span>
		</button>
	{/each}
</div>

<style>
	.quick {
		position: absolute;
		z-index: var(--zc-popover);
		width: 190px;
		padding: 6px;
		transform: translate(8px, 8px);
		background: var(--surface);
		color: var(--ink);
		border: 1px solid var(--rule-strong);
		border-radius: 10px;
		box-shadow: 0 12px 30px rgb(var(--shadow-rgb) / 0.2);
		font-size: 13px;
		animation: pop 0.12s ease-out;
	}
	p {
		margin: 2px 8px 4px;
		font-size: 12px;
		color: var(--ink-2);
	}
	button {
		display: flex;
		align-items: center;
		gap: 10px;
		width: 100%;
		padding: 6px 8px;
		border: 0;
		border-radius: 6px;
		background: transparent;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	button:hover,
	button:focus-visible {
		background: var(--route-soft);
		outline: none;
	}
	@keyframes pop {
		from {
			opacity: 0;
			transform: translate(8px, 4px);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.quick {
			animation: none;
		}
	}
</style>
