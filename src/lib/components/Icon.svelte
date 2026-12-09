<script lang="ts">
	import { ICONS } from '$lib/icons';

	let { name, size = 24, stroke = 2 }: { name: string; size?: number; stroke?: number } = $props();

	// Icon markup comes only from the built-in ICONS table, never from user input.
	const svg = $derived((ICONS[name] ?? ICONS.clipboard).svg);
</script>

<svg
	viewBox="0 0 24 24"
	width={size}
	height={size}
	fill="none"
	stroke="currentColor"
	stroke-width={stroke}
	stroke-linecap="round"
	stroke-linejoin="round"
	aria-hidden="true"
	class="icon"
>
	{@html svg}
</svg>

<style>
	.icon {
		display: block;
		flex: none;
	}
</style>
