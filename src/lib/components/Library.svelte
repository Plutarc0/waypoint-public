<script lang="ts">
	import type { ProcessSummary } from '$lib/types';
	import { STATUS_LABEL } from '$lib/util';
	import { listLabels } from '$lib/listnames';
	import About from './About.svelte';
	import { isPackage } from '$lib/edition';
	import { BROWSER_SAVE_WARNING } from '$lib/storage/local';

	interface Props {
		maps: ProcessSummary[];
		currentId: string | null;
		storeName: string;
		/** A new map that is not saved yet (B28): shown at the top as "New process (not saved yet)" */
		unsavedId?: string | null;
		canArchive?: boolean;
		/** Maps that more than one file in the folder holds (B36): they do not open until one is left */
		twoFileIds?: string[];
		onopen: (id: string) => void;
		oncreate: () => void;
		ondelete: (id: string) => void;
		onarchive?: (id: string) => void;
		/** Where maps are saved (B52, K A): moved here from the details panel */
		storageKind?: 'local' | 'sharepoint' | 'folder';
		folderSupported?: boolean;
		integrations?: { label: string; state: string; on: boolean }[];
		note?: string;
		onconnectfolder?: () => void;
		ondisconnectfolder?: () => void;
	}
	let { maps, currentId, storeName, unsavedId = null, canArchive = false, twoFileIds = [], onopen, oncreate, ondelete, onarchive, storageKind = 'local', folderSupported = false, integrations = [], note = '', onconnectfolder, ondisconnectfolder }: Props = $props();

	let aboutOpen = $state(false);

	let query = $state('');
	const filtered = $derived(
		[...maps]
			.sort((a, b) => Number(b.id === unsavedId) - Number(a.id === unsavedId))
			.filter((m) => m.id === unsavedId || nameOf(m).toLowerCase().includes(query.trim().toLowerCase()))
	);
	// Names wrap to two lines; names that would still look the same once cut are cut in the middle (B25)
	let nameW = $state(0);
	let nameFont = $state('');
	let canvas: HTMLCanvasElement | null = null;
	function nameOf(m: ProcessSummary) {
		return m.id === unsavedId ? 'New process' : m.title || 'Untitled process';
	}
	const labels = $derived.by(() => {
		const names = filtered.map(nameOf);
		if (!nameW || !nameFont || typeof document === 'undefined') return names;
		canvas ??= document.createElement('canvas');
		const ctx = canvas.getContext('2d');
		if (!ctx) return names;
		ctx.font = nameFont;
		// A little slack, as canvas and layout widths can differ by a fraction of a pixel
		return listLabels(names, nameW - 2, (t) => ctx.measureText(t).width);
	});
	function measureName(el: HTMLElement) {
		const read = () => {
			nameW = el.clientWidth;
			nameFont = getComputedStyle(el).font;
		};
		read();
		const ro = new ResizeObserver(read);
		ro.observe(el);
		return { destroy: () => ro.disconnect() };
	}
	const fmt = new Intl.DateTimeFormat('en-GB', {
		day: 'numeric',
		month: 'short',
		hour: '2-digit',
		minute: '2-digit'
	});
	const when = (iso: string) => {
		const d = new Date(iso);
		return Number.isNaN(d.getTime()) ? '' : fmt.format(d);
	};
</script>

<div class="lib">
	<div class="head">
		<h2>Processes</h2>
		<button type="button" class="new" onclick={oncreate}>New process</button>
	</div>

	<input class="search" type="search" placeholder="Find a process" aria-label="Find a process" bind:value={query} />

	{#if filtered.length === 0}
		<p class="empty">
			{maps.length ? 'No process matches that search.' : 'No processes yet. Create the first one.'}
		</p>
	{/if}

	<ul>
		{#each filtered as m, i (m.id)}
			<li class:current={m.id === currentId}>
				<button type="button" class="item" onclick={() => onopen(m.id)} aria-current={m.id === currentId ? 'page' : undefined} title={nameOf(m)}>
					<!-- The shown name may be cut in the middle; screen readers get the full name -->
					{#if i === 0}
						<span class="name" use:measureName aria-hidden="true">{labels[i] ?? nameOf(m)}</span>
					{:else}
						<span class="name" aria-hidden="true">{labels[i] ?? nameOf(m)}</span>
					{/if}
					<span class="full">{nameOf(m)}{m.id === unsavedId ? ', not saved yet' : ''}</span>
					<span class="meta">
						{#if m.id === unsavedId}
							<span class="unsaved">Not saved yet</span>
						{:else if twoFileIds.includes(m.id) && m.id !== currentId}
							<span class="two" title="Two files in the folder hold this map. Move one of them out of the folder to open it.">Two files hold this map</span>
						{:else}
							<span class="dot s-{m.status}" aria-hidden="true"></span>
							{STATUS_LABEL[m.status]} v{m.version}{#if when(m.updatedAt)}, {when(m.updatedAt)}{/if}
						{/if}
					</span>
				</button>
				{#if canArchive && onarchive && m.id !== unsavedId}
					<button type="button" class="del arc" aria-label="Archive {nameOf(m)}" title="Archive: move out of the list" onclick={() => onarchive(m.id)}>
						<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M2.5 3.5 H13.5 V6 H2.5 Z M3.5 6 V12.5 H12.5 V6 M6.5 8.5 H9.5" /></svg>
					</button>
				{/if}
				<button
					type="button"
					class="del"
					aria-label={m.id === unsavedId ? 'Discard the new process' : `Delete ${nameOf(m)}`}
					title={m.id === unsavedId ? 'Discard (nothing was saved)' : 'Delete process'}
					onclick={() => ondelete(m.id)}
				>
					<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M4 4 L12 12 M12 4 L4 12" /></svg>
				</button>
			</li>
		{/each}
	</ul>

	<div class="foot">
		<p>Saved to {storeName}</p>
		{#if storageKind === 'folder'}
			<p>Maps are saved as files in this folder. If your cloud storage syncs it, they are backed up and shared automatically.</p>
			<button type="button" class="store-btn" onclick={onconnectfolder}>Change folder…</button>
			<button type="button" class="store-btn" onclick={ondisconnectfolder}>Stop saving to this folder</button>
		{:else if storageKind === 'local' && folderSupported}
			<p>Save maps as files in a folder instead. Choose a folder your cloud storage syncs to back them up and share them.</p>
			<button type="button" class="store-btn" class:main={isPackage} onclick={onconnectfolder}>Save maps to a folder…</button>
		{/if}
		{#if storageKind === 'local' && isPackage}
			<!-- Review point 4: say plainly what saving in the browser means -->
			<p class="warn">{BROWSER_SAVE_WARNING}</p>
			{#if !folderSupported}
				<p class="warn">This browser can only save maps here. To keep them on a drive, open Waypoint in Chrome or Edge, or save each map with Export, Waypoint file.</p>
			{/if}
		{/if}
		{#if integrations.length}
			<div class="integrations">
				{#each integrations as i (i.label)}
					<p class="i-row"><span class="led" class:on={i.on} aria-hidden="true"></span><span><span class="i-label">{i.label}</span>: {i.state}</span></p>
				{/each}
			</div>
		{/if}
		{#if note}<p class="note">{note}</p>{/if}
		<button type="button" class="about-link" onclick={() => (aboutOpen = true)}>About Waypoint and licences</button>
	</div>
</div>

{#if aboutOpen}<About onclose={() => (aboutOpen = false)} />{/if}

<style>
	.about-link {
		display: block;
		margin-top: 6px;
		padding: 0;
		border: 0;
		background: none;
		color: var(--ink-3);
		font-size: 11.5px;
		text-decoration: underline;
		text-underline-offset: 2px;
		cursor: pointer;
	}
	.about-link:hover {
		color: var(--ink);
	}
	.lib {
		display: flex;
		flex-direction: column;
		height: 100%;
		padding: 18px 14px 12px;
		min-width: 0;
	}
	.head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		margin-bottom: 12px;
	}
	h2 {
		margin: 0;
		font-family: var(--font-display);
		font-size: 18px;
		font-weight: 600;
	}
	.new {
		padding: 6px 10px;
		border: 1px solid var(--rule-strong);
		border-radius: 6px;
		background: var(--surface);
		color: var(--ink);
		font: inherit;
		font-size: 12.5px;
		font-weight: 600;
		cursor: pointer;
	}
	.new:hover {
		border-color: var(--route);
		color: var(--route);
	}
	.search {
		width: 100%;
		padding: 7px 10px;
		margin-bottom: 10px;
		border: 1px solid var(--rule-strong);
		border-radius: 6px;
		background: var(--surface);
		font: inherit;
		font-size: 13px;
		color: var(--ink);
	}
	ul {
		list-style: none;
		margin: 0 -6px;
		padding: 0;
		overflow-y: auto;
		flex: 1;
	}
	li {
		position: relative;
		display: flex;
		align-items: stretch;
		border-radius: 6px;
	}
	li:hover {
		background: color-mix(in srgb, var(--route) 6%, transparent);
	}
	li.current {
		background: var(--route-soft);
	}
	li.current::before {
		content: '';
		position: absolute;
		left: 0;
		top: 8px;
		bottom: 8px;
		width: 3px;
		border-radius: 2px;
		background: var(--route);
	}
	.item {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: 8px 6px 8px 12px;
		border: 0;
		background: transparent;
		color: var(--ink);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	.name {
		font-size: 13.5px;
		font-weight: 600;
		line-height: 1.3;
		overflow: hidden;
		overflow-wrap: anywhere;
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
	}
	.full {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}
	.meta {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 11.5px;
		color: var(--ink-2);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.dot {
		flex: none;
		width: 7px;
		height: 7px;
		border-radius: 50%;
		background: var(--ink-3);
	}
	.dot.s-review {
		background: var(--signal);
	}
	.dot.s-published {
		background: var(--moss);
	}
	.del {
		display: grid;
		place-items: center;
		width: 30px;
		border: 0;
		background: transparent;
		color: var(--ink-3);
		cursor: pointer;
		opacity: 0;
	}
	li:hover .del,
	.del:focus-visible {
		opacity: 1;
	}
	.del:hover {
		color: var(--alert-ink);
	}
	.del.arc {
		width: 26px;
	}
	.del.arc:hover {
		color: var(--route);
	}
	.del path {
		fill: none;
	}
	.unsaved {
		font-style: italic;
		color: var(--ink-3);
	}
	.two {
		font-weight: 600;
		color: var(--alert-ink-2);
	}
	.del path {
		stroke: currentColor;
		stroke-width: 1.6;
		stroke-linecap: round;
	}
	.item:focus-visible,
	.del:focus-visible,
	.new:focus-visible,
	.search:focus-visible {
		outline: 2px solid var(--route);
		outline-offset: -2px;
	}
	.empty {
		font-size: 13px;
		color: var(--ink-2);
		margin: 4px 0 0;
	}
	.foot {
		margin: 10px 0 0;
		padding-top: 10px;
		border-top: 1px solid var(--rule);
		font-size: 11.5px;
		line-height: 1.45;
		color: var(--ink-3);
	}
	.foot p {
		margin: 0 0 8px;
	}
	.store-btn.main {
		border-color: var(--route);
		background: var(--route);
		color: var(--on-route);
	}
	.store-btn.main:hover {
		background: var(--route-strong);
	}
	.foot .warn {
		padding: 6px 8px;
		border-left: 3px solid var(--signal);
		background: var(--signal-soft);
		color: var(--signal-ink);
		border-radius: 4px;
	}
	.store-btn {
		display: block;
		width: 100%;
		margin: 0 0 8px;
		padding: 6px 10px;
		border: 1px solid var(--rule-strong);
		border-radius: 6px;
		background: var(--surface);
		color: var(--ink);
		font: inherit;
		font-size: 12.5px;
		font-weight: 600;
		cursor: pointer;
	}
	.integrations {
		margin: 0 0 8px;
		padding: 0;
		list-style: none;
	}
	.integrations .i-row {
		margin: 0;
		display: flex;
		gap: 8px;
		align-items: center;
		padding: 2px 0;
	}
	.led {
		flex: none;
		width: 8px;
		height: 8px;
		border-radius: 50%;
		border: 1.5px solid var(--ink-3);
	}
	.led.on {
		border-color: var(--moss);
		background: var(--moss);
	}
	@media (hover: none) {
		.del {
			opacity: 1;
		}
	}
</style>
