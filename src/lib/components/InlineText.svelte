<script lang="ts">
	import { onMount } from 'svelte';

	interface Props {
		value: string;
		placeholder?: string;
		/** Allow saving an empty value (arrow labels). Otherwise empty keeps the old value. */
		allowEmpty?: boolean;
		onsave: (value: string) => void;
		oncancel: () => void;
		/** Tab: save, then do this (e.g. add the next step) */
		ontab?: () => void;
	}
	let { value, placeholder = '', allowEmpty = false, onsave, oncancel, ontab }: Props = $props();

	// svelte-ignore state_referenced_locally
	let text = $state(value);
	let el = $state<HTMLTextAreaElement>();
	let done = false;

	// A new step is hidden until Svelte Flow has measured it, and the view may still
	// be panning to it; a hidden box cannot take focus. Keep trying until it is
	// visible and focused, for up to 10 frames or 300 ms (Open question 6)
	onMount(() => {
		const until = performance.now() + 300;
		let frames = 0;
		let frame = requestAnimationFrame(function focus() {
			if (!el || done) return;
			if (el.checkVisibility?.() !== false) el.focus({ preventScroll: true });
			if (document.activeElement === el) el.select();
			else if (++frames < 10 || performance.now() < until) frame = requestAnimationFrame(focus);
		});
		return () => cancelAnimationFrame(frame);
	});

	function commit() {
		if (done) return;
		done = true;
		const t = text.replace(/\s+/g, ' ').trim();
		onsave(t || allowEmpty ? t : value);
	}

	function cancel() {
		if (done) return;
		done = true;
		oncancel();
	}

	function onkeydown(e: KeyboardEvent) {
		// Keep Delete, Backspace and arrows away from the canvas shortcuts
		e.stopPropagation();
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			commit();
		} else if (e.key === 'Escape') {
			e.preventDefault();
			cancel();
		} else if (e.key === 'Tab' && ontab && !e.shiftKey) {
			e.preventDefault();
			commit();
			ontab();
		}
	}
</script>

<textarea
	bind:this={el}
	bind:value={text}
	class="inline-text nodrag nopan nowheel"
	rows="1"
	{placeholder}
	aria-label="Name"
	spellcheck="true"
	{onkeydown}
	onblur={commit}
	onpointerdown={(e) => e.stopPropagation()}
	ondblclick={(e) => e.stopPropagation()}
></textarea>

<style>
	.inline-text {
		display: block;
		width: 100%;
		min-width: 0;
		field-sizing: content;
		min-height: 34px;
		max-height: 120px;
		padding: 6px 9px;
		border: 2px solid var(--route);
		border-radius: 8px;
		background: var(--surface);
		color: var(--ink);
		font: inherit;
		font-size: 13.5px;
		font-weight: 600;
		line-height: 1.3;
		text-align: center;
		resize: none;
		box-shadow: 0 6px 18px rgb(var(--shadow-rgb) / 0.18);
		outline: none;
		pointer-events: all;
	}
</style>
