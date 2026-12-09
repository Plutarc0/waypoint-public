<script lang="ts">
	// About Waypoint (licence review point 1): the version, and the licence notices of every library and font
	// that ships inside it. The text is built by src/lib/third-party-notices.ts. The Mini carries it as a comment
	// at the top of its own file; a web build serves it as third-party-notices.txt next to the page.
	import { onMount } from 'svelte';
	import { versionLabel, type Version } from '$lib/version';
	import { download } from '$lib/util';

	interface Props {
		onclose: () => void;
	}
	let { onclose }: Props = $props();

	const version: Version = typeof __WAYPOINT_VERSION__ === 'undefined' ? { kind: 'unknown' } : __WAYPOINT_VERSION__;
	const label = versionLabel(version);
	const MARK = 'THIRD-PARTY NOTICES';

	let text = $state<string | null>(null);
	let missing = $state(false);
	let dialogEl = $state<HTMLElement>();

	/** "- name version (licence)" lines from the summary at the top of the notices */
	const list = $derived.by(() => {
		const lines = (text ?? '').split('\n');
		const start = lines.findIndex((l) => l.startsWith('Waypoint includes')) + 2;
		const out: string[] = [];
		for (let i = start; i > 1 && lines[i]?.startsWith('- '); i++) out.push(lines[i].slice(2));
		return out;
	});

	function fromComment(): string | null {
		for (const n of document.childNodes) {
			if (n.nodeType === Node.COMMENT_NODE && n.textContent?.trimStart().startsWith(MARK)) {
				return (n.textContent ?? '').trimStart().slice(MARK.length).trim();
			}
		}
		return null;
	}

	onMount(async () => {
		dialogEl?.querySelector<HTMLElement>('button')?.focus();
		text = fromComment();
		if (text) return;
		try {
			const r = await fetch('third-party-notices.txt');
			if (r.ok) text = (await r.text()).trim();
		} catch {
			/* a page opened from a file cannot fetch: the comment is its copy */
		}
		missing = !text;
	});

	function onkey(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			e.stopPropagation();
			onclose();
		}
	}
</script>

<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
<div class="backdrop" onclick={(e) => e.target === e.currentTarget && onclose()} onkeydown={onkey}>
	<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="about-title" bind:this={dialogEl}>
		<header>
			<h2 id="about-title">About Waypoint</h2>
			<button type="button" class="close" onclick={onclose} aria-label="Close">
				<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 4 L12 12 M12 4 L4 12" /></svg>
			</button>
		</header>

		<div class="body">
			<p class="ver">{label.text}. {label.tip}.</p>
			<h3>Open-source software and fonts</h3>
			{#if missing}
				<p>The licence notices are added when Waypoint is built, so this development copy has none to show.</p>
			{:else if text === null}
				<p>Loading…</p>
			{:else}
				<p>Waypoint includes the libraries and fonts below. Their licences ask that these notices go with every copy, so the full text is part of this file.</p>
				<ul class="list">
					{#each list as l (l)}<li>{l}</li>{/each}
				</ul>
				<details>
					<summary>Full licence texts</summary>
					<pre>{text}</pre>
				</details>
			{/if}
		</div>

		{#if text}
			<footer>
				<button type="button" class="ghost" onclick={() => text && download('Waypoint third-party notices.txt', text, 'text/plain')}>Save as a text file</button>
				<button type="button" class="primary" onclick={onclose}>Close</button>
			</footer>
		{/if}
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
		width: min(720px, 100%);
		max-height: min(640px, 100%);
		background: var(--panel);
		border-radius: 14px;
		box-shadow: 0 24px 64px rgb(var(--scrim-rgb) / 0.35);
		overflow: hidden;
	}
	header,
	footer {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		padding: 14px 18px;
	}
	header {
		border-bottom: 1px solid var(--rule);
	}
	footer {
		justify-content: flex-end;
		border-top: 1px solid var(--rule);
	}
	h2 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 20px;
	}
	h3 {
		margin: 16px 0 6px;
		font-size: 14px;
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
		padding: 4px 18px 16px;
		overflow: auto;
		font-size: 13px;
		line-height: 1.5;
		user-select: text;
	}
	.ver {
		color: var(--ink-2);
	}
	.list {
		columns: 2;
		column-gap: 24px;
		margin: 8px 0 12px;
		padding-left: 18px;
		font-size: 12.5px;
	}
	summary {
		cursor: pointer;
		font-weight: 600;
	}
	pre {
		margin: 8px 0 0;
		padding: 12px 14px;
		max-height: 320px;
		overflow: auto;
		background: var(--surface);
		border: 1px solid var(--rule);
		border-radius: 8px;
		font: 11.5px/1.5 Consolas, 'Cascadia Mono', monospace;
		white-space: pre-wrap;
	}
	@media (max-width: 560px) {
		.list {
			columns: 1;
		}
	}
</style>
