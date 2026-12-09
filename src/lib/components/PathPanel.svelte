<script lang="ts">
	import type { PathResult } from '$lib/paths';
	import type { SavedPath } from '$lib/types';

	interface Props {
		result: PathResult;
		totalSteps: number;
		saved: SavedPath[];
		activeId: string | null;
		suggestedName: string;
		onchoose: (decisionId: string, edgeId: string) => void;
		onselect: (pathId: string) => void;
		onsave: (name: string) => void;
		ondelete: (pathId: string) => void;
		onexport: () => void;
		onclose: () => void;
	}
	let { result, totalSteps, saved, activeId, suggestedName, onchoose, onselect, onsave, ondelete, onexport, onclose }: Props = $props();

	let naming = $state(false);
	let name = $state('');
	const firstOpen = $derived(result.decisions.find((d) => !d.chosen)?.id);

	function startSave() {
		name = suggestedName;
		naming = true;
	}
	function save() {
		const n = name.trim();
		if (!n) return;
		onsave(n);
		naming = false;
	}
</script>

<div class="path-panel" role="region" aria-label="Path view">
	<div class="head">
		<div>
			<h2>Path view</h2>
			<p>
				{result.stepCount} of {totalSteps} steps on this path{result.complete ? '' : '. Choose an answer below to continue'}
			</p>
		</div>
		<button type="button" class="close" onclick={onclose} aria-label="Leave path view" title="Leave path view">
			<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 4 L12 12 M12 4 L4 12" /></svg>
		</button>
	</div>

	{#if saved.length}
		<label class="saved">
			<span>Saved paths</span>
			<select value={activeId ?? ''} onchange={(e) => e.currentTarget.value && onselect(e.currentTarget.value)}>
				<option value="">{activeId ? '' : 'Unsaved path'}</option>
				{#each saved as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
			</select>
			{#if activeId}
				<button type="button" class="link danger" onclick={() => ondelete(activeId!)}>Delete</button>
			{/if}
		</label>
	{/if}

	{#if result.decisions.length}
		<ol class="decisions">
			{#each result.decisions as d (d.id)}
				<li class:open={d.id === firstOpen}>
					<span class="q">{d.label}</span>
					<span class="opts" role="radiogroup" aria-label={d.label}>
						{#each d.options as o (o.edgeId)}
							<button type="button" role="radio" aria-checked={d.chosen === o.edgeId} class:on={d.chosen === o.edgeId} onclick={() => onchoose(d.id, o.edgeId)}>{o.label}</button>
						{/each}
					</span>
				</li>
			{/each}
		</ol>
	{:else}
		<p class="hint">This map has no decisions, so there is only one route.</p>
	{/if}

	<div class="foot">
		{#if naming}
			<form class="name" onsubmit={(e) => { e.preventDefault(); save(); }}>
				<!-- svelte-ignore a11y_autofocus -->
				<input bind:value={name} aria-label="Path name" autofocus onkeydown={(e) => e.key === 'Escape' && (e.stopPropagation(), (naming = false))} />
				<button type="submit" class="primary">Save</button>
				<button type="button" class="ghost" onclick={() => (naming = false)}>Cancel</button>
			</form>
		{:else}
			<button type="button" class="ghost" onclick={startSave} disabled={!result.decisions.length}>Save path…</button>
			<button type="button" class="ghost" onclick={onexport}>Export this path…</button>
		{/if}
	</div>
</div>

<style>
	.path-panel {
		width: min(560px, calc(100vw - 32px));
		max-height: min(56vh, 520px);
		overflow-y: auto;
		padding: 14px 16px;
		background: var(--surface);
		color: var(--ink);
		border: 1px solid var(--rule-strong);
		border-radius: 12px;
		box-shadow: 0 12px 32px rgb(var(--shadow-rgb) / 0.18);
		font-size: 13.5px;
	}
	.head {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: 12px;
	}
	h2 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 17px;
	}
	.head p {
		margin: 2px 0 0;
		color: var(--ink-2);
		font-size: 12.5px;
	}
	.close {
		display: grid;
		place-items: center;
		width: 28px;
		height: 28px;
		border: 0;
		border-radius: 6px;
		background: transparent;
		color: var(--ink-2);
		cursor: pointer;
	}
	.close:hover {
		background: var(--route-soft);
	}
	.close path {
		stroke: currentColor;
		stroke-width: 1.8;
		stroke-linecap: round;
	}
	.saved {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-top: 12px;
		font-size: 12.5px;
		color: var(--ink-2);
	}
	.saved select {
		flex: 1;
		min-width: 0;
		padding: 5px 8px;
		border: 1px solid var(--rule-strong);
		border-radius: 6px;
		background: var(--surface);
		color: var(--ink);
		font: inherit;
	}
	.decisions {
		margin: 12px 0 0;
		padding: 0;
		list-style: none;
		counter-reset: q;
	}
	.decisions li {
		padding: 10px 0;
		border-top: 1px solid var(--rule);
	}
	.q {
		display: block;
		margin-bottom: 6px;
		font-weight: 700;
	}
	.decisions li.open .q::after {
		content: ' Choose one';
		color: var(--signal-ink-2);
		font-weight: 600;
		font-size: 12px;
	}
	.opts {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.opts button {
		padding: 5px 12px;
		border: 1px solid var(--rule-strong);
		border-radius: 999px;
		background: var(--surface);
		color: inherit;
		font: inherit;
		font-size: 13px;
		cursor: pointer;
	}
	.opts button:hover {
		border-color: var(--route);
	}
	.opts button.on {
		border-color: var(--route);
		background: var(--route);
		color: var(--on-route);
		font-weight: 600;
	}
	.hint {
		margin: 10px 0 0;
		color: var(--ink-2);
	}
	.foot {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 12px;
		padding-top: 12px;
		border-top: 1px solid var(--rule);
	}
	.name {
		display: flex;
		gap: 6px;
		width: 100%;
	}
	.name input {
		flex: 1;
		min-width: 0;
		padding: 6px 9px;
		border: 1px solid var(--rule-strong);
		border-radius: 6px;
		font: inherit;
	}
	.link {
		padding: 0;
		border: 0;
		background: none;
		font: inherit;
		font-weight: 600;
		cursor: pointer;
	}
	.link.danger {
		color: var(--alert-ink);
	}
	button:focus-visible,
	select:focus-visible,
	input:focus-visible {
		outline: 2px solid var(--route);
		outline-offset: 1px;
	}
	button:disabled {
		opacity: 0.5;
		cursor: default;
	}
</style>
