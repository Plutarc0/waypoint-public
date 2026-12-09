<script lang="ts">
	import { onMount } from 'svelte';
	import { cardSummary as summary, type PhaseCard } from '$lib/overview';

	interface Props {
		title: string;
		cards: PhaseCard[];
		onopen: (phaseId: string) => void;
		onaddphases: () => void;
		onclose: () => void;
	}
	let { title, cards, onopen, onaddphases, onclose }: Props = $props();

	const MAX_ITEMS = 7;
	const phaseCards = $derived(cards.filter((c) => c.id));
	let root = $state<HTMLElement>();

	onMount(() => root?.querySelector<HTMLElement>('.card, .empty button')?.focus());

</script>

<section class="overview nokey" aria-label="Phase overview" bind:this={root}>
	<header>
		<h2>{title}</h2>
		<p>{phaseCards.length ? 'The whole process, phase by phase. Click a phase to see its steps.' : ''}</p>
	</header>

	{#if !phaseCards.length}
		<div class="empty">
			<h3>Split this process into phases</h3>
			<p>Phases group the steps into stages, such as Submission, Assessment and Decision. Waypoint adds three to start with; drag the lines between phases on the map to adjust them, and double-click a name to rename it.</p>
			<div class="row">
				<button type="button" class="primary" onclick={onaddphases}>Add phases</button>
				<button type="button" class="ghost" onclick={onclose}>Back to the map</button>
			</div>
		</div>
	{:else}
		<ol class="track">
			{#each cards as c, i (c.id ?? 'none')}
				<li class:loose={!c.id}>
					{#if c.id}
						<button type="button" class="card" onclick={() => onopen(c.id!)}>
							<span class="top">
								<span class="letter">{c.letter}</span>
								<span class="name">{c.label}</span>
							</span>
							<span class="sum">{summary(c)}</span>
							{#if c.items.length}
								<span class="items">
									{#each c.items.slice(0, MAX_ITEMS) as it, j (j)}
										<span class="item k-{it.kind}">
											<span class="num">{it.number ?? ''}</span>
											<span class="lbl">{it.label}</span>
										</span>
									{/each}
									{#if c.items.length > MAX_ITEMS}<span class="more">and {c.items.length - MAX_ITEMS} more</span>{/if}
								</span>
							{:else}
								<span class="none">No steps in this phase yet</span>
							{/if}
							{#if c.lanes.length}
								<span class="lanes">
									{#each c.lanes as l (l.id)}<span class="lane"><span class="dot" style:background={l.colour}></span>{l.label}</span>{/each}
								</span>
							{/if}
						</button>
					{:else}
						<div class="card loose-card">
							<span class="name">Not in a phase</span>
							<span class="sum">{summary(c)}. Drag them into a phase on the map, or widen a phase.</span>
						</div>
					{/if}
					{#if i < cards.length - 1 && c.id}
						<svg class="arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6" /></svg>
					{/if}
				</li>
			{/each}
		</ol>
	{/if}
</section>

<style>
	.overview {
		position: absolute;
		inset: 0;
		z-index: var(--zc-view);
		display: flex;
		flex-direction: column;
		padding: 76px 32px 28px;
		overflow: auto;
		background: var(--paper);
		color: var(--ink);
	}
	header {
		max-width: 80ch;
		margin-bottom: 22px;
	}
	h2 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 26px;
		line-height: 1.2;
	}
	header p {
		margin: 6px 0 0;
		color: var(--ink-2);
		font-size: 14.5px;
	}
	.track {
		display: flex;
		align-items: stretch;
		gap: 0;
		margin: 0;
		padding: 4px 4px 16px;
		list-style: none;
		overflow-x: auto;
	}
	.track li {
		display: flex;
		align-items: center;
		flex: none;
	}
	.card {
		display: flex;
		flex-direction: column;
		gap: 10px;
		width: 280px;
		min-height: 300px;
		height: 100%;
		padding: 18px 18px 16px;
		background: var(--surface);
		color: inherit;
		border: 1.5px solid var(--rule-strong);
		border-radius: 16px;
		font: inherit;
		text-align: left;
		cursor: pointer;
		transition: border-color 0.15s ease, transform 0.15s ease;
	}
	.card:hover {
		border-color: var(--route);
		transform: translateY(-2px);
	}
	.card:focus-visible {
		outline: 3px solid var(--route);
		outline-offset: 3px;
	}
	.top {
		display: flex;
		align-items: center;
		gap: 12px;
	}
	.letter {
		display: grid;
		place-items: center;
		flex: none;
		width: 40px;
		height: 40px;
		border-radius: 50%;
		background: var(--ink);
		color: var(--on-ink);
		font-weight: 800;
		font-size: 18px;
	}
	.name {
		font-family: var(--font-display);
		font-size: 19px;
		font-weight: 700;
		line-height: 1.2;
	}
	.sum {
		font-size: 13px;
		color: var(--ink-2);
	}
	.items {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding-top: 10px;
		border-top: 1px solid var(--rule);
		flex: 1;
	}
	.item {
		display: grid;
		grid-template-columns: 30px 1fr;
		align-items: baseline;
		gap: 6px;
		font-size: 13.5px;
		line-height: 1.3;
	}
	.num {
		font-weight: 800;
		color: var(--route);
		text-align: right;
	}
	.item.k-decision .lbl {
		font-style: italic;
	}
	.item.k-start .lbl,
	.item.k-end .lbl {
		font-weight: 700;
	}
	.item.k-document .lbl {
		color: var(--ink-2);
	}
	.more,
	.none {
		font-size: 12.5px;
		color: var(--ink-3);
		padding-left: 30px;
	}
	.none {
		padding: 10px 0 0;
		border-top: 1px solid var(--rule);
		flex: 1;
	}
	.lanes {
		display: flex;
		flex-wrap: wrap;
		gap: 6px 12px;
		font-size: 12px;
		color: var(--ink-2);
	}
	.lane {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.dot {
		width: 9px;
		height: 9px;
		border-radius: 50%;
	}
	.arrow {
		flex: none;
		width: 30px;
		height: 30px;
		margin: 0 6px;
		fill: none;
		stroke: var(--ink-3);
		stroke-width: 2;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.loose {
		margin-left: 24px;
	}
	.loose-card {
		cursor: default;
		border-style: dashed;
		min-height: 0;
		height: auto;
	}
	.loose-card:hover {
		border-color: var(--rule-strong);
		transform: none;
	}
	.empty {
		max-width: 560px;
		padding: 24px;
		background: var(--surface);
		border: 1.5px dashed var(--rule-strong);
		border-radius: 16px;
	}
	.empty h3 {
		margin: 0 0 8px;
		font-family: var(--font-display);
		font-size: 19px;
	}
	.empty p {
		margin: 0 0 16px;
		color: var(--ink-2);
		line-height: 1.5;
	}
	.row {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
	}

	/* Infographic dark background */
	:global(.canvas.ig) .overview {
		background: var(--ig-bg);
		color: var(--ig-text);
	}
	:global(.canvas.ig) .card,
	:global(.canvas.ig) .empty {
		background: var(--ig-surface);
		border-color: color-mix(in srgb, var(--ig-text2) 35%, transparent);
	}
	:global(.canvas.ig) .card:hover {
		border-color: var(--ig-text2);
	}
	:global(.canvas.ig) header p,
	:global(.canvas.ig) .sum,
	:global(.canvas.ig) .lanes,
	:global(.canvas.ig) .empty p,
	:global(.canvas.ig) .item.k-document .lbl {
		color: var(--ig-text2);
	}
	:global(.canvas.ig) .letter {
		background: var(--ig-text);
		color: var(--ig-bg);
	}
	:global(.canvas.ig) .num {
		color: var(--ig-text);
	}
	:global(.canvas.ig) .items,
	:global(.canvas.ig) .none {
		border-color: color-mix(in srgb, var(--ig-text2) 25%, transparent);
	}
	@media (prefers-reduced-motion: reduce) {
		.card {
			transition: none;
		}
		.card:hover {
			transform: none;
		}
	}
</style>
