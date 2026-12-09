<script lang="ts">
	import { useSvelteFlow } from '@xyflow/svelte';
	import { ui, actions } from '$lib/state.svelte';
	import { isCut, shownName, stepNameLines } from '$lib/export/arrows';
	import type { StepData } from '$lib/types';

	/** The details editor on the card (B52): description, then chips for the rest */
	let { id, data }: { id: string; data: StepData } = $props();

	const { updateNodeData, getViewport, setViewport } = useSvelteFlow();

	/** On opening, pan the map so the whole editor shows when it would stick out of the canvas (look pass, 1,280 x 800) */
	function intoView(el: HTMLElement) {
		const raf = requestAnimationFrame(() => {
			const flow = el.closest('.svelte-flow')?.getBoundingClientRect();
			if (!flow) return;
			const r = el.getBoundingClientRect();
			const M = 12;
			let dx = 0;
			let dy = 0;
			if (r.right > flow.right - M) dx = flow.right - M - r.right;
			if (r.left + dx < flow.left + M) dx = flow.left + M - r.left;
			if (r.bottom > flow.bottom - M) dy = Math.max(flow.bottom - M - r.bottom, flow.top + 120 - r.top);
			if (dy > 0) dy = 0;
			if (!dx && !dy) return;
			const vp = getViewport();
			setViewport({ x: vp.x + dx, y: vp.y + dy, zoom: vp.zoom }, { duration: 200 });
		});
		return { destroy: () => cancelAnimationFrame(raf) };
	}
	type Key = 'duration' | 'system' | 'link' | 'linkedMapId' | 'shortLabel';
	let open = $state<Key | null>(null);

	const work = $derived(data.kind === 'task' || data.kind === 'subprocess');
	const chips = $derived(
		[
			work && { key: 'duration' as const, name: 'Time', hint: 'e.g. 2 hours' },
			work && { key: 'system' as const, name: 'System', hint: 'e.g. SAP, ServiceNow' },
			{ key: 'link' as const, name: 'Document', hint: 'Paste a link to the document' },
			data.kind === 'subprocess' && { key: 'linkedMapId' as const, name: 'Linked map', hint: '' },
			{ key: 'shortLabel' as const, name: 'Short name', hint: data.label || 'Shown in the infographic' }
		].filter((c) => !!c)
	);
	const mapTitle = (mid: string | undefined) => ui.mapChoices.find((m) => m.id === mid)?.title ?? 'A map not in this folder';
	const shown = (k: Key) => (k === 'linkedMapId' ? (data.linkedMapId ? mapTitle(data.linkedMapId) : '') : (data[k] ?? '').trim());
	const drawn = $derived(stepNameLines(data));
	const cut = $derived(isCut(drawn, shownName(data)));
	const safeLink = $derived(data.link && /^https?:\/\//i.test(data.link) ? data.link : null);

	function close() {
		ui.detailsId = null;
		(document.querySelector(`.svelte-flow__node[data-id="${CSS.escape(id)}"]`) as HTMLElement | null)?.focus();
	}
	const focusMe = (el: HTMLElement) => {
		requestAnimationFrame(() => el.focus());
	};
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
	class="details nodrag nopan nowheel"
	use:intoView
	role="dialog"
	aria-label="Step details"
	tabindex="-1"
	onkeydown={(e) => {
		if (e.key !== 'Escape') return;
		e.stopPropagation();
		if (open) open = null;
		else close();
	}}
>
	<textarea
		rows="4"
		aria-label="Description"
		value={data.description ?? ''}
		placeholder="What happens here, and anything people often get wrong"
		oninput={(e) => updateNodeData(id, { description: e.currentTarget.value })}
		use:focusMe
	></textarea>
	<small class="note desc-hint">One point per line; start a line with "- " for a bullet.</small>
	<div class="chips">
		{#each chips as c (c.key)}
			{@const v = shown(c.key)}
			<button type="button" class="chip" class:add={!v} class:on={open === c.key} aria-expanded={open === c.key} onclick={() => (open = open === c.key ? null : c.key)}>
				{#if v}{c.name} <b>{v}</b>{:else}+ {c.name}{/if}
			</button>
		{/each}
	</div>
	{#if open}
		{@const c = chips.find((x) => x.key === open)}
		{#if c}
			<label class="field">
				<span>{c.name}</span>
				{#if c.key === 'linkedMapId'}
					<select value={data.linkedMapId ?? ''} onchange={(e) => updateNodeData(id, { linkedMapId: e.currentTarget.value || undefined })} use:focusMe>
						<option value="">Not linked yet</option>
						{#each ui.mapChoices as m (m.id)}<option value={m.id}>{m.title}</option>{/each}
					</select>
				{:else}
					<input
						type={c.key === 'link' ? 'url' : 'text'}
						value={data[c.key] ?? ''}
						placeholder={c.hint}
						oninput={(e) => updateNodeData(id, { [c.key]: c.key === 'shortLabel' ? e.currentTarget.value || undefined : e.currentTarget.value })}
						onkeydown={(e) => {
							if (e.key === 'Enter') open = null;
						}}
						use:focusMe
					/>
				{/if}
			</label>
		{/if}
	{/if}
	{#if cut}
		<small class="note warn">Cut short in the infographic as "{drawn.join(' ')}". {data.shortLabel?.trim() ? 'Shorten the short name.' : 'Add a short name; the full name stays in tooltips and details.'}</small>
	{/if}
	<div class="foot">
		{#if safeLink}<a href={safeLink} target="_blank" rel="noopener noreferrer">Open document</a>{/if}
		{#if data.kind === 'subprocess' && data.linkedMapId}<button type="button" class="link" onclick={() => actions.openLinked(data.linkedMapId!)}>Open linked process</button>{/if}
		<span class="sp"></span>
		<button type="button" class="done" onclick={close}>Done</button>
	</div>
</div>

<style>
	.details {
		width: 320px;
		padding: 10px;
		background: var(--surface);
		color: var(--ink);
		border: 1px solid var(--rule-strong);
		border-radius: 10px;
		box-shadow: 0 8px 24px rgb(var(--shadow-rgb) / 0.16);
		font-family: var(--font-ui);
		font-size: 13px;
		text-align: left;
	}
	textarea,
	input,
	select {
		width: 100%;
		padding: 6px 8px;
		border: 1px solid var(--rule-strong);
		border-radius: 6px;
		background: var(--surface);
		color: var(--ink);
		font: inherit;
	}
	textarea {
		resize: vertical;
		line-height: 1.45;
	}
	.note {
		display: block;
		margin: 3px 0 0;
		font-size: 11.5px;
		color: var(--ink-3);
	}
	.note.warn {
		margin-top: 6px;
		color: var(--ink-2);
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin-top: 8px;
	}
	.chip {
		max-width: 100%;
		overflow: hidden;
		padding: 4px 9px;
		border: 1px solid var(--rule);
		border-radius: 12px;
		background: var(--panel);
		color: var(--ink-2);
		font: inherit;
		font-size: 12px;
		text-overflow: ellipsis;
		white-space: nowrap;
		cursor: pointer;
	}
	.chip b {
		color: var(--ink);
		font-weight: 600;
	}
	.chip.add {
		border-style: dashed;
		color: var(--route);
	}
	.chip.on {
		border-color: var(--route);
	}
	.field {
		display: flex;
		flex-direction: column;
		gap: 4px;
		margin-top: 8px;
	}
	.field > span {
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-2);
	}
	.foot {
		display: flex;
		align-items: center;
		gap: 10px;
		margin-top: 10px;
	}
	.sp {
		flex: 1;
	}
	.foot a,
	.link {
		padding: 0;
		border: 0;
		background: none;
		color: var(--route);
		font: inherit;
		font-weight: 600;
		cursor: pointer;
	}
	.done {
		padding: 5px 12px;
		border: 1px solid var(--rule-strong);
		border-radius: 6px;
		background: var(--surface);
		color: var(--ink);
		font: inherit;
		font-weight: 600;
		cursor: pointer;
	}
	textarea:focus-visible,
	input:focus-visible,
	select:focus-visible,
	button:focus-visible,
	a:focus-visible {
		outline: 2px solid var(--route);
		outline-offset: 1px;
	}
</style>
