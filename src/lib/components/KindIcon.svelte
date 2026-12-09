<script lang="ts">
	import type { Notation, StepKind } from '$lib/types';
	import type { GatewayType } from '$lib/gateways';

	/** `gateway` (R14): a decision's type, shown by its marker in BPMN and a small badge in Simple */
	let { kind, notation, gateway = 'exclusive' }: { kind: StepKind; notation: Notation; gateway?: GatewayType } = $props();
</script>

<svg viewBox="0 0 32 24" width="32" height="24" aria-hidden="true" class="glyph">
	{#if notation === 'infographic'}
		{#if kind === 'start'}
			<circle cx="16" cy="12" r="8.5" class="ig-fill" />
		{:else if kind === 'end'}
			<circle cx="16" cy="12" r="7.5" class="ig-ring" />
		{:else if kind === 'decision'}
			<rect x="10.5" y="6.5" width="11" height="11" rx="2.5" transform="rotate(45 16 12)" class="ig-line" />
		{:else if kind === 'document'}
			<rect x="3.5" y="6" width="25" height="12" rx="4" class="ig-dash" />
		{:else if kind === 'subprocess'}
			<rect x="2.5" y="3.5" width="27" height="17" rx="6" class="ig-thin" />
			<rect x="5" y="6" width="22" height="12" rx="4" class="ig-line" />
		{:else}
			<rect x="3" y="5" width="26" height="14" rx="5" class="ig-line" />
		{/if}
	{:else if notation === 'bpmn'}
		{#if kind === 'start'}
			<circle cx="16" cy="12" r="8" class="moss" />
		{:else if kind === 'end'}
			<circle cx="16" cy="12" r="7" class="thick" />
		{:else if kind === 'decision'}
			<polygon points="16,3 25,12 16,21 7,12" class="amber-fill" />
			{#if gateway === 'parallel'}
				<path d="M16 8 V16 M12 12 H20" />
			{:else if gateway === 'inclusive'}
				<circle cx="16" cy="12" r="3.6" />
			{:else}
				<path d="M13 9 L19 15 M19 9 L13 15" />
			{/if}
		{:else if kind === 'document'}
			<path d="M10 3 H19 L23 7 V21 H10 Z" />
			<path d="M19 3 V7 H23" />
		{:else}
			<rect x="4" y="5" width="24" height="14" rx="3.5" />
			{#if kind === 'subprocess'}<rect x="13.5" y="13" width="5" height="5" rx="0.5" />{/if}
		{/if}
	{:else if kind === 'start'}
		<rect x="3" y="6" width="26" height="12" rx="6" class="moss-fill" />
	{:else if kind === 'end'}
		<rect x="3" y="6" width="26" height="12" rx="6" class="ink-fill" />
	{:else if kind === 'decision'}
		<polygon points="16,3 29,12 16,21 3,12" class="amber" />
		{#if gateway === 'parallel'}
			<path d="M16 8.5 V15.5 M12.5 12 H19.5" />
		{:else if gateway === 'inclusive'}
			<circle cx="16" cy="12" r="3.2" />
		{/if}
	{:else if kind === 'document'}
		<path d="M4 4 H28 V17 C22 14 18 22 11 19 S6 17 4 19 Z" />
	{:else if kind === 'subprocess'}
		<rect x="3" y="5" width="26" height="14" rx="2" />
		<path d="M7 5 V19 M25 5 V19" />
	{:else}
		<rect x="3" y="5" width="26" height="14" rx="2" />
	{/if}
</svg>

<style>
	.glyph {
		flex: none;
		overflow: visible;
		--accent: var(--route);
	}
	.glyph :global(*) {
		fill: var(--surface);
		stroke: var(--ink);
		stroke-width: 1.4;
	}
	.glyph :global(.moss) {
		stroke: var(--moss);
		stroke-width: 1.8;
	}
	.glyph :global(.thick) {
		stroke-width: 3;
	}
	.glyph :global(.amber) {
		fill: var(--signal-soft);
		stroke: var(--signal);
		stroke-width: 1.8;
	}
	.glyph :global(.amber-fill) {
		fill: var(--signal-soft);
	}
	.glyph :global(.moss-fill) {
		fill: var(--moss);
		stroke: var(--moss);
	}
	.glyph :global(.ink-fill) {
		fill: var(--ink);
	}
	.glyph :global(.ig-fill) {
		fill: var(--accent);
		stroke: var(--accent);
	}
	.glyph :global(.ig-ring) {
		fill: none;
		stroke: var(--accent);
		stroke-width: 3;
	}
	.glyph :global(.ig-line) {
		fill: none;
		stroke: var(--accent);
		stroke-width: 2.2;
	}
	.glyph :global(.ig-thin) {
		fill: none;
		stroke: var(--accent);
		stroke-width: 1.2;
	}
	.glyph :global(.ig-dash) {
		fill: none;
		stroke: var(--accent);
		stroke-width: 1.6;
		stroke-dasharray: 3 2.5;
	}
</style>
