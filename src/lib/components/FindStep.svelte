<script lang="ts">
	// Find step (B14b): the box under the magnifier in the top bar. Type a step number or part of a
	// name; Enter goes to the first (or highlighted) match, the arrow keys move the highlight, Esc closes.
	import { onMount } from 'svelte';
	import { findSteps, type FindItem } from '$lib/find';

	interface Props {
		items: FindItem[];
		/** Where the box sits: under the magnifier button */
		left: number;
		top: number;
		onpick: (id: string) => void;
		onclose: () => void;
	}
	let { items, left, top, onpick, onclose }: Props = $props();

	let q = $state('');
	let active = $state(0);
	let input = $state<HTMLInputElement>();
	const hits = $derived(findSteps(items, q));

	onMount(() => input?.focus());

	function onkey(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			e.preventDefault();
			e.stopPropagation();
			onclose();
		} else if (e.key === 'Enter') {
			e.preventDefault();
			const h = hits[Math.min(active, hits.length - 1)];
			if (h) onpick(h.id);
		} else if (e.key === 'ArrowDown') {
			e.preventDefault();
			active = Math.min(active + 1, Math.max(0, hits.length - 1));
		} else if (e.key === 'ArrowUp') {
			e.preventDefault();
			active = Math.max(active - 1, 0);
		}
	}
</script>

<div class="find" role="search" style:left="{left}px" style:top="{top}px">
	<input
		bind:this={input}
		value={q}
		oninput={(e) => {
			q = e.currentTarget.value;
			active = 0;
		}}
		onkeydown={onkey}
		type="text"
		placeholder="Step number or name"
		aria-label="Find a step"
		role="combobox"
		aria-expanded={hits.length > 0}
		aria-controls="find-hits"
		aria-activedescendant={hits.length ? `find-hit-${Math.min(active, hits.length - 1)}` : undefined}
		autocomplete="off"
		spellcheck="false"
	/>
	{#if q.trim()}
		{#if hits.length}
			<ul id="find-hits" role="listbox" aria-label="Matching steps">
				{#each hits as h, i (h.id)}
					<li id="find-hit-{i}" role="option" aria-selected={i === active}>
						<button type="button" tabindex="-1" class:active={i === active} onmousedown={(e) => e.preventDefault()} onclick={() => onpick(h.id)}>
							<span class="num">{h.number ?? ''}</span>
							<span class="lbl">{h.label || 'Unnamed step'}</span>
						</button>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="none">No step matches "{q.trim()}".</p>
		{/if}
	{:else}
		<p class="none">Enter goes to the step, Esc closes.</p>
	{/if}
</div>

<style>
	.find {
		position: fixed;
		z-index: var(--z-topbar);
		width: 320px;
		padding: 8px;
		border: 1px solid var(--rule);
		border-radius: 10px;
		background: var(--panel);
		box-shadow: 0 12px 32px rgb(var(--scrim-rgb) / 0.18);
	}
	input {
		box-sizing: border-box;
		width: 100%;
		padding: 7px 10px;
		border: 1px solid var(--rule-strong);
		border-radius: 7px;
		background: var(--paper);
		color: var(--ink);
		font: inherit;
		font-size: 14px;
	}
	input:focus-visible {
		outline: 2px solid var(--route);
		outline-offset: 1px;
	}
	ul {
		max-height: 300px;
		margin: 6px 0 0;
		padding: 0;
		overflow-y: auto;
		list-style: none;
	}
	li button {
		display: flex;
		gap: 8px;
		width: 100%;
		padding: 6px 8px;
		border: 0;
		border-radius: 6px;
		background: transparent;
		color: var(--ink);
		font: inherit;
		font-size: 13px;
		text-align: left;
		cursor: pointer;
	}
	li button.active,
	li button:hover {
		background: var(--route-soft);
	}
	.num {
		flex: 0 0 30px;
		font-weight: 700;
		color: var(--ink-2);
	}
	.lbl {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.none {
		margin: 8px 4px 2px;
		font-size: 12.5px;
		color: var(--ink-2);
	}
</style>
