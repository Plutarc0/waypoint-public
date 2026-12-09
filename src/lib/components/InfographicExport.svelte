<script lang="ts">
	import { onMount } from 'svelte';
	import type { Edge, Node } from '@xyflow/svelte';
	import { ui } from '$lib/state.svelte';
	import type { LoopBacks } from '$lib/loopbacks';
	import { backEdges } from '$lib/graph';
	import { buildInfographic, htmlPage, interactiveHtml, liveMapUrl, staticHtml, type Infographic } from '$lib/export/infographic';
	import { EXTRA_STYLES, styleDefaults, type StyleValues } from '$lib/export/styles';
	import { buildOverview, OVERVIEW_NAME_SIZE } from '$lib/export/overview';
	import { phaseCards } from '$lib/overview';
	import type { FolderStore } from '$lib/storage/folder';
	import { checkMap, ISSUE_KINDS, ISSUE_TITLE, type MapIssue } from '$lib/check';
	import { download, errorText, phaseAt, phaseLetter, phasesOf, slug, uid } from '$lib/util';
	import type { InfoTheme, Notation, PhaseData, ProcessMeta } from '$lib/types';

	interface Props {
		meta: ProcessMeta;
		nodes: Node[];
		edges: Edge[];
		folder: FolderStore | null;
		/** Steps and arrows highlighted on the map (path view or one phase) */
		highlight?: { nodes: Record<string, true>; edges: Record<string, true> } | null;
		highlightTitle?: string;
		/** What the highlight shows, for the footer: "Phase C only: Decision", "Path: Category 4" */
		highlightScope?: string;
		/** Keep the map's step numbers (phase exports) instead of renumbering */
		keepNumbers?: boolean;
		onclose: () => void;
		/** An issue in the map check list was clicked */
		onpick?: (issue: MapIssue) => void;
		ontoast: (message: string) => void;
	}
	let { meta, nodes, edges, folder, highlight = null, highlightTitle = '', highlightScope = '', keepNumbers = false, onclose, onpick, ontoast }: Props = $props();

	/** Picture style (B41): starts on the view on screen; or a style drawn by another library (B46) */
	let style = $state<string>(ui.notation);
	const extra = $derived(EXTRA_STYLES.find((s) => s.id === style));
	/** What (B14): the whole map, the Overview (one card per phase) or one file per phase */
	let what = $state<'whole' | 'overview' | 'phases'>('whole');
	/** Phases that hold at least one step, each exported as its own file */
	const phaseJobs = $derived.by(() =>
		phasesOf(nodes)
			.map((p, i) => ({
				i,
				letter: phaseLetter(i),
				name: ((p.data as PhaseData).label ?? '').trim(),
				ids: new Set(nodes.filter((n) => n.type === 'step' && phaseAt([p], n)).map((n) => n.id))
			}))
			.filter((j) => j.ids.size > 0)
	);
	const hasPhases = $derived(phaseJobs.length > 0);
	/** Each extra style's choices and ticks */
	let values = $state<Record<string, StyleValues>>(Object.fromEntries(EXTRA_STYLES.map((s) => [s.id, styleDefaults(s)])));
	/** Background: Infographic only; Simple and BPMN pictures are always light */
	// H A (B51): pictures always start Light, whatever the app's theme; Dark is picked here
	let infoTheme = $state<InfoTheme>('light');
	const theme = $derived<InfoTheme>(style === 'infographic' && what !== 'overview' ? infoTheme : 'light');
	let format = $state<'svg' | 'png' | 'html'>('svg');
	let interactive = $state(false);
	let checkOpen = $state(false);
	let showTitle = $state(true);
	let showLegend = $state(true);
	let showShapeKey = $state(true);
	let showFooter = $state(true);
	let showMark = $state(true);
	/** Loop-backs (B10): starts as the canvas shows them; offered when the map has any */
	let loopBacks = $state<LoopBacks>(ui.loopBacks);
	const hasLoops = $derived(backEdges(nodes, edges).size > 0);
	const liveUrl = $derived(liveMapUrl(meta.id));
	// Initial choice only: the dialog is reopened if the storage changes
	// svelte-ignore state_referenced_locally
	let dest = $state<'download' | 'folder'>(folder ? 'folder' : 'download');
	let busy = $state(false);
	// svelte-ignore state_referenced_locally
	let onlyHighlight = $state(!!highlight);

	const src = $derived.by(() => {
		if (!onlyHighlight || !highlight) return { nodes, edges };
		const h = highlight;
		return {
			nodes: nodes.filter((n) => n.type !== 'step' || h.nodes[n.id]),
			edges: edges.filter((e) => h.edges[e.id])
		};
	});
	const expMeta = $derived(onlyHighlight && highlight && highlightTitle ? { ...meta, description: highlightTitle } : meta);
	let dialogEl = $state<HTMLElement>();

	const opts = $derived({
		theme,
		title: showTitle,
		legend: showLegend,
		shapeKey: showShapeKey,
		footer: showFooter,
		statusMark: showMark,
		scope: onlyHighlight && highlight ? highlightScope : undefined,
		liveUrl,
		numbers: onlyHighlight && keepNumbers ? $state.snapshot(ui.numberOf) : undefined,
		// Left out unless Jump, and left out for Infographic, so files stay as they were where nothing changed
		...(loopBacks === 'jump' ? { loopBacks } : {}),
		...(style === 'infographic' ? {} : { notation: style as Notation })
	});
	// Map check: cut names for what is exported, everything else for the whole map.
	// A style drawn by another library sizes its shapes to the names, so nothing is cut there.
	const issues = $derived([
		...(extra || what === 'overview'
			? []
			: checkMap(what === 'whole' ? { nodes: src.nodes, edges: src.edges } : { nodes, edges }, { kinds: ['truncated-label'], notation: style === 'simple' || style === 'bpmn' ? style : undefined })),
		...checkMap({ nodes, edges }, { kinds: ISSUE_KINDS.filter((k) => k !== 'truncated-label'), grid: !!meta.grid })
	]);
	const frame = $derived({ title: showTitle, footer: showFooter, statusMark: showMark, scope: opts.scope, liveUrl });

	type PicOptions = { interactive?: boolean; idPrefix?: string };
	type Pic = (o?: PicOptions) => Infographic | Promise<Infographic>;
	type PhaseJob = (typeof phaseJobs)[number];

	/** The Overview picture: the same cards as the Overview view; Style does not apply */
	const overviewPicture = (o: PicOptions = {}) =>
		buildOverview(meta, phaseCards(nodes, $state.snapshot(ui.numberOf), $state.snapshot(ui.laneIdOf)), { ...frame, interactive: o.interactive, idPrefix: o.idPrefix ?? 'wp' });

	/** One phase in the chosen style, as the phase focus exports it: its steps, the map's numbers */
	function phasePicture(j: PhaseJob, o: PicOptions = {}): Infographic {
		const ns = nodes.filter((n) => n.type !== 'step' || j.ids.has(n.id));
		const es = edges.filter((e) => j.ids.has(e.source) && j.ids.has(e.target));
		const label = j.name ? `${j.letter}: ${j.name}` : j.letter;
		return buildInfographic({ ...meta, description: `Phase ${label}` }, ns, es, {
			...opts,
			scope: `Phase ${j.letter} only${j.name ? `: ${j.name}` : ''}`,
			numbers: $state.snapshot(ui.numberOf),
			...o
		});
	}

	/** The picture in the chosen style; drawn later by the library for an extra style */
	function picture(o: PicOptions = {}): Infographic | Promise<Infographic> {
		if (what === 'overview') return overviewPicture(o);
		if (what === 'phases' && phaseJobs[0]) return phasePicture(phaseJobs[0], o);
		if (extra) return extra.draw(expMeta, src.nodes, src.edges, $state.snapshot(values[extra.id]), { ...frame, interactive: o.interactive, idPrefix: o.idPrefix ?? 'wp' });
		return buildInfographic(expMeta, src.nodes, src.edges, { ...opts, ...o });
	}

	const builtPreview = $derived(extra && what === 'whole' ? null : (picture({ idPrefix: 'wp-preview' }) as Infographic));
	/** Extra styles: the last drawing, or why it failed */
	let drawn = $state<Infographic | null>(null);
	let drawError = $state('');
	$effect(() => {
		if (!extra || what !== 'whole') return;
		const job = picture({ idPrefix: 'wp-preview' });
		drawError = '';
		let stale = false;
		Promise.resolve(job).then(
			(ig) => !stale && (drawn = ig),
			(err) => !stale && (drawError = errorText(err))
		);
		return () => (stale = true);
	});
	const preview = $derived(builtPreview ?? drawn);
	const base = $derived(what === 'overview' ? `${slug(meta.title)}-overview` : `${slug(meta.title)}-${style}`);

	/** Readability (B14): the size step names print at when the picture fills a 16:9 slide (960 x 540 pt) */
	const NAME_SIZE: Record<string, number> = { infographic: 14, simple: 13.5, bpmn: 13, mermaid: 16 };
	const slidePt = (ig: { width: number; height: number }, size: number) => size * Math.min(960 / ig.width, 540 / ig.height);
	const readPt = $derived.by(() => {
		if (what === 'overview') return preview ? slidePt(preview, OVERVIEW_NAME_SIZE) : null;
		if (what === 'phases') return phaseJobs.length ? Math.min(...phaseJobs.map((j) => slidePt(phasePicture(j), NAME_SIZE[style] ?? 14))) : null;
		return preview ? slidePt(preview, NAME_SIZE[style] ?? 14) : null;
	});
	const readText = $derived(readPt == null ? '' : readPt < 10 ? readPt.toFixed(1) : String(Math.round(readPt)));
	const readTip = $derived(
		what === 'overview' ? 'Try Each phase.' : what === 'phases' ? 'Try the Overview.' : hasPhases ? 'Try the Overview or Each phase.' : 'Split the map into phases, then try the Overview or Each phase.'
	);

	onMount(() => {
		dialogEl?.querySelector<HTMLElement>('button')?.focus();
	});

	async function deliver(name: string, data: string | Blob, type: string) {
		if (dest === 'folder' && folder) {
			const path = await folder.saveExport(name, data);
			ontoast(`Saved to ${path}.`);
		} else {
			download(name, data, type);
			ontoast(`${name} downloaded.`);
		}
	}

	async function run(task: () => Promise<void>) {
		if (busy) return;
		busy = true;
		try {
			await task();
		} catch (err) {
			ontoast(`That did not work: ${errorText(err)}`);
		} finally {
			busy = false;
		}
	}

	async function copy(text: string | Promise<string>, what: string) {
		await navigator.clipboard.writeText(await text);
		ontoast(`${what} copied. Paste it into your page.`);
	}

	const svgFile = async (p: Pic = picture) => `<?xml version="1.0" encoding="UTF-8"?>\n${(await p()).svg}`;
	const staticSnippet = async (p: Pic = picture) => staticHtml(await p({ idPrefix: uid('wp-') }));
	/** standalone: the HTML file holds only this map, so a plain wheel zooms it straight away */
	async function interactiveSnippet(standalone = false, p: Pic = picture) {
		const id = uid('wp-');
		return interactiveHtml(await p({ interactive: true, idPrefix: id }), theme, id, { standalone });
	}

	async function toPng(p: Pic = picture, scale = 2): Promise<Blob> {
		const ig = await p();
		const url = URL.createObjectURL(new Blob([ig.svg], { type: 'image/svg+xml' }));
		try {
			const img = new Image();
			await new Promise<void>((resolve, reject) => {
				img.onload = () => resolve();
				img.onerror = () => reject(new Error('the picture could not be drawn'));
				img.src = url;
			});
			const canvas = document.createElement('canvas');
			canvas.width = ig.width * scale;
			canvas.height = ig.height * scale;
			const ctx = canvas.getContext('2d');
			if (!ctx) throw new Error('this browser cannot draw images');
			ctx.scale(scale, scale);
			ctx.drawImage(img, 0, 0, ig.width, ig.height);
			return await new Promise<Blob>((resolve, reject) =>
				canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('the PNG could not be created'))), 'image/png')
			);
		} finally {
			URL.revokeObjectURL(url);
		}
	}

	/** PNG on the clipboard; the blob is passed as a promise so Edge keeps the click's permission */
	async function copyImage() {
		if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) throw new Error('this browser cannot copy images; use Save .png');
		await navigator.clipboard.write([new ClipboardItem({ 'image/png': toPng() })]);
		ontoast('Image copied. Paste it into your slide, chat or email.');
	}

	const COPY_LABEL = { svg: 'Copy code', png: 'Copy image', html: 'Copy embed code' } as const;

	function copyOut() {
		if (format === 'svg') return run(() => copy(svgFile(), 'SVG code'));
		if (format === 'png') return run(copyImage);
		return run(() => (interactive ? copy(interactiveSnippet(), 'Interactive embed code') : copy(staticSnippet(), 'Embed code')));
	}

	async function fileOf(name: string, p: Pic): Promise<[string, string | Blob, string]> {
		if (format === 'svg') return [`${name}.svg`, await svgFile(p), 'image/svg+xml'];
		if (format === 'png') return [`${name}.png`, await toPng(p), 'image/png'];
		return interactive
			? [`${name}-interactive.html`, htmlPage(await interactiveSnippet(true, p), meta.title, theme), 'text/html']
			: [`${name}.html`, htmlPage(await staticSnippet(p), meta.title, theme), 'text/html'];
	}

	function saveOut() {
		if (what !== 'phases') return run(async () => deliver(...(await fileOf(base, picture))));
		// Each phase: separate files in one go (no zip); a short pause lets the browser take each download
		return run(async () => {
			for (const [k, j] of phaseJobs.entries()) {
				if (k) await new Promise((r) => setTimeout(r, 300));
				const [name, data, type] = await fileOf(`${slug(meta.title)}-${style}-phase-${j.i + 1}-${slug(j.name) || j.letter.toLowerCase()}`, (o) => phasePicture(j, o));
				if (dest === 'folder' && folder) await folder.saveExport(name, data);
				else download(name, data, type);
			}
			const n = phaseJobs.length;
			ontoast(dest === 'folder' && folder ? `${n} files saved to the Exports folder, one per phase.` : `${n} files downloaded, one per phase.`);
		});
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
	<div class="dialog" role="dialog" aria-modal="true" aria-labelledby="ig-export-title" bind:this={dialogEl}>
		<header>
			<h2 id="ig-export-title">Picture</h2>
			<button type="button" class="close" onclick={onclose} aria-label="Close">
				<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 4 L12 12 M12 4 L4 12" /></svg>
			</button>
		</header>

		<div class="body">
			<div class="preview" style:background={theme === 'dark' ? '#0E171E' : '#E9EEF1'}>
				<!-- Built by buildInfographic from escaped text, or by Mermaid in strict mode (labels sanitised) inside the same escaped frame -->
				{#if drawError && extra}
					<p class="drawing">That did not draw: {drawError}</p>
				{:else if preview}
					{@html preview.svg}
				{:else}
					<p class="drawing">Drawing…</p>
				{/if}
			</div>

			<div class="side">
				<div class="row">
					<span class="lbl" id="ig-what-lbl">What</span>
					<div class="segmented styles" role="radiogroup" aria-labelledby="ig-what-lbl">
						{#each [['whole', 'Whole map'], ['overview', 'Overview'], ['phases', 'Each phase']] as const as [v, t] (v)}
							{@const off = v !== 'whole' && (!hasPhases || (v === 'phases' && !!extra))}
							<button
								type="button"
								role="radio"
								aria-checked={what === v}
								class:on={what === v}
								disabled={off}
								title={off ? (!hasPhases ? 'This map has no phases with steps' : `Not offered in the ${extra?.label} style`) : v === 'overview' ? 'One card per phase with its steps' : v === 'phases' ? 'One file per phase, in the chosen style' : undefined}
								onclick={() => (what = v)}>{t}</button
							>
						{/each}
					</div>
				</div>
				<div class="row">
					<span class="lbl" id="ig-style-lbl">Style</span>
					<div class="segmented styles" role="radiogroup" aria-labelledby="ig-style-lbl">
						{#each [['simple', 'Simple'], ['bpmn', 'BPMN'], ['infographic', 'Infographic'], ...EXTRA_STYLES.map((s) => [s.id, s.label])] as [v, t] (v)}
							{@const off = what === 'overview' || (what === 'phases' && EXTRA_STYLES.some((s) => s.id === v))}
							<button type="button" role="radio" aria-checked={style === v} class:on={style === v} disabled={off} title={off && what === 'phases' ? 'Not offered for Each phase' : undefined} onclick={() => (style = v)}>{t}</button>
						{/each}
					</div>
					{#if what === 'overview'}
						<p class="note">The overview has one look, so Style does not apply.</p>
					{/if}
				</div>
				{#if extra && what === 'whole'}
					{#each extra.choices as c (c.key)}
						<div class="row">
							<span class="lbl" id="ig-{c.key}-lbl">{c.label}</span>
							<div class="segmented" role="radiogroup" aria-labelledby="ig-{c.key}-lbl">
								{#each c.options as [v, t] (v)}
									{@const on = values[extra.id][c.key] === v}
									<button type="button" role="radio" aria-checked={on} class:on onclick={() => (values[extra.id][c.key] = v)}>{t}</button>
								{/each}
							</div>
						</div>
					{/each}
				{/if}
				<!-- Background and Loop-backs share a line, so the dialog still fits at 1,280 x 800 (B10) -->
				<div class="duo">
				{#if style === 'infographic' && what !== 'overview'}
					<div class="row">
						<span class="lbl" id="ig-bg-lbl">Background</span>
						<div class="segmented" role="radiogroup" aria-labelledby="ig-bg-lbl">
							<button type="button" role="radio" aria-checked={infoTheme === 'light'} class:on={infoTheme === 'light'} onclick={() => (infoTheme = 'light')}>Light</button>
							<button type="button" role="radio" aria-checked={infoTheme === 'dark'} class:on={infoTheme === 'dark'} onclick={() => (infoTheme = 'dark')}>Dark</button>
						</div>
					</div>
				{/if}
				{#if hasLoops && !extra && what !== 'overview'}
					<div class="row">
						<span class="lbl" id="ig-loop-lbl">Loop-backs</span>
						<div class="segmented" role="radiogroup" aria-labelledby="ig-loop-lbl">
							<button type="button" role="radio" aria-checked={loopBacks === 'line'} class:on={loopBacks === 'line'} title="The whole dotted line back to the earlier step" onclick={() => (loopBacks = 'line')}>Line</button>
							<button type="button" role="radio" aria-checked={loopBacks === 'jump'} class:on={loopBacks === 'jump'} title="A short stub at each end: back to step 2, from step 7" onclick={() => (loopBacks = 'jump')}>Jump</button>
						</div>
					</div>
				{/if}
				</div>
				<div class="row">
					<span class="lbl">Show</span>
					<div class="checks">
						<label class="check"><input type="checkbox" bind:checked={showTitle} /> Title</label>
						<label class="check"><input type="checkbox" bind:checked={showFooter} /> Footer</label>
						{#if what === 'overview'}
							<!-- The overview has no lanes or shapes to key -->
						{:else if extra}
							<!-- The library draws its own lanes and shapes, so Waypoint's keys are not offered -->
							{#each extra.ticks as k (k.key)}
								<label class="check"
									><input type="checkbox" checked={!!values[extra.id][k.key]} onchange={(e) => (values[extra.id][k.key] = e.currentTarget.checked)} /> {k.label}</label
								>
							{/each}
						{:else}
							<label class="check"><input type="checkbox" bind:checked={showLegend} /> Lane key</label>
							<label class="check"><input type="checkbox" bind:checked={showShapeKey} /> Shape key</label>
						{/if}
					</div>
					{#if meta.status !== 'published'}
						<label class="check"><input type="checkbox" bind:checked={showMark} /> Mark as {meta.status === 'review' ? '"In review"' : '"Draft"'}</label>
					{/if}
					{#if highlight && what === 'whole'}
						<label class="check"><input type="checkbox" bind:checked={onlyHighlight} /> Only the highlighted steps{highlightTitle ? ` (${highlightTitle})` : ''}</label>
					{/if}
				</div>

				{#if readText}
					<p class="readable" class:small={readPt != null && readPt < 10}>
						On a 16:9 slide, names print at about {readText} pt{what === 'phases' ? ' (smallest phase)' : ''}.{#if readPt != null && readPt < 10}{' '}Too small to read. {readTip}{/if}
					</p>
				{/if}
				{#if what === 'phases'}
					<p class="note">Saves {phaseJobs.length} {phaseJobs.length === 1 ? 'file' : 'files'}, one per phase. The preview shows phase {phaseJobs[0]?.letter}.</p>
				{/if}

				<section class="check-list" aria-label="Map check">
					{#if !issues.length}
						<p class="all-clear">Nothing to fix: every name fits and every step is connected.</p>
					{:else}
						<button type="button" class="check-btn" aria-expanded={checkOpen} title="Opens the map check list" onclick={() => (checkOpen = !checkOpen)}>
							{issues.length === 1 ? '1 thing' : `${issues.length} things`} to check
						</button>
						{#if checkOpen}
							<p class="check-intro">Look at these before you share it. Click one to show it on the map.</p>
							<div class="issues">
								{#each ISSUE_KINDS.filter((k) => issues.some((i) => i.kind === k)) as k (k)}
									<h4>{ISSUE_TITLE[k]}</h4>
									<ul>
										{#each issues.filter((i) => i.kind === k) as issue, j (j)}
											<li><button type="button" class="issue" onclick={() => onpick?.(issue)}>{issue.message}</button></li>
										{/each}
									</ul>
								{/each}
							</div>
						{/if}
					{/if}
				</section>

				{#if folder}
					<fieldset class="dest">
						<legend>Save files to</legend>
						<label class="check"><input type="radio" bind:group={dest} value="folder" /> {folder.dir.name}, Exports folder</label>
						<label class="check"><input type="radio" bind:group={dest} value="download" /> Downloads</label>
					</fieldset>
				{/if}

				<div class="foot">
					<div class="segmented format" role="radiogroup" aria-label="Format">
						{#each [['svg', 'SVG'], ['png', 'PNG'], ['html', 'HTML']] as [v, t] (v)}
							<button type="button" role="radio" aria-checked={format === v} class:on={format === v} onclick={() => (format = v as 'svg' | 'png' | 'html')}>{t}</button>
						{/each}
					</div>
					{#if format === 'html'}
						<label class="check" title="Zoom and pan; hover or tap a step for who does it, the system and the time. Needs a page that allows scripts"><input type="checkbox" bind:checked={interactive} /> Interactive</label>
						{#if interactive && what === 'overview'}
							<p class="note">Zoom and pan only: the overview shows no step details on hover.</p>
						{:else if interactive && extra && what === 'whole'}
							<p class="note">{extra.interactiveNote}</p>
						{/if}
					{/if}
					<div class="pair">
						<button type="button" class="ghost" disabled={busy || what === 'phases'} title={what === 'phases' ? 'Copy takes one picture: pick Whole map or Overview' : undefined} onclick={copyOut}
							>{COPY_LABEL[format]}</button
						>
						<button type="button" class="primary" disabled={busy} onclick={saveOut}>Save .{format}</button>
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
		width: min(1180px, 100%);
		max-height: calc(100vh - 48px);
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
		grid-template-columns: minmax(0, 1fr) 340px;
		min-height: 0;
		flex: 1;
	}
	.preview {
		display: grid;
		place-items: center;
		padding: 24px;
		overflow: auto;
		min-height: 320px;
	}
	.preview :global(svg) {
		max-width: 100%;
		max-height: calc(100vh - 160px);
		height: auto;
	}
	.side {
		display: flex;
		flex-direction: column;
		gap: 16px;
		padding: 18px 20px;
		border-left: 1px solid var(--rule);
		overflow-y: auto;
	}
	.row {
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.duo {
		display: flex;
		flex-wrap: wrap;
		gap: 16px 28px;
	}
	.duo:empty {
		display: none;
	}
	.lbl {
		font-size: 12px;
		font-weight: 600;
		color: var(--ink-2);
	}
	.segmented {
		align-self: flex-start;
	}
	.checks {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 6px 10px;
	}
	.check {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 13px;
	}
	.check input {
		accent-color: var(--route);
	}
	.dest {
		margin: 0;
		padding: 0;
		border: 0;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.dest legend {
		margin-bottom: 6px;
		font-size: 12px;
		font-weight: 600;
		color: var(--ink-2);
	}
	.foot {
		margin-top: auto;
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	/* Up to four styles share the row (B46) */
	.styles {
		align-self: stretch;
		display: flex;
	}
	.styles button {
		flex: 1 1 auto;
		justify-content: center;
		padding-left: 8px;
		padding-right: 8px;
	}
	.format {
		align-self: stretch;
		display: flex;
	}
	.format button {
		flex: 1;
		justify-content: center;
	}
	.pair {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 8px;
	}
	.pair button {
		justify-content: center;
	}
	.check-btn {
		align-self: flex-start;
		padding: 5px 9px;
		border: 0;
		border-radius: 6px;
		background: var(--signal-soft-2);
		color: var(--signal-ink);
		font: inherit;
		font-size: 12.5px;
		font-weight: 600;
		cursor: pointer;
	}
	.check-btn:hover {
		background: var(--signal-soft-3);
	}
	.check-list {
		padding-bottom: 14px;
		border-bottom: 1px solid var(--rule);
	}
	.drawing {
		margin: 0;
		font-size: 13px;
		color: var(--ink-2);
	}
	.note {
		margin: 0;
		font-size: 12px;
		line-height: 1.4;
		color: var(--ink-2);
	}
	/* Readability on a slide (B14): amber like the map check button when names print under 10 pt */
	.readable {
		margin: 0;
		font-size: 12.5px;
		line-height: 1.45;
		color: var(--ink-2);
	}
	.readable.small {
		padding: 7px 9px;
		border-radius: 6px;
		background: var(--signal-soft-2);
		color: var(--signal-ink);
		font-weight: 600;
	}
	.all-clear,
	.check-intro {
		margin: 0;
		font-size: 12.5px;
		line-height: 1.45;
		color: var(--ink-2);
	}
	.issues {
		max-height: 220px;
		margin-top: 8px;
		overflow-y: auto;
	}
	h4 {
		margin: 8px 0 4px;
		font-size: 12px;
		font-weight: 600;
		color: var(--ink-2);
	}
	.issues ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.issue {
		display: block;
		width: 100%;
		padding: 6px 8px;
		border: 0;
		border-left: 3px solid var(--rule-strong);
		border-radius: 0 6px 6px 0;
		background: transparent;
		color: var(--ink);
		font: inherit;
		font-size: 12.5px;
		line-height: 1.4;
		text-align: left;
		cursor: pointer;
	}
	.issue:hover {
		background: var(--route-soft);
		border-left-color: var(--route);
	}
	button:disabled {
		opacity: 0.55;
		cursor: default;
	}
	button:focus-visible,
	input:focus-visible {
		outline: 2px solid var(--route);
		outline-offset: 2px;
	}
	@media (max-width: 860px) {
		.body {
			grid-template-columns: 1fr;
			overflow-y: auto;
		}
		.side {
			border-left: 0;
			border-top: 1px solid var(--rule);
			overflow: visible;
		}
	}
</style>
