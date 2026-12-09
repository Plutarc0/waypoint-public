<script lang="ts">
	import type { Edge, Node } from '@xyflow/svelte';
	import { ui } from '$lib/state.svelte';
	import { colourFor } from '$lib/infographic';
	import { phaseLetter } from '$lib/util';
	import type { PhaseData, StepData } from '$lib/types';

	/** The outline (B52): phases, then the steps in flow order with their role colour and decision branches */
	let {
		nodes,
		edges,
		selectedId,
		onpick,
		onclose
	}: {
		nodes: Node[];
		edges: Edge[];
		selectedId: string | null;
		onpick: (id: string) => void;
		onclose: () => void;
	} = $props();

	let filter = $state('');

	/** "9a" after "9", before "10" */
	const order = (n: string | undefined) => {
		const m = /^(\d+)(.*)$/.exec(n ?? '');
		return m ? [Number(m[1]), m[2]] as const : [Infinity, ''] as const;
	};

	const groups = $derived.by(() => {
		const phases = nodes.filter((n) => n.type === 'phase').sort((a, b) => a.position.x - b.position.x);
		const byId = new Map(nodes.map((n) => [n.id, n]));
		const label = (n: Node | undefined) => (n?.data as StepData | undefined)?.label || 'Untitled';
		const q = filter.trim().toLowerCase();
		const all = nodes
			.filter((n) => n.type === 'step')
			.map((n) => {
				const d = n.data as StepData;
				const num = ui.numberOf[n.id];
				const lane = ui.laneOf[n.id] ?? -1;
				const branches =
					d.kind === 'decision'
						? edges
								.filter((e) => e.source === n.id)
								.map((e) => {
									const to = byId.get(e.target);
									const tn = ui.numberOf[e.target];
									const back = ui.backEdges[e.id] ? 'back to ' : '';
									return `${e.label ? `${e.label} → ` : '→ '}${back}${tn ? `${tn} ` : ''}${label(to)}`;
								})
						: [];
				return { id: n.id, num, label: label(n), colour: lane >= 0 ? colourFor(lane) : 'var(--ink-3)', branches, x: n.position.x + (n.measured?.width ?? n.width ?? 0) / 2 };
			})
			.filter((s) => !q || s.label.toLowerCase().includes(q) || (s.num ?? '').toLowerCase() === q)
			.sort((a, b) => a.x - b.x);
		// Numbered steps in number order; unnumbered ones (start, end, documents) keep their place left to right
		const numbered = all.filter((s) => s.num).sort((a, b) => {
			const [an, as] = order(a.num);
			const [bn, bs] = order(b.num);
			return an - bn || as.localeCompare(bs) || a.x - b.x;
		});
		let k = 0;
		const steps = all.map((s) => (s.num ? numbered[k++] : s));
		if (!phases.length) return [{ id: '', head: '', steps }];
		const out = phases.map((p, i) => ({ id: p.id, head: `${phaseLetter(i)}|${(p.data as PhaseData).label}`, steps: [] as typeof steps }));
		const rest: typeof steps = [];
		for (const s of steps) {
			const i = phases.findIndex((p) => s.x >= p.position.x && s.x < p.position.x + (p.width ?? 0));
			(i >= 0 ? out[i].steps : rest).push(s);
		}
		if (rest.length) out.push({ id: 'rest', head: '|Outside the phases', steps: rest });
		return q ? out.filter((g) => g.steps.length) : out;
	});
</script>

<div class="outline">
	<header>
		<h2>Outline</h2>
		<button type="button" class="hide" onclick={onclose} aria-label="Hide the outline" title="Hide the outline">›</button>
	</header>
	<input class="filter" type="search" placeholder="Filter steps" aria-label="Filter steps" bind:value={filter} />
	<div class="list">
		{#each groups as g (g.id)}
			{#if g.head}
				{@const [letter, name] = g.head.split('|')}
				<div class="ph">{#if letter}<i>{letter}</i>{/if}<span>{name}</span></div>
			{/if}
			{#each g.steps as s (s.id)}
				<button type="button" class="st" class:on={s.id === selectedId} onclick={() => onpick(s.id)}>
					<span class="n">{s.num ?? '·'}</span>
					<span class="dot" style:background={s.colour} aria-hidden="true"></span>
					<span class="t">{s.label}</span>
				</button>
				{#each s.branches as b, i (i)}<div class="sub">{b}</div>{/each}
			{/each}
		{:else}
			<p class="none">{filter.trim() ? 'No step matches.' : 'No steps yet.'}</p>
		{/each}
	</div>
</div>

<style>
	.outline {
		display: flex;
		flex-direction: column;
		height: 100%;
		padding: 14px 14px 0;
		font-size: 13px;
	}
	header {
		display: flex;
		align-items: center;
		margin-bottom: 10px;
	}
	h2 {
		flex: 1;
		margin: 0;
		font-family: var(--font-display);
		font-size: 16px;
		font-weight: 600;
	}
	.hide {
		width: 28px;
		height: 28px;
		border: 0;
		border-radius: 6px;
		background: transparent;
		color: var(--ink-2);
		font-size: 18px;
		cursor: pointer;
	}
	.hide:hover {
		background: var(--route-soft);
		color: var(--ink);
	}
	.filter {
		width: 100%;
		padding: 6px 9px;
		border: 1px solid var(--rule-strong);
		border-radius: 6px;
		background: var(--surface);
		color: var(--ink);
		font: inherit;
	}
	.list {
		flex: 1;
		overflow-y: auto;
		margin: 8px -6px 0;
		padding: 0 6px 16px;
	}
	.ph {
		display: flex;
		gap: 6px;
		align-items: center;
		margin: 10px 0 4px;
		font-weight: 700;
	}
	.ph i {
		display: grid;
		place-items: center;
		width: 20px;
		height: 20px;
		border-radius: 5px;
		background: var(--ink);
		color: var(--on-ink);
		font-size: 11px;
		font-style: normal;
	}
	.st {
		display: flex;
		gap: 8px;
		align-items: center;
		width: 100%;
		padding: 5px 6px 5px 10px;
		border: 0;
		border-radius: 7px;
		background: transparent;
		color: var(--ink);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.st:hover {
		background: var(--route-soft);
	}
	.st.on {
		background: var(--route-soft);
		color: var(--route);
		font-weight: 600;
	}
	.st:focus-visible,
	.filter:focus-visible,
	.hide:focus-visible {
		outline: 2px solid var(--route);
		outline-offset: 1px;
	}
	.n {
		flex: none;
		min-width: 20px;
		height: 20px;
		padding: 0 4px;
		border-radius: 10px;
		background: var(--ink);
		color: var(--on-ink);
		font-size: 11px;
		font-weight: 700;
		line-height: 20px;
		text-align: center;
	}
	.dot {
		flex: none;
		width: 8px;
		height: 8px;
		border-radius: 4px;
	}
	.t {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.sub {
		padding: 1px 0 3px 46px;
		color: var(--ink-3);
		font-size: 12px;
	}
	.none {
		color: var(--ink-3);
		font-size: 12.5px;
	}
</style>
