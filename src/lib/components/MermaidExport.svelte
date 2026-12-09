<script lang="ts">
	import { onMount } from 'svelte';
	import type { Edge, Node } from '@xyflow/svelte';
	import { toMermaid } from '$lib/export/mermaid';
	import { download, errorText, slug } from '$lib/util';
	import type { ProcessMeta } from '$lib/types';

	interface Props {
		meta: ProcessMeta;
		nodes: Node[];
		edges: Edge[];
		onclose: () => void;
		ontoast: (message: string) => void;
	}
	let { meta, nodes, edges, onclose, ontoast }: Props = $props();

	let direction = $state<'LR' | 'TB'>('LR');
	let lanes = $state(true);
	let colours = $state(true);
	let dialogEl = $state<HTMLElement>();

	/** The one text both buttons give */
	const code = $derived(toMermaid(meta, nodes, edges, { direction, lanes, colours }));
	const lines = $derived(code.trimEnd().split('\n'));
	const name = $derived(`${slug(meta.title)}.mmd`);

	onMount(() => {
		dialogEl?.querySelector<HTMLElement>('button')?.focus();
	});

	async function copy() {
		try {
			await navigator.clipboard.writeText(code);
			ontoast('Mermaid code copied. Paste it into your page.');
		} catch (err) {
			ontoast(`That did not work: ${errorText(err)}`);
		}
	}

	function save() {
		download(name, code, 'text/plain');
		ontoast(`${name} downloaded.`);
	}

	function onkey(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			e.stopPropagation();
			onclose();
		}
	}
</script>

<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
<div class="backdrop" onclick={(e) => e.target === e.currentTarget && onclose()} onkeydown={onkey}>
	<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="mmd-export-title" bind:this={dialogEl}>
		<header>
			<h2 id="mmd-export-title">Mermaid</h2>
			<button type="button" class="close" onclick={onclose} aria-label="Close">
				<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 4 L12 12 M12 4 L4 12" /></svg>
			</button>
		</header>

		<div class="body">
			<pre class="code" aria-label="Mermaid code">{#each lines as l, i (i)}<span class="ln" class:c={/^\s*%%/.test(l)}>{l}</span>{/each}</pre>

			<div class="side">
				<div class="row">
					<span class="lbl" id="mmd-dir">Direction</span>
					<div class="segmented" role="radiogroup" aria-labelledby="mmd-dir">
						<button type="button" role="radio" aria-checked={direction === 'LR'} class:on={direction === 'LR'} onclick={() => (direction = 'LR')}>Left to right</button>
						<button type="button" role="radio" aria-checked={direction === 'TB'} class:on={direction === 'TB'} onclick={() => (direction = 'TB')}>Top to bottom</button>
					</div>
				</div>
				<div class="row">
					<span class="lbl">Show</span>
					<label class="check"><input type="checkbox" bind:checked={lanes} /> Lanes</label>
					<label class="check"><input type="checkbox" bind:checked={colours} /> Colours</label>
				</div>
				<div class="foot">
					<div class="pair">
						<button type="button" class="ghost" onclick={copy}>Copy code</button>
						<button type="button" class="primary" onclick={save}>Save .mmd</button>
					</div>
				</div>
			</div>
		</div>
	</div>
</div>

<style>
	.backdrop {
		position: fixed;
		inset: 0;
		z-index: var(--z-dialog);
		display: grid;
		place-items: center;
		padding: 24px;
		background: rgb(var(--scrim-rgb) / 0.55);
	}
	.dialog {
		display: flex;
		flex-direction: column;
		width: min(980px, 100%);
		height: min(560px, 100%);
		background: var(--panel);
		border-radius: 14px;
		box-shadow: 0 24px 64px rgb(var(--scrim-rgb) / 0.35);
		overflow: hidden;
	}
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 14px 18px;
		border-bottom: 1px solid var(--rule);
	}
	h2 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 20px;
	}
	.close {
		display: grid;
		place-items: center;
		width: 32px;
		height: 32px;
		border: 0;
		border-radius: 6px;
		background: transparent;
		color: var(--ink-2);
		cursor: pointer;
	}
	.close:hover {
		background: var(--route-soft);
		color: var(--ink);
	}
	.close path {
		stroke: currentColor;
		stroke-width: 1.8;
		stroke-linecap: round;
	}
	.body {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 280px;
		min-height: 0;
		flex: 1;
	}
	.code {
		margin: 0;
		padding: 16px 18px;
		overflow: auto;
		background: #0e171e;
		color: #d7e2e8;
		font: 12.5px/1.55 Consolas, 'Cascadia Mono', monospace;
		white-space: pre;
		counter-reset: ln;
		user-select: text;
	}
	.ln {
		display: block;
	}
	.ln::before {
		counter-increment: ln;
		content: counter(ln);
		display: inline-block;
		width: 2.4em;
		margin-right: 12px;
		text-align: right;
		color: #4f626d;
		user-select: none;
	}
	.ln.c {
		color: #7e9aa8;
		font-style: italic;
	}
	.side {
		display: flex;
		flex-direction: column;
		gap: 16px;
		padding: 18px 20px;
		border-left: 1px solid var(--rule);
		overflow: auto;
	}
	.row {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 6px;
	}
	.lbl {
		font-size: 12px;
		font-weight: 600;
		color: var(--ink-2);
	}
	.check {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 13px;
		cursor: pointer;
	}
	.foot {
		margin-top: auto;
	}
	.pair {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 8px;
	}
</style>
