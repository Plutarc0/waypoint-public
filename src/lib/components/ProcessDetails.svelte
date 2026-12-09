<script lang="ts">
	import { STATUS_LABEL } from '$lib/util';
	import type { ProcessMeta, ProcessStatus } from '$lib/types';

	/** Process details (B52, J A): a pop-over from the map's title in the top bar */
	let {
		meta,
		left,
		top,
		stepCount,
		laneCount,
		usedIn,
		onmeta,
		onopenparent,
		onclose
	}: {
		meta: ProcessMeta;
		left: number;
		top: number;
		stepCount: number;
		laneCount: number;
		usedIn: { id: string; title: string }[];
		onmeta: (patch: Partial<ProcessMeta>) => void;
		onopenparent: (id: string) => void;
		onclose: () => void;
	} = $props();

	const STATUSES: ProcessStatus[] = ['draft', 'review', 'published'];
	const focusMe = (el: HTMLElement) => {
		requestAnimationFrame(() => el.focus());
	};
</script>

<svelte:window
	onpointerdown={(e) => {
		const t = e.target as Element;
		if (!t.closest?.('.proc, .proc-btn')) onclose();
	}}
/>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div
	class="proc"
	role="dialog"
	aria-label="Process details"
	tabindex="-1"
	style:left="{left}px"
	style:top="{top}px"
	onkeydown={(e) => {
		if (e.key === 'Escape') {
			e.stopPropagation();
			onclose();
		}
	}}
>
	<h2>Process details</h2>
	<p class="sum">{stepCount} {stepCount === 1 ? 'step' : 'steps'} across {laneCount} {laneCount === 1 ? 'lane' : 'lanes'}, version {meta.version}</p>
	{#if usedIn.length}
		<div class="field">
			<span>Used in</span>
			<ul>
				{#each usedIn as u (u.id)}
					<li><button type="button" class="link" onclick={() => onopenparent(u.id)}>{u.title}</button></li>
				{/each}
			</ul>
		</div>
	{/if}
	<label class="field">
		<span>Process owner</span>
		<input value={meta.owner} placeholder="Who is accountable for this process" oninput={(e) => onmeta({ owner: e.currentTarget.value })} use:focusMe />
	</label>
	<label class="field">
		<span>Status</span>
		<select value={meta.status} onchange={(e) => onmeta({ status: e.currentTarget.value as ProcessStatus })}>
			{#each STATUSES as s (s)}<option value={s}>{STATUS_LABEL[s]}</option>{/each}
		</select>
	</label>
	<label class="field">
		<span>Version</span>
		<input
			type="number"
			min="1"
			step="1"
			value={meta.version}
			onchange={(e) => {
				const v = Math.max(1, Math.round(Number(e.currentTarget.value) || 1));
				e.currentTarget.value = String(v);
				onmeta({ version: v });
			}}
		/>
	</label>
	<label class="field">
		<span>Purpose</span>
		<textarea rows="4" value={meta.description} placeholder="What this process achieves and when it applies" oninput={(e) => onmeta({ description: e.currentTarget.value })}></textarea>
	</label>
</div>

<style>
	.proc {
		position: fixed;
		z-index: var(--z-topbar);
		width: 320px;
		padding: 14px;
		background: var(--surface);
		color: var(--ink);
		border: 1px solid var(--rule-strong);
		border-radius: 10px;
		box-shadow: 0 12px 32px rgb(var(--shadow-rgb) / 0.18);
		font-size: 13px;
	}
	h2 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 16px;
		font-weight: 600;
	}
	.sum {
		margin: 2px 0 12px;
		font-size: 12px;
		color: var(--ink-2);
	}
	.field {
		display: flex;
		flex-direction: column;
		gap: 4px;
		margin-bottom: 10px;
	}
	.field > span {
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-2);
	}
	input,
	select,
	textarea {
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
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.link {
		padding: 2px 0;
		border: 0;
		background: none;
		color: var(--route);
		font: inherit;
		font-weight: 600;
		text-align: left;
		cursor: pointer;
	}
	input:focus-visible,
	select:focus-visible,
	textarea:focus-visible,
	button:focus-visible {
		outline: 2px solid var(--route);
		outline-offset: 1px;
	}
</style>
