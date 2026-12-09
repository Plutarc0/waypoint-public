<script lang="ts">
	import { flushSync, onMount, tick, untrack } from 'svelte';
	import {
		SvelteFlow,
		Background,
		BackgroundVariant,
		Controls,
		ControlButton,
		MiniMap,
		ConnectionLineType,
		ConnectionMode,
		PanOnScrollMode,
		SelectionMode,
		ViewportPortal,
		useSvelteFlow,
		type Node,
		type Edge,
		type OnConnectEnd,
		type OnConnectStart,
		type OnMove
	} from '@xyflow/svelte';

	import StepNode from './nodes/StepNode.svelte';
	import LaneNode from './nodes/LaneNode.svelte';
	import Library from './Library.svelte';
	import Palette from './Palette.svelte';
	import type CanvasBandsType from './CanvasBands.svelte';
	import { addPhaseWidth, bandAt, sameBand, HIT_PX, type Band, type BandFrame } from '$lib/bands';
	import { isDefaultPhaseName, renumberPhaseNames } from '$lib/phase-names';
	import { fitIntoFree } from '$lib/viewfit';
	import ShapeKey from './ShapeKey.svelte';
	import FindStep from './FindStep.svelte';
	import type { MapIssue } from '$lib/check';
	import QuickAdd from './QuickAdd.svelte';
	import Overview from './Overview.svelte';
	import { phaseCards as buildPhaseCards } from '$lib/overview';
	import PathPanel from './PathPanel.svelte';
	import PhaseNode from './nodes/PhaseNode.svelte';
	import { computePath, describePath } from '$lib/paths';
	import FlowEdge from './edges/FlowEdge.svelte';

	import { ui, actions, setNotation, applyTheme, toggleTheme, followWindowsTheme, setOutlineOpen, setKeyOpen, setMinimapOpen, setLoopBacks, setBpmnJoins, setTopbarHidden } from '$lib/state.svelte';
	import { createStore, type ProcessStore } from '$lib/storage';
	import { LocalStore, BROWSER_SAVE_WARNING, browserChosen, chooseBrowser } from '$lib/storage/local';
	import {
		FolderStore,
		folderSupported,
		forgetFolder,
		pickFolder,
		rememberFolder,
		rememberedFolder
	} from '$lib/storage/folder';
	import { colourFor, laneIndexByStep, stepNumbers, THEMES, INFO_SIZE } from '$lib/infographic';
	import { arrowRoutes, asideFor, type DrawnRoute } from '$lib/export/arrows';
	import { backEdges, ranks } from '$lib/graph';
	import {
		COL_W,
		GRID_X0,
		colCentre,
		colLeft,
		fitGridFrame,
		columnAtX,
		columnOf,
		emptyColumns,
		insertColumn,
		linkInOrder,
		movePhase,
		nearestFreeColumn,
		occupant,
		removeEmptyColumns,
		snapToColumnBoundary,
		snapToGrid,
		spreadAlongRow
	} from '$lib/grid';
	import { connectionsNote, versionLabel, type Version } from '$lib/version';
	import { auth, type AuthUser } from '$lib/integrations/auth';
	import { isPackage } from '$lib/edition';
	import { toProcessJson, parseProcessJson } from '$lib/export/json';
	import { createSampleMap, createBlankMap } from '$lib/sample';
	import { History, Recorder, readSnapshot, restoreEdges, restoreNodes, snapshotOf } from '$lib/history';
	import { KINDS, DRAG_TYPE, isStepKind } from '$lib/kinds';
	import {
		EDGE_DEFAULTS,
		LANE_H,
		laneTint,
		nextTint,
		STATUS_LABEL,
		download,
		errorText,
		laneAt,
		laneNode,
		lanesOf,
		sizeOf,
		slug,
		snap,
		stepNode,
		makeEdge,
		phaseNode,
		phasesOf,
		phaseAt,
		phaseLetter,
		PHASE_HEAD,
		MIN_PHASE_W,
		LANE_W,
		summary,
		uid
	} from '$lib/util';
	import { isRealChange, asCopy, MovedAwayError, TwoFilesError, twoFilesText, canonical, mapsWorthCopying, copyQuestion, archiveFailText } from '$lib/newmap';
	import type { LaneData, PhaseData, SavedPath, ProcessMap, ProcessMeta, ProcessSummary, StepData, StepKind } from '$lib/types';

	const nodeTypes = { step: StepNode, lane: LaneNode, phase: PhaseNode };
	// Replaces the built-in arrow so saved maps get label editing and the arrow toolbar
	const edgeTypes = { smoothstep: FlowEdge };
	let store = $state.raw<ProcessStore>(createStore());
	const { screenToFlowPosition, flowToScreenPosition, setViewport, setCenter, getZoom, getViewport } = useSvelteFlow();
	const MIN_ZOOM = 0.2;
	const MAX_ZOOM = 2;
	/** R12 (Andre, 2026-12-07): the smallest zoom a map opens at, so its text stays readable; Fit view still shows it all */
	const OPEN_ZOOM = 0.8;
	const canUseFolder = folderSupported();
	/** A remembered folder that needs the user's permission again after a restart */
	let folderToReconnect = $state.raw<FileSystemDirectoryHandle | null>(null);
	/** Review point 4: first start of a released copy in Chrome or Edge asks where maps go, a folder first */
	let chooseStorage = $state(false);
	let infographicOpen = $state(false);
	let mermaidOpen = $state(false);

	// Canvas state (raw: replaced wholesale on each change, as Svelte Flow expects)
	let nodes = $state.raw<Node[]>([]);
	let edges = $state.raw<Edge[]>([]);

	let meta = $state<ProcessMeta | null>(null);
	let maps = $state<ProcessSummary[]>([]);
	let user = $state<AuthUser | null>(null);
	let needsSignIn = $state(false);
	let ready = $state(false);
	let saveState = $state<'idle' | 'saving' | 'saved' | 'error'>('idle');
	let toast = $state<string | null>(null);
	let libraryOpen = $state(window.innerWidth > 900);
	let fileOpen = $state(false);
	/** Find step (B14b): where its box sits, or null when closed */
	let findAt = $state<{ left: number; top: number } | null>(null);
	let findBtn = $state<HTMLButtonElement>();
	let canvasEl = $state<HTMLElement>();
	let importEl = $state<HTMLInputElement>();

	const lanes = $derived(lanesOf(nodes));
	const steps = $derived(nodes.filter((n) => n.type === 'step'));
	const phases = $derived(phasesOf(nodes));
	const selectedNode = $derived(steps.find((n) => n.selected) ?? null);
	const selectedEdge = $derived(edges.find((e) => e.selected) ?? null);
	// Other maps in this folder, for a sub-process's Linked map chip (B52)
	$effect(() => {
		const id = meta?.id;
		ui.mapChoices = maps.filter((m) => m.id !== id).map((m) => ({ id: m.id, title: m.title || 'Untitled process' }));
	});
	/** Process details pop-over from the title (B52, J A): where it opens, or null */
	let procAt = $state<{ left: number; top: number } | null>(null);
	function toggleProc(e: MouseEvent) {
		if (procAt) return void (procAt = null);
		const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
		procAt = { left: Math.max(8, Math.min(r.left - 8, window.innerWidth - 328)), top: r.bottom + 8 };
	}

	const integrations = $derived([
		{
			label: 'Microsoft sign-in',
			on: auth.mode === 'entra' && !!user,
			state:
				auth.mode === 'entra'
					? user
						? `Signed in as ${user.name}`
						: 'Set up, not signed in'
					: 'Not set up'
		},
		{
			label: 'Storage',
			on: store.kind !== 'local',
			state:
				store.kind === 'sharepoint'
					? 'SharePoint list'
					: store instanceof FolderStore
						? `Folder: ${store.dir.name}`
						: 'This browser only'
		}
		// The colleague package (B33) has no sign-in, so only Storage is listed
	].filter((i) => !isPackage || i.label === 'Storage'));

	/**
	 * How far the top bar is shortened to fit (B37): 0 full; 1 the dev label short; 2 also "Saved"
	 * for "All changes saved"; 3 also a narrower least width for the title. The title box shrinks
	 * first at every level. "Not saved" and "Saving…" are never shortened.
	 */
	let topFit = $state(0);
	const saveLabel = $derived(
		{ idle: '', saving: 'Saving…', saved: topFit >= 2 ? 'Saved' : 'All changes saved', error: 'Not saved' }[saveState]
	);

	// Facts the canvas toolbars need: lanes, each step's lane, how much is selected
	$effect(() => {
		// B84: each of these changes in place, key by key, so a card rereads only what changed for it
		const laneList = lanes.map((l) => ({ id: l.id, label: (l.data as LaneData).label }));
		const nowLanes = untrack(() => ui.lanes);
		if (laneList.length !== nowLanes.length || laneList.some((l, i) => l.id !== nowLanes[i].id || l.label !== nowLanes[i].label)) ui.lanes = laneList;
		// B82: a card finds its lane's name by id, not by searching the lanes
		patchRecord(ui.laneLabel, Object.fromEntries(laneList.map((l) => [l.id, l.label])));
		ui.phases = phases.map((p) => ({ id: p.id, label: (p.data as PhaseData).label }));
		const of: Record<string, string | null> = {};
		for (const s of steps) of[s.id] = laneAt(lanes, s)?.id ?? null;
		patchRecord(ui.laneIdOf, of);
		// Start and end names stay clear of the lane name strip (52 px) with 6 px to spare (B26)
		const room: Record<string, number> = {};
		for (const s of steps) {
			const k = (s.data as StepData).kind;
			if (k !== 'start' && k !== 'end') continue;
			const lane = lanes.find((l) => l.id === of[s.id]);
			if (lane) room[s.id] = s.position.x + INFO_SIZE[k].w / 2 - (lane.position.x + 52 + 6);
		}
		patchRecord(ui.nameRoom, room);
		ui.selectedCount = steps.filter((s) => s.selected).length + edges.filter((e) => e.selected).length;
	});
	// B75: the hovered card and the selected cards draw their arrows above their pills
	let hoverStep = $state<string | null>(null);
	$effect(() => {
		const l: Record<string, true> = {};
		for (const s of steps) if (s.selected) l[s.id] = true;
		if (hoverStep) l[hoverStep] = true;
		patchRecord(ui.lifted, l);
	});
	/**
	 * B84: change a record in `ui` in place, key by key (removed keys deleted unless `prune` is
	 * false), so a reader of one key reruns only when that key's value changes
	 */
	function patchRecord<T>(target: Record<string, T>, next: Record<string, T>, eq: (a: T, b: T) => boolean = (a, b) => a === b, prune = true) {
		untrack(() => {
			if (prune) for (const k of Object.keys(target)) if (!(k in next)) delete target[k];
			for (const k in next) if (!(k in target) || !eq(target[k], next[k])) target[k] = next[k];
		});
	}
	const samePoint = (p?: { x: number; y: number }, q?: { x: number; y: number }) => (!p && !q) || (!!p && !!q && p.x === q.x && p.y === q.y);
	/** B84: two routes draw the same line and label */
	const sameRoute = (a: DrawnRoute, b: DrawnRoute) =>
		a.ss === b.ss && a.ts === b.ts && samePoint(a.s, b.s) && samePoint(a.t, b.t) && samePoint(a.label, b.label) &&
		a.pts.length === b.pts.length && a.pts.every((p, i) => samePoint(p, b.pts[i]));
	// A shape that was deleted or swapped out cannot stay in typing mode
	$effect(() => {
		const id = ui.editingId;
		if (id && !nodes.some((n) => n.id === id) && !edges.some((e) => e.id === id)) {
			untrack(() => (ui.editingId = null));
		}
	});

	// Infographic view: lane colours and step numbers, recomputed as the map changes
	const grid = $derived(!!meta?.grid);
	// Each is replaced only when its content changes: a new object re-renders every card or
	// re-routes every arrow, which a selection or a drag would otherwise do on every frame (B48)
	const sameRecord = <T,>(a: Record<string, T>, b: Record<string, T>, eq: (x: T, y: T) => boolean = (x, y) => x === y) => {
		const ka = Object.keys(a);
		return ka.length === Object.keys(b).length && ka.every((k) => k in b && eq(a[k], b[k]));
	};
	$effect(() => {
		// R11: not on every frame of a card drag; worked out again on the drop
		if (ui.dragging) return;
		const laneOf = laneIndexByStep(nodes);
		const numberOf = stepNumbers(nodes, edges, grid);
		// Loop-backs are dotted with a return ring, or drawn as two stubs with Jump (B10)
		const back: Record<string, true> = Object.fromEntries([...backEdges(nodes, edges)].map((id) => [id, true as const]));
		untrack(() => {
			if (!sameRecord(laneOf, ui.laneOf)) ui.laneOf = laneOf;
			if (!sameRecord(numberOf, ui.numberOf)) ui.numberOf = numberOf;
			if (!sameRecord(back, ui.backEdges)) ui.backEdges = back;
		});
	});
	$effect(() => {
		ui.grid = grid;
	});
	// Arrows (B11, B11b): every route as the picture in this view draws it, all arrows routed
	// together. Worked out again only when something an arrow depends on changes, not on a selection.
	// B77 (D106): while a card is dragged, one routing pass per frame; the full routing runs once on the drop
	let routeKey = '';
	$effect(() => {
		const plain = ui.notation === 'infographic' ? null : ui.notation;
		const jump = ui.loopBacks === 'jump';
		const quick = ui.dragging;
		const key = [
			ui.notation,
			jump,
			quick,
			...nodes.map((n) => {
				const d = n.data as StepData;
				const { w, h } = sizeOf(n);
				return `${n.id} ${n.type} ${n.position.x} ${n.position.y} ${w} ${h} ${n.width ?? ''} ${n.height ?? ''} ${n.type === 'step' ? `${d.kind} ${d.label} ${d.shortLabel ?? ''}` : ''}`;
			}),
			...edges.map((e) => `${e.id} ${e.source} ${e.sourceHandle} ${e.target} ${e.targetHandle} ${e.label ?? ''}`)
		].join('\n');
		if (key === routeKey) return;
		routeKey = key;
		// Fix (Andre, 2026-12-07: opening his 47-card map stalled): a map opening has its cards measured one at a time, each a new key; outside a drag the
		// routing waits until the changes settle (ROUTE_SETTLE ms after the last), so it runs once, not once per card
		clearTimeout(routeTimer);
		cancelAnimationFrame(routeFrame);
		// R11: a mouse can report moves faster than the screen draws; a drag reroutes at most once per frame
		if (quick) routeFrame = requestAnimationFrame(() => untrack(() => routeNow(plain, jump, quick)));
		else routeTimer = setTimeout(() => untrack(() => routeNow(plain, jump, quick)), ROUTE_SETTLE);
	});
	const ROUTE_SETTLE = 60;
	let routeTimer: ReturnType<typeof setTimeout> | undefined;
	let routeFrame = 0;
	$effect(() => () => {
		clearTimeout(routeTimer);
		cancelAnimationFrame(routeFrame);
	});
	function routeNow(plain: 'simple' | 'bpmn' | null, jump: boolean, quick: boolean) {
		const asideSet = asideFor(nodes, edges, plain);
		// B83 (D112): while dragging, only the lines touching the dragged cards reroute (one pass, B77); the others
		// keep their routes until the drop, when everything is routed again
		const moving = quick ? new Set(nodes.filter((n) => n.dragging).map((n) => n.id)) : null;
		const only = moving?.size ? new Set(edges.filter((e) => moving.has(e.source) || moving.has(e.target)).map((e) => e.id)) : undefined;
		const fresh = Object.fromEntries(arrowRoutes(nodes, edges, plain, jump, undefined, { quick, aside: asideSet, only }));
		const routes = only ? { ...untrack(() => ui.routes), ...fresh } : fresh;
		const aside: Record<string, true> = Object.fromEntries([...asideSet].map((id) => [id, true as const]));
		// B84: only the lines whose route changed are updated (a drag frame keeps every other line as it is)
		patchRecord(ui.routes, fresh, sameRoute, !only);
		untrack(() => {
			if (!sameRecord(aside, ui.nameAside)) ui.nameAside = aside;
		});
	}
	const info = $derived(ui.notation === 'infographic');
	const infoTheme = $derived(THEMES[ui.infoTheme]);
	// Follows Windows at start and while open; the top-bar toggle switches for this session (B66)
	$effect(() => {
		applyTheme();
		const mq = matchMedia('(prefers-color-scheme: dark)');
		const follow = () => followWindowsTheme();
		mq.addEventListener('change', follow);
		return () => mq.removeEventListener('change', follow);
	});

	// Selection: a lane and a step are never selected at the same time ----------
	$effect(() => {
		if (selectedNode || selectedEdge) {
			ui.selectedLaneId = null;
			ui.selectedPhaseId = null;
		}
	});
	$effect(() => {
		if (!ui.selectedLaneId && !ui.selectedPhaseId) return;
		untrack(() => {
			if (nodes.some((n) => n.selected)) nodes = nodes.map((n) => (n.selected ? { ...n, selected: false } : n));
			if (edges.some((e) => e.selected)) edges = edges.map((e) => (e.selected ? { ...e, selected: false } : e));
		});
	});

	// Autosave -------------------------------------------------------------------
	let lastSaved = '';
	let saveTimer: ReturnType<typeof setTimeout> | undefined;
	/** A new map not saved yet, as it started: saved on its first real change only (B28) */
	let unsavedStart = $state.raw<ProcessMap | null>(null);
	/** The open map whose file was moved or deleted outside Waypoint: not saved until the user says so (B28) */
	let movedId = $state<string | null>(null);
	/** The open map is held by more than one file: nothing is written, and the bar says so until one is left (B36) */
	let twoFiles = $state<{ id: string; text: string } | null>(null);
	/** Maps that more than one file holds, marked in the process list until one is left (B36) */
	let twoFileIds = $state<string[]>([]);
	/** The open map as its file held it when opened or last saved: tells whether the file left after two is that one (B36) */
	let fileContent = '';
	/** The process list has been read at least once (so an empty list means an empty folder) */
	let loaded = $state(false);

	function serialise(): ProcessMap | null {
		if (!meta) return null;
		return {
			...$state.snapshot(meta),
			schema: 1,
			// eslint-disable-next-line @typescript-eslint/no-unused-vars
			nodes: nodes.map(({ selected, dragging, measured, ...n }) => n as Node),
			// eslint-disable-next-line @typescript-eslint/no-unused-vars
			edges: edges.map(({ selected, ...e }) => e as Edge)
		};
	}
	const fingerprint = (m: ProcessMap) => JSON.stringify({ ...m, updatedAt: '' });

	let pending: ProcessMap | null = null;

	// B82: a selection change alone is no edit, so it takes no history snapshot and no autosave
	// serialise or fingerprint. Svelte Flow selects by copying the node or edge with only
	// `selected` changed (and `dragging` and `measured` are not saved), so a shallow compare finds it
	let contentRev = $state(0);
	let seenNodes: Node[] = [];
	let seenEdges: Edge[] = [];
	const UI_KEYS = new Set(['selected', 'dragging', 'measured']);
	const sameContent = <T extends object>(a: T[], b: T[]) =>
		a.length === b.length &&
		a.every((x, i) => {
			const y = b[i];
			if (x === y) return true;
			const xr = x as Record<string, unknown>;
			const yr = y as Record<string, unknown>;
			for (const k of new Set([...Object.keys(xr), ...Object.keys(yr)])) if (!UI_KEYS.has(k) && xr[k] !== yr[k]) return false;
			return true;
		});
	$effect.pre(() => {
		const n = nodes;
		const e = edges;
		const same = sameContent(n, seenNodes) && sameContent(e, seenEdges);
		seenNodes = n;
		seenEdges = e;
		if (!same) untrack(() => contentRev++);
	});

	$effect(() => {
		if (!ready) return;
		void contentRev;
		// R11: a card drag changes the map on every frame; it is saved once, on the drop
		if (ui.dragging) return;
		void $state.snapshot(meta);
		const map = untrack(serialise);
		// Always cancel the previous timer first, so an undone edit is never saved
		clearTimeout(saveTimer);
		if (!map) {
			pending = null;
			return;
		}
		// A new map waits for its first real change; a moved-away map waits for "Save it again"
		const start = unsavedStart;
		if ((start && start.id === map.id && !isRealChange(start, map)) || movedId === map.id || twoFiles?.id === map.id) {
			pending = null;
			untrack(() => {
				if (saveState === 'saving') saveState = 'idle';
			});
			return;
		}
		const fp = fingerprint(map);
		if (fp === lastSaved) {
			pending = null;
			untrack(() => {
				if (saveState === 'saving') saveState = 'saved';
			});
			return;
		}
		saveState = 'saving';
		pending = map;
		saveTimer = setTimeout(() => void commit(map, fp), 600);
	});

	async function commit(map: ProcessMap, fp: string, opts: { create?: boolean } = {}) {
		pending = null;
		const toSave = { ...map, updatedAt: new Date().toISOString() };
		savesRunning++;
		try {
			// A re-read of the folder is running: wait for it, as it may find a second file for this map (B36)
			while (refreshRun) await refreshRun;
			if (twoFiles?.id === toSave.id) {
				saveState = 'error';
				return;
			}
			// Only a new map's first save may create a file here; everything else needs its file (B28)
			await store.save(toSave, { create: opts.create || unsavedStart?.id === toSave.id });
			lastSaved = fp;
			saveState = 'saved';
			if (unsavedStart?.id === toSave.id) unsavedStart = null;
			if (movedId === toSave.id) movedId = null;
			if (twoFiles?.id === toSave.id) twoFiles = null;
			if (meta?.id === toSave.id) fileContent = canonical(toSave);
			upsertSummary(toSave);
			// Exports show this date ("updated 3 Dec 2026"); not part of undo or the save fingerprint
			if (meta?.id === toSave.id) meta = { ...meta, updatedAt: toSave.updatedAt };
		} catch (err) {
			saveState = 'error';
			if (err instanceof MovedAwayError) {
				// Do not recreate it; stop saving this map until the user asks (B28)
				movedId = toSave.id;
				return;
			}
			// Two files with one id: the message says which, and nothing was written (B28 fix-up 2).
			// It stays on the canvas, and saving waits, until only one file is left (B36)
			if (err instanceof TwoFilesError) {
				if (err.files.length > 1) {
					twoFiles = { id: toSave.id, text: err.message };
					// Its files are there, so it is no longer "moved away": this message is the one that applies
					if (movedId === toSave.id) movedId = null;
				} else showToast(err.message);
				return;
			}
			showToast(`Changes could not be saved: ${errorText(err)}`);
		} finally {
			savesRunning--;
		}
	}

	/**
	 * Coming back to the window re-reads the folder (B28 fix-up), so files moved away in File
	 * Explorer leave the list and files moved back show up. Skipped while a save is waiting or
	 * running. The open map stays listed even when its file is gone (it shows the moved bar), and
	 * so does an unsaved new map.
	 */
	let savesRunning = 0;
	/** The folder re-read under way, if any: saves wait for it (B36) */
	let refreshRun: Promise<void> | null = null;
	function refreshList() {
		if (store.kind !== 'folder' || !loaded || refreshRun || importAsk || pending || savesRunning) return;
		refreshRun = rereadFolder().finally(() => (refreshRun = null));
	}
	async function rereadFolder() {
		const from = store;
		let leftOne = false;
		try {
			const fresh = await from.list();
			if (store !== from) return;
			const openId = meta?.id;
			const keep = maps.filter((m) => m.id === openId && !fresh.some((f) => f.id === m.id));
			maps = [...keep, ...fresh];
			if (from instanceof FolderStore) twoFileIds = from.twoFileIds();
			// Two files with the open map's id: never pick one by chance; say so until one is left (B36)
			if (openId && from instanceof FolderStore) {
				const holders = from.holders(openId);
				if (holders.length > 1) {
					twoFiles = { id: openId, text: twoFilesText(holders) };
					if (movedId === openId) movedId = null;
					saveState = 'error';
				} else if (twoFiles?.id === openId) {
					twoFiles = null;
					leftOne = true;
				}
			}
		} catch {
			// The folder could not be read just now; the list stays as it was
		}
		// Not awaited: its save waits for this re-read to finish
		if (leftOne) void afterTwoFiles(from);
	}

	/**
	 * Only one file holds the open map again (B36). If it is the file Waypoint had open, edits
	 * made meanwhile are saved into it. If it is the other one (the user kept that version), it is
	 * opened as it is, so the canvas never writes over the version the user chose.
	 */
	async function afterTwoFiles(from: ProcessStore) {
		const id = meta?.id;
		if (!id) return;
		const onDisk = await from.get(id).catch(() => null);
		const map = serialise();
		if (!map || meta?.id !== id) return;
		if (onDisk && canonical(onDisk) !== fileContent) {
			const changed = fingerprint(map) !== lastSaved;
			upsertSummary(onDisk);
			load(onDisk);
			showToast(`Opened “${onDisk.title || 'Untitled process'}” as the one file left holds it.${changed ? ' Changes made while two files held this map were not kept.' : ''}`);
			return;
		}
		if (fingerprint(map) !== lastSaved) await commit(map, fingerprint(map));
		else saveState = 'saved';
	}

	/** Two files hold the open map and it has changes that could not be saved: ask before they are dropped (B36) */
	function dropHeldChanges(): boolean {
		const map = serialise();
		if (!map || twoFiles?.id !== map.id || fingerprint(map) === lastSaved) return true;
		return confirm(`Two files hold “${map.title || 'Untitled process'}”, so your latest changes to it are not saved.\n\nLeave it anyway? Those changes will be lost.`);
	}

	/** "Save it again" after the open map's file was moved or deleted outside Waypoint */
	async function saveAgain() {
		const map = serialise();
		if (!map) return;
		await commit(map, fingerprint(map), { create: true });
		if (!movedId) showToast(`Saved again in ${store.name}.`);
	}

	/** Drops a new map that was never saved (nothing was written, so nothing to remove) */
	function dropUnsaved() {
		const start = unsavedStart;
		if (!start) return;
		unsavedStart = null;
		maps = maps.filter((m) => m.id !== start.id);
	}

	/** Saves any edit still waiting on the timer, e.g. before switching maps. */
	async function flush() {
		if (!pending) return;
		clearTimeout(saveTimer);
		const p = pending;
		await commit(p, fingerprint(p));
	}

	// Undo and redo -------------------------------------------------------------------
	// One snapshot per committed change. History belongs to the open map and is
	// reset whenever another map is loaded, so undo never reaches into another map.
	const history = new History();
	let historyTick = $state(0);
	const canUndo = $derived.by(() => {
		void historyTick;
		return history.canUndo;
	});
	const canRedo = $derived.by(() => {
		void historyTick;
		return history.canRedo;
	});

	function recordNow() {
		if (!ready || !meta) return;
		if (history.record(snapshotOf(meta, nodes, edges))) historyTick++;
	}
	const recorder = new Recorder(recordNow);

	// Any change to the map's content may become a history entry; the recorder
	// waits for drags and typing to finish so one gesture is one step
	$effect(() => {
		if (!ready || !meta) return;
		void contentRev;
		untrack(() => recorder.changed());
	});

	function resetHistory() {
		recorder.cancel();
		history.reset(meta ? snapshotOf(meta, nodes, edges) : '');
		historyTick++;
	}

	function applySnapshot(s: string) {
		if (!meta) return;
		const snap = readSnapshot(s);
		nodes = restoreNodes(snap.nodes, nodes);
		edges = restoreEdges(snap.edges, edges);
		meta = { ...meta, ...snap.meta, paths: snap.meta.paths ?? undefined, grid: snap.meta.grid || undefined };
		ui.editingId = null;
		quickAdd = null;
		if (ui.selectedLaneId && !nodes.some((n) => n.id === ui.selectedLaneId)) ui.selectedLaneId = null;
		if (ui.selectedPhaseId && !nodes.some((n) => n.id === ui.selectedPhaseId)) ui.selectedPhaseId = null;
		if (focusId && !nodes.some((n) => n.id === focusId)) focusId = null;
		if (activePathId && !meta.paths?.some((p) => p.id === activePathId)) activePathId = null;
	}

	function undo() {
		recorder.settle();
		const s = history.undo();
		if (s === null) return;
		applySnapshot(s);
		historyTick++;
	}

	function redo() {
		recorder.settle();
		const s = history.redo();
		if (s === null) return;
		applySnapshot(s);
		historyTick++;
	}

	onMount(() => {
		const down = () => recorder.pointerDown();
		const up = () => recorder.pointerUp();
		const input = () => recorder.input();
		// Removing a focused name box fires focusout while Svelte is still tearing it
		// down, where state must not change: record just after
		const out = () => queueMicrotask(() => recorder.focusOut());
		window.addEventListener('pointerdown', down, true);
		window.addEventListener('pointerup', up, true);
		window.addEventListener('pointercancel', up, true);
		window.addEventListener('blur', up);
		window.addEventListener('input', input, true);
		window.addEventListener('focusout', out, true);
		const back = () => void refreshList();
		const shown = () => document.visibilityState === 'visible' && void refreshList();
		window.addEventListener('focus', back);
		document.addEventListener('visibilitychange', shown);
		return () => {
			window.removeEventListener('focus', back);
			document.removeEventListener('visibilitychange', shown);
			recorder.cancel();
			window.removeEventListener('pointerdown', down, true);
			window.removeEventListener('pointerup', up, true);
			window.removeEventListener('pointercancel', up, true);
			window.removeEventListener('blur', up);
			window.removeEventListener('input', input, true);
			window.removeEventListener('focusout', out, true);
		};
	});

	function upsertSummary(m: ProcessMap) {
		const s = summary(m);
		maps = [s, ...maps.filter((x) => x.id !== m.id)];
	}

	// Loading ----------------------------------------------------------------------
	onMount(() => {
		(async () => {
			try {
				user = await auth.init();
			} catch {
				user = null;
			}
			if (store.kind === 'sharepoint' && !user) {
				needsSignIn = true;
				return;
			}
			if (store.kind === 'local' && canUseFolder) {
				const handle = await rememberedFolder();
				if (handle) {
					const permission = await handle.queryPermission({ mode: 'readwrite' }).catch(() => 'denied' as const);
					if (permission === 'granted') {
						store = new FolderStore(handle);
					} else {
						// Edge needs a click before it can grant access again
						folderToReconnect = handle;
						return;
					}
				} else if (isPackage && !browserChosen()) {
					chooseStorage = true;
					return;
				}
			}
			await loadLibrary();
		})();
		return () => clearTimeout(saveTimer);
	});

	async function loadLibrary() {
		try {
			maps = await store.list();
			twoFileIds = store instanceof FolderStore ? store.twoFileIds() : [];
			loaded = true;
			const firstVisit = maps.length === 0;
			if (maps.length === 0) {
				// The worked example only goes into the browser on a first visit. An empty folder
				// stays empty: the canvas offers "New process" and "Import a file" (B28)
				if (store.kind !== 'local') return;
				const first = createSampleMap();
				await store.save(first);
				maps = [summary(first)];
			}
			const wanted = new URLSearchParams(window.location.search).get('map');
			// A map that two files hold does not open (B36): start with the next one instead
			const order = [...(wanted && maps.some((m) => m.id === wanted) ? [wanted] : []), ...maps.map((m) => m.id)];
			const firstId = order.find((id) => !twoFileIds.includes(id)) ?? order[0];
			// Calm canvas (B35): with a map open the list stays out of the way, except on a first visit,
			// where the worked example was just made and the list shows what Waypoint holds. It closes
			// before the map opens, so the map is framed for the canvas it will have.
			const listWas = libraryOpen;
			if (!firstVisit) libraryOpen = false;
			await openMap(firstId);
			if (!meta) libraryOpen = listWas;
		} catch (err) {
			showToast(`Process maps could not be loaded: ${errorText(err)}`);
		}
	}

	/** Maps opened from a sub-process, oldest first: the breadcrumb's way back (B12) */
	let trail = $state<{ id: string; title: string }[]>([]);
	/** Maps in the open folder with a sub-process linked to this map (B12) */
	let usedIn = $state<{ id: string; title: string }[]>([]);

	async function openMap(id: string, keepTrail = false) {
		if (meta?.id === id) return;
		if (!dropHeldChanges()) return;
		try {
			await flush();
			// Opening another map drops a new one that never had a real change, without asking
			if (unsavedStart && meta?.id === unsavedStart.id) dropUnsaved();
			const m = await store.get(id);
			if (!m) {
				// Its file was moved or deleted outside Waypoint: take it off the list (B28)
				const gone = maps.find((x) => x.id === id);
				maps = maps.filter((x) => x.id !== id);
				showToast(`“${gone?.title || 'That process'}” was moved or deleted outside Waypoint, so it is no longer in the list.`);
				return;
			}
			load(m);
			if (!keepTrail) trail = [];
		} catch (err) {
			// Two files hold that map: open neither, so no edit goes to one of them by chance (B36).
			// Its row in the list keeps saying so until one file is left
			if (err instanceof TwoFilesError) {
				if (!twoFileIds.includes(id)) twoFileIds = [...twoFileIds, id];
				showToast(err.message);
				return;
			}
			showToast(`That process map could not be opened: ${errorText(err)}`);
		}
	}

	function load(m: ProcessMap) {
		ready = false;
		clearTimeout(saveTimer);
		twoFiles = null;
		fileContent = canonical(m);
		// eslint-disable-next-line @typescript-eslint/no-unused-vars
		const { nodes: n, edges: e, schema, ...rest } = m;
		meta = rest;
		nodes = syncFrame(n);
		edges = e;
		ui.selectedLaneId = null;
		ui.selectedPhaseId = null;
		ui.view = 'map';
		focusId = null;
		pathChoices = {};
		activePathId = null;
		lastSaved = fingerprint(serialise()!);
		saveState = 'idle';
		ready = true;
		// A new map starts with an empty history: undo never reaches into the previous map
		resetHistory();
		fitToSteps();
	}

	/**
	 * Frames the steps rather than the full-width lanes, once they have been measured,
	 * with the lane names on the left and the phase names on top.
	 */
	async function fitToSteps(minZoom = OPEN_ZOOM) {
		await tick();
		let frames = 0;
		let lastWidth = -1;
		requestAnimationFrame(function fit() {
			// Wait (up to about half a second) until every step has its real size, and until the
			// canvas has stopped changing width (the process list closing slides for 0.2 s, B35)
			const width = canvasEl?.getBoundingClientRect().width ?? 0;
			const settling = width !== lastWidth;
			lastWidth = width;
			if ((steps.some((s) => !s.measured?.width) || settling) && frames++ < 30) {
				requestAnimationFrame(fit);
				return;
			}
			const b = stepBounds(steps);
			if (!b) return;
			let x0 = b.x, y0 = b.y;
			const x1 = b.x + b.width, y1 = b.y + b.height;
			// The lane names: each lane's head strip on its left edge
			if (lanes.length) x0 = Math.min(x0, ...lanes.map((l) => l.position.x));
			// The phase names above the lanes
			if (phases.length) {
				x0 = Math.min(x0, phases[0].position.x);
				y0 = Math.min(y0, phases[0].position.y);
			}
			// R12: never below a readable zoom; a map too big for that opens at its start (top left)
			fitFree({ x: x0, y: y0, width: x1 - x0, height: y1 - y0 }, 300, minZoom);
		});
	}

	/**
	 * Moves the view so that `b` (map units) fills the part of the canvas the
	 * "Add to map" panel and the view bar leave free. Only opening a map, "Show all"
	 * and phase focus call this; panels, toggles and window size never refit.
	 */
	function fitFree(b: { x: number; y: number; width: number; height: number }, duration: number, minZoom = MIN_ZOOM) {
		const flow = canvasEl?.querySelector<HTMLElement>('.svelte-flow');
		if (!flow) return;
		const box = flow.getBoundingClientRect();
		const local = (sel: string) => {
			const el = flow.querySelector<HTMLElement>(sel);
			if (!el) return null;
			const r = el.getBoundingClientRect();
			return { x: r.x - box.x, y: r.y - box.y, width: r.width, height: r.height };
		};
		// Calm canvas (B35): the minimap is hidden at rest, so no room is kept for it; the
		// view bar (with Grid) keeps its band at the top, so no phase name sits under it
		const bar = canvasEl?.querySelector<HTMLElement>('.view-pill')?.getBoundingClientRect();
		const v = fitIntoFree(b, { width: box.width, height: box.height }, local('.palette'), null, {
			minZoom,
			maxZoom: MAX_ZOOM,
			top: bar ? Math.max(0, bar.bottom - box.y) : 0
		});
		quietUntil = performance.now() + duration + 200;
		setViewport({ x: v.x, y: v.y, zoom: v.zoom }, { duration });
	}

	async function signIn() {
		try {
			user = await auth.signIn();
			if (needsSignIn && user) {
				needsSignIn = false;
				await loadLibrary();
			}
		} catch (err) {
			showToast(`Sign-in did not complete: ${errorText(err)}`);
		}
	}

	// Library actions --------------------------------------------------------------
	async function createMap() {
		// Review point 4: nothing is saved anywhere until the first-start question is answered
		if (chooseStorage) return showToast('Choose where your maps are saved first.');
		const m = createBlankMap();
		if (!dropHeldChanges()) return;
		try {
			await flush();
			// Held in memory only; saved on its first real change (B28)
			dropUnsaved();
			unsavedStart = m;
			upsertSummary(m);
			load(m);
			// The start opens selected and focused, so the first Tab adds the first task
			const start = steps.find((s) => (s.data as StepData).kind === 'start') ?? steps[0];
			if (start) selectAndFocus(start.id);
		} catch (err) {
			showToast(`The new process could not be created: ${errorText(err)}`);
		}
	}

	/** After the open map left the list: open the next one, or show the empty screen */
	async function afterOpenMapLeft() {
		meta = null;
		nodes = [];
		edges = [];
		if (maps.length) await openMap(maps[0].id);
	}

	async function deleteMap(id: string) {
		// A new map that was never saved: nothing on disk, so just drop it
		if (unsavedStart?.id === id) {
			ready = false;
			clearTimeout(saveTimer);
			pending = null;
			dropUnsaved();
			if (meta?.id === id) await afterOpenMapLeft();
			return;
		}
		const m = maps.find((x) => x.id === id);
		if (!confirm(`Delete “${m?.title || 'Untitled process'}”? This cannot be undone.`)) return;
		try {
			if (meta?.id === id) {
				// Stop autosave so the deleted map cannot be written back
				ready = false;
				clearTimeout(saveTimer);
				pending = null;
			} else {
				await flush();
			}
			await store.remove(id);
			maps = maps.filter((x) => x.id !== id);
			if (meta?.id === id) await afterOpenMapLeft();
			showToast('Process deleted.');
		} catch (err) {
			if (meta) ready = true;
			showToast(`The process could not be deleted: ${errorText(err)}`);
		}
	}

	/**
	 * Archive (B28): the store copies the map, checks the copy and only then removes the
	 * original. The open map's last edits are saved first, so the copy has them.
	 */
	async function archiveMap(id: string) {
		if (!store.archive || unsavedStart?.id === id) return;
		const isOpen = meta?.id === id;
		try {
			await flush();
			if (isOpen) {
				// Stop autosave so the archived map cannot be written back
				ready = false;
				clearTimeout(saveTimer);
				pending = null;
			}
			const where = await store.archive(id);
			maps = maps.filter((x) => x.id !== id);
			if (isOpen) {
				movedId = null;
				await afterOpenMapLeft();
			}
			showToast(`Archived. The map is now in ${where}.`);
		} catch (err) {
			if (isOpen && meta) ready = true;
			showToast(archiveFailText(err, errorText(err)));
		}
	}

	// Steps ------------------------------------------------------------------------
	/** Selects one step and gives it keyboard focus once it is on screen, so Tab and Enter act on it */
	function selectAndFocus(id: string) {
		nodes = nodes.map((n) => (n.id === id ? (n.selected ? n : { ...n, selected: true }) : n.selected ? { ...n, selected: false } : n));
		edges = edges.map((e) => (e.selected ? { ...e, selected: false } : e));
		// A new map's steps are hidden until measured: keep trying for up to about a second
		let frames = 0;
		requestAnimationFrame(function focus() {
			const el = canvasEl?.querySelector<HTMLElement>(`.svelte-flow__node[data-id="${CSS.escape(id)}"]`);
			if (el && el.checkVisibility?.() !== false) el.focus({ preventScroll: true });
			if ((!el || document.activeElement !== el) && frames++ < 60) requestAnimationFrame(focus);
		});
	}

	/** Grid on, nothing selected: the first step in flow order (ties left to right, then top to bottom) */
	function firstStep() {
		const rank = ranks(nodes, edges);
		return [...steps].sort((a, b) => (rank[a.id] ?? 0) - (rank[b.id] ?? 0) || a.position.x - b.position.x || a.position.y - b.position.y)[0];
	}

	function viewportCentre() {
		const r = canvasEl!.getBoundingClientRect();
		return screenToFlowPosition({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
	}

	/** Size of a new shape's box: its kind's Infographic size, in every view (B26) */
	function newSize(kind: StepKind) {
		return INFO_SIZE[kind] ?? INFO_SIZE.task;
	}

	// Role and task grid (grid.ts) ----------------------------------------------------
	/** The lane at a height; above or below all lanes, the nearest one */
	function laneAtY(y: number): Node | null {
		if (!lanes.length) return null;
		const hit = lanes.find((l) => y >= l.position.y && y < l.position.y + (l.height ?? LANE_H));
		if (hit) return hit;
		return y < lanes[0].position.y ? lanes[0] : lanes[lanes.length - 1];
	}

	/** Top-left corner that centres a new shape of this kind in a cell */
	function cellCorner(kind: StepKind, col: number, lane: Node | null, y: number) {
		const { w, h } = newSize(kind);
		const cy = lane ? lane.position.y + (lane.height ?? LANE_H) / 2 : y;
		return { x: Math.round(colCentre(col) - w / 2), y: Math.round(cy - h / 2) };
	}

	/** Grid on: the free cell nearest a point, in the lane at that height */
	function freeCellAt(p: { x: number; y: number }) {
		const lane = laneAtY(p.y);
		const col = nearestFreeColumn(nodes, columnAtX(p.x), lane?.id ?? null);
		return { col, lane };
	}

	/** Adds a selected step centred on a point and, if asked, starts typing its name. */
	function addStep(kind: StepKind, at?: { x: number; y: number }, edit = false) {
		const p = at ?? viewportCentre();
		const { w, h } = newSize(kind);
		let corner = { x: snap(p.x - w / 2), y: snap(p.y - h / 2) };
		if (grid) {
			const { col, lane } = freeCellAt(p);
			corner = cellCorner(kind, col, lane, p.y);		}
		const n = stepNode(uid('s-'), kind, KINDS[kind].defaultLabel, corner.x, corner.y);
		n.selected = true;
		nodes = [...nodes.map((x) => (x.selected ? { ...x, selected: false } : x)), n];
		edges = edges.map((e) => (e.selected ? { ...e, selected: false } : e));
		if (grid || (phases.length && !lanes.length)) nodes = syncFrame(nodes);
		if (edit) ui.editingId = n.id;
		return n;
	}

	const OPPOSITE: Record<string, string> = { r: 'l', l: 'r', t: 'b', b: 't' };

	/**
	 * Grid on, Tab: a new task in the next column, same role, with no arrow. If
	 * that cell is taken, a column is inserted first so the new task goes in between.
	 */
	function addRight(src: Node) {
		const lane = laneAt(lanes, src);
		const col = columnOf(src) + 1;
		if (occupant(nodes, col, lane?.id ?? null)) nodes = syncFrame(insertColumn(nodes, col));
		const at = cellCorner('task', col, lane, src.position.y + sizeOf(src).h / 2);
		const { w, h } = newSize('task');		addStep('task', { x: at.x + w / 2, y: at.y + h / 2 }, true);
		keepInView(at.x, at.y, w, h);
	}

	/**
	 * Grid on, Enter: a new task in the same column, in the next role down that is
	 * free there (parallel work). Says so when there is none.
	 */
	function addBelow(id: string) {
		const src = steps.find((s) => s.id === id);
		if (!src) return;
		const lane = laneAt(lanes, src);
		const col = columnOf(src);
		const below = lane ? lanes.slice(lanes.indexOf(lane) + 1) : [];
		const free = below.find((l) => !occupant(nodes, col, l.id));
		if (!free) {
			showToast(below.length ? 'Every role below this card is taken in this column.' : 'There is no role below this one. Add a role in the details panel first.');
			return;
		}
		const at = cellCorner('task', col, free, 0);
		const { w, h } = newSize('task');
		addStep('task', { x: at.x + w / 2, y: at.y + h / 2 }, true);
		keepInView(at.x, at.y, w, h);
	}

	/** Adds a connected step to the right of a step (Tab), avoiding other shapes. */
	function addNext(id: string) {
		const src = nodes.find((n) => n.id === id && n.type === 'step');
		if (!src) return;
		if (grid) {
			addRight(src);
			return;
		}
		const { w: sw, h: sh } = sizeOf(src);
		const { w, h } = newSize('task');
		const x = snap(src.position.x + sw + 90);
		let y = snap(src.position.y + sh / 2 - h / 2);
		const clash = (yy: number) =>
			steps.some((s) => {
				if (s.id === id) return false;
				const b = sizeOf(s);
				return x < s.position.x + b.w + 30 && x + w + 30 > s.position.x && yy < s.position.y + b.h + 30 && yy + h + 30 > s.position.y;
			});
		for (let i = 0; i < 8 && clash(y); i++) y += h + 50;
		const n = addStep('task', { x: x + w / 2, y: y + h / 2 }, true);
		edges = [...edges, makeEdge(uid('e-'), id, 'r', n.id, 'l')];
		keepInView(x, y, w, h);
	}

	/** Pans gently so a new shape is on screen. */
	function keepInView(x: number, y: number, w: number, h: number) {
		if (!canvasEl) return;
		const r = canvasEl.getBoundingClientRect();
		const a = flowToScreenPosition({ x, y });
		const b = flowToScreenPosition({ x: x + w, y: y + h });
		const m = 60;
		if (a.x < r.left + m || b.x > r.right - m || a.y < r.top + m || b.y > r.bottom - m) {
			setCenter(x + w / 2, y + h / 2, { zoom: getZoom(), duration: 250 });
		}
	}

	function duplicate(id: string) {
		const src = nodes.find((n) => n.id === id && n.type === 'step');
		if (!src) return;
		const { w, h } = sizeOf(src);
		let at = { x: src.position.x, y: snap(src.position.y + h + 40) };
		if (grid) {
			// The next free role below in the same column, otherwise the nearest free column in this role
			const lane = laneAt(lanes, src);
			const col = columnOf(src);
			const below = lane ? lanes.slice(lanes.indexOf(lane) + 1).find((l) => !occupant(nodes, col, l.id)) : undefined;
			const target = below ?? lane;
			const c = below ? col : nearestFreeColumn(nodes, col, lane?.id ?? null);
			const cy = target ? target.position.y + (target.height ?? LANE_H) / 2 : src.position.y + h / 2;
			at = { x: Math.round(colCentre(c) - w / 2), y: Math.round(cy - h / 2) };
		}
		const copy: Node = {
			...stepNode(uid('s-'), 'task', '', at.x, at.y),
			data: structuredClone($state.snapshot(src.data)),
			selected: true
		};
		nodes = [...nodes.map((x) => (x.selected ? { ...x, selected: false } : x)), copy];
		edges = edges.map((e) => (e.selected ? { ...e, selected: false } : e));
		if (grid) nodes = syncFrame(nodes);
	}

	// Dropping an arrow on empty space offers a shape to create there
	let quickAdd = $state<{ x: number; y: number; flow: { x: number; y: number }; from: string; handle: string } | null>(null);

	// B75: while an arrow is drawn, the card under the pointer shows its pills and its side nearest the
	// pointer lights up; letting go anywhere on that card connects to that side (D89, 2A)
	let drawFrom = $state<string | null>(null);
	function trackDrop(e: PointerEvent) {
		const el = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('.svelte-flow__node-step');
		const id = el?.dataset.id;
		if (!el || !id || id === drawFrom) {
			if (ui.dropHint) ui.dropHint = null;
			return;
		}
		const b = (el.querySelector('.shape > :first-child') ?? el).getBoundingClientRect();
		const d = { t: Math.abs(e.clientY - b.top), b: Math.abs(e.clientY - b.bottom), l: Math.abs(e.clientX - b.left), r: Math.abs(e.clientX - b.right) };
		const side = (['t', 'r', 'b', 'l'] as const).reduce((a, k) => (d[k] < d[a] ? k : a));
		if (ui.dropHint?.id !== id || ui.dropHint.side !== side) ui.dropHint = { id, side };
	}
	const onConnectStart: OnConnectStart = (_e, p) => {
		drawFrom = p.nodeId;
		window.addEventListener('pointermove', trackDrop);
	};

	const onConnectEnd: OnConnectEnd = (event, state) => {
		window.removeEventListener('pointermove', trackDrop);
		const hint = ui.dropHint;
		ui.dropHint = null;
		drawFrom = null;
		if (!state.isValid && hint && state.fromNode && hint.id !== state.fromNode.id) {
			const from = state.fromNode.id;
			const h = state.fromHandle?.id ?? 'r';
			if (!edges.some((e) => e.source === from && e.target === hint.id && e.sourceHandle === h && e.targetHandle === hint.side))
				edges = [...edges, makeEdge(uid('e-'), from, h, hint.id, hint.side)];
			return;
		}
		if (state.isValid || state.toNode || !state.fromNode || !canvasEl) return;
		const pt = 'changedTouches' in event ? event.changedTouches[0] : event;
		if (!pt) return;
		const r = canvasEl.getBoundingClientRect();
		quickAdd = {
			x: pt.clientX - r.left,
			y: pt.clientY - r.top,
			flow: screenToFlowPosition({ x: pt.clientX, y: pt.clientY }),
			from: state.fromNode.id,
			handle: state.fromHandle?.id ?? 'r'
		};
	};

	function pickQuickAdd(kind: StepKind) {
		const q = quickAdd;
		quickAdd = null;
		if (!q) return;
		const n = addStep(kind, q.flow, true);
		edges = [...edges, makeEdge(uid('e-'), q.from, q.handle, n.id, OPPOSITE[q.handle] ?? 'l')];
	}

	/** Double-click on empty map: add a step there and start typing. */
	function onCanvasDblClick(e: MouseEvent) {
		const t = e.target as Element;
		if (!t.closest('.svelte-flow__pane') || t.closest('.svelte-flow__node')) return;
		// Grid on: a single click on an empty cell already adds a task there
		if (grid && lanes.length) return;
		addStep('task', screenToFlowPosition({ x: e.clientX, y: e.clientY }), true);
	}

	function onDragOver(e: DragEvent) {
		if (!e.dataTransfer?.types.includes(DRAG_TYPE)) return;
		e.preventDefault();
		e.dataTransfer.dropEffect = 'move';
	}

	function onDrop(e: DragEvent) {
		const kind = e.dataTransfer?.getData(DRAG_TYPE);
		if (!isStepKind(kind)) return;
		e.preventDefault();
		addStep(kind, screenToFlowPosition({ x: e.clientX, y: e.clientY }));
	}

	function updateStep(id: string, patch: Partial<StepData>) {
		nodes = nodes.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...patch } } : n));
	}

	function moveStepToLane(id: string, laneId: string) {
		const lane = lanes.find((l) => l.id === laneId);
		if (!lane) return;
		nodes = nodes.map((n) => {
			if (n.id !== id) return n;
			const { h } = sizeOf(n);
			const y = lane.position.y + (lane.height ?? LANE_H) / 2 - h / 2;
			return { ...n, position: { x: n.position.x, y: Math.round(y) } };
		});
	}

	function removeStep(id: string) {
		nodes = nodes.filter((n) => n.id !== id);
		edges = edges.filter((e) => e.source !== id && e.target !== id);
	}

	function updateEdge(id: string, patch: Partial<Edge>) {
		edges = edges.map((e) => (e.id === id ? { ...e, ...patch } : e));
	}

	function removeEdge(id: string) {
		edges = edges.filter((e) => e.id !== id);
	}

	// Lanes ------------------------------------------------------------------------
	/** Stacks lanes in the given order and carries each lane's steps with it. */
	function relayout(next: Node[]) {
		const oldY = new Map(lanes.map((l) => [l.id, l.position.y]));
		const owner = new Map(steps.map((s) => [s.id, laneAt(lanes, s)?.id]));
		const newY = new Map<string, number>();
		let y = 0;
		const placed = next.map((l) => {
			newY.set(l.id, y);
			const p = { ...l, position: { x: 0, y } };
			y += l.height ?? LANE_H;
			return p;
		});
		const heights = new Map(next.map((l) => [l.id, l.height ?? LANE_H]));
		const moved = steps.map((s) => {
			const id = owner.get(s.id);
			if (!id || !newY.has(id)) return s;
			const top = newY.get(id)!;
			const { h } = sizeOf(s);
			let y = s.position.y + (top - oldY.get(id)!);
			// Keep the step inside its lane if the lane got shorter
			y = Math.max(top, Math.min(y, top + heights.get(id)! - h));
			return y !== s.position.y ? { ...s, position: { x: s.position.x, y } } : s;
		});
		nodes = syncFrame([...placed, ...phases, ...moved]);
	}

	function addLane() {
		const bottom = lanes.reduce((sum, l) => sum + (l.height ?? LANE_H), 0);
		const lane = laneNode(uid('lane-'), `Role ${lanes.length + 1}`, nextTint(lanes.map((l) => (l.data as LaneData).tint)), bottom);
		nodes = syncFrame([...lanes, lane, ...phases, ...steps]);
		ui.selectedLaneId = lane.id;
	}

	/** Canvas (B50): a role at `index` (0 above the first, lanes.length at the bottom), roles below move down with their tasks; the add and its name are one Ctrl+Z */
	function insertLaneAt(index: number) {
		const lane = laneNode(uid('lane-'), 'New role', nextTint(lanes.map((l) => (l.data as LaneData).tint)), 0);
		relayout([...lanes.slice(0, index), lane, ...lanes.slice(index)]);
		startNaming(lane.id);
	}

	/** A new role or phase from the canvas opens its name box; the add and the name typed are one undo step */
	function startNaming(id: string) {
		band = null;
		hoverCell = null;
		ui.selectedLaneId = null;
		ui.selectedPhaseId = null;
		ui.editingId = id;
		recorder.hold();
	}

	function moveLane(id: string, dir: -1 | 1) {
		const i = lanes.findIndex((l) => l.id === id);
		const j = i + dir;
		if (i < 0 || j < 0 || j >= lanes.length) return;
		const next = [...lanes];
		[next[i], next[j]] = [next[j], next[i]];
		relayout(next);
	}

	function removeLane(id: string) {
		relayout(lanes.filter((l) => l.id !== id));
		ui.selectedLaneId = null;
	}

	/** Delete on a clicked role or phase name (B52, D54): removed with a toast; one Ctrl+Z brings it back */
	function deleteNamed(kind: 'lane' | 'phase', id: string) {
		const n = nodes.find((x) => x.id === id);
		if (!n) return;
		const name = (n.data as LaneData | PhaseData).label || (kind === 'lane' ? 'Role' : 'Phase');
		if (kind === 'lane') removeLane(id);
		else deletePhase(id);
		showToast(`${kind === 'lane' ? 'Role' : 'Phase'} “${name}” deleted. Its steps stay on the map. Ctrl+Z brings it back.`);
	}

	// Phases -----------------------------------------------------------------------
	/** Bounding box of some steps, in map units */
	function stepBounds(list: Node[]) {
		if (!list.length) return null;
		let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
		for (const s of list) {
			const { w, h } = sizeOf(s);
			x0 = Math.min(x0, s.position.x);
			y0 = Math.min(y0, s.position.y);
			x1 = Math.max(x1, s.position.x + w);
			// Room for names drawn under circles and diamonds
			y1 = Math.max(y1, s.position.y + h + 40);
		}
		return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
	}

	/** Phases always span all lanes, and lanes always reach the last phase (grid on: lanes fit the task columns, B49). */
	function syncFrame(list: Node[]): Node[] {
		// Grid on: lanes fit the task columns exactly, growing and shrinking with them (B49)
		if (meta?.grid) list = fitGridFrame(list);
		const ps = phasesOf(list);
		if (!ps.length) return list;
		const ls = lanesOf(list);
		const st = list.filter((n) => n.type === 'step');
		let top: number, bottom: number;
		if (ls.length) {
			top = ls[0].position.y;
			bottom = Math.max(...ls.map((l) => l.position.y + (l.height ?? LANE_H)));
		} else {
			const b = stepBounds(st);
			top = b ? Math.min(0, b.y - 40) : 0;
			bottom = b ? Math.max(top + 400, b.y + b.height + 40) : 400;
		}
		const right = Math.max(...ps.map((p) => p.position.x + (p.width ?? 0)));
		return list.map((n) => {
			if (n.type === 'phase') {
				const y = top - PHASE_HEAD;
				const h = bottom - top + PHASE_HEAD;
				return n.position.y === y && n.height === h && n.zIndex === -1
					? n
					: { ...n, position: { x: n.position.x, y }, height: h, zIndex: -1 };
			}
			if (n.type === 'lane') {
				// Lanes sit below phases, phases below arrows, arrows below steps
				const width = Math.max(n.width ?? LANE_W, right);
				return width === n.width && n.zIndex === -2 ? n : { ...n, width, zIndex: -2 };
			}
			return n;
		});
	}

	function placePhases(next: Node[]) {
		// Keep each phase where it already is in the list: reordering would re-create its element mid-drag
		const byId = new Map(next.map((p) => [p.id, p]));
		const out: Node[] = [];
		for (const n of nodes) {
			if (n.type !== 'phase') out.push(n);
			else if (byId.has(n.id)) {
				out.push(byId.get(n.id)!);
				byId.delete(n.id);
			}
		}
		nodes = syncFrame([...out, ...byId.values()]);
	}

	/** Default phase names follow position wherever phases change (B67, D68); typed names never change */
	function setPhases(next: Node[]) {
		const order = [...next].sort((a, b) => a.position.x - b.position.x);
		const names = renumberPhaseNames(order.map((p) => (p.data as PhaseData).label));
		const want = new Map(order.map((p, i) => [p.id, names[i]]));
		placePhases(next.map((p) => (want.get(p.id) === (p.data as PhaseData).label ? p : { ...p, data: { ...p.data, label: want.get(p.id)! } })));
	}

	function addPhase() {
		if (!phases.length) {
			// Start with two equal phases across the map (D65: two is the minimum); boundaries are easy to drag afterwards
			const b = stepBounds(steps);
			let right = Math.max(900, b ? b.x + b.width + 120 : 0);
			let cut = snap(right / 2);
			if (grid) {
				// On column boundaries: two groups of columns covering every card
				const cols = Math.max(2, columnAtX(right - 1) + 1);
				right = colLeft(cols);
				cut = colLeft(Math.round(cols / 2));
			}
			const xs = [0, cut, right];
			setPhases([0, 1].map((i) => phaseNode(uid('phase-'), `Phase ${i + 1}`, xs[i], xs[i + 1] - xs[i], 0)));
		} else {
			const last = phases[phases.length - 1];
			const p = phaseNode(uid('phase-'), `Phase ${phases.length + 1}`, last.position.x + (last.width ?? 0), grid ? 2 * COL_W : 600, 0);
			setPhases([...phases, p]);
			ui.selectedPhaseId = p.id;
		}
	}

	/** Canvas (B50): a phase past the last one, in rename mode */
	function addPhaseOnCanvas() {
		if (!phases.length) return;
		addPhase();
		startNaming(phases[phases.length - 1].id);
	}

	/** Canvas (B67): the map's right end, where its lanes end */
	const mapRight = () => Math.max(0, ...lanes.map((l) => l.width ?? LANE_W));
	/** Canvas (B67): a map with no phases gets two, split on the column line at `at`; the first opens its name box */
	function firstPhasesAt(at: number) {
		if (phases.length) return;
		const right = mapRight();
		const first = phaseNode(uid('phase-'), 'Phase 1', 0, at, 0);
		setPhases([first, phaseNode(uid('phase-'), 'Phase 2', at, right - at, 0)]);
		startNaming(first.id);
	}
	/** Canvas (B67): past the last column, phase 1 over every column and phase 2 over two new ones; the first opens its name box */
	function firstPhasesPastEnd() {
		if (phases.length) return;
		const right = mapRight();
		const first = phaseNode(uid('phase-'), 'Phase 1', 0, right, 0);
		setPhases([first, phaseNode(uid('phase-'), 'Phase 2', right, addPhaseWidth(true), 0)]);
		startNaming(first.id);
	}

	/** Canvas (B50): split a phase on the column line at `at`; the new part opens its name box */
	function splitPhaseAt(id: string, at: number) {
		const i = phases.findIndex((p) => p.id === id);
		if (i < 0) return;
		const p = phases[i];
		const half = at - p.position.x;
		const w = p.width ?? 0;
		if (half < MIN_PHASE_W || w - half < MIN_PHASE_W) return;
		// A default-named phase splits into two default names, renumbered by place (D68); a typed name keeps "(part 2)"
		const label = (p.data as PhaseData).label;
		const second = phaseNode(uid('phase-'), isDefaultPhaseName(label) ? `Phase ${i + 2}` : `${label} (part 2)`, at, w - half, 0);
		setPhases([...phases.slice(0, i), { ...p, width: half }, second, ...phases.slice(i + 1)]);
		startNaming(second.id);
	}

	function deletePhase(id: string) {
		const i = phases.findIndex((p) => p.id === id);
		if (i < 0) return;
		const p = phases[i];
		const w = p.width ?? 0;
		const next = phases.filter((x) => x.id !== id).map((x, j) => {
			// The neighbour on the left takes over the space; for the first phase, the next one does
			if (i > 0 && j === i - 1) return { ...x, width: (x.width ?? 0) + w };
			if (i === 0 && j === 0) return { ...x, position: { ...x.position, x: p.position.x }, width: (x.width ?? 0) + w };
			return x;
		});
		setPhases(next);
		if (ui.selectedPhaseId === id) ui.selectedPhaseId = null;
		if (focusId === id) focusId = null;
	}

	/** Moves the boundary on a phase's right; the next phase gives or takes the space. */
	function moveDivider(id: string, x: number) {
		const i = phases.findIndex((p) => p.id === id);
		if (i < 0) return;
		const p = phases[i];
		const nxt = phases[i + 1];
		const nxtRight = nxt ? nxt.position.x + (nxt.width ?? 0) : Infinity;
		// Grid on: boundaries sit between columns (a phase is a group of columns)
		const want = grid ? snapToColumnBoundary(x) : snap(x);
		const lo = grid ? snapToColumnBoundary(p.position.x + MIN_PHASE_W + COL_W / 2) : p.position.x + MIN_PHASE_W;
		const hi = grid ? snapToColumnBoundary(nxtRight - MIN_PHASE_W - COL_W / 2) : nxtRight - MIN_PHASE_W;
		if (grid && hi < lo) return;
		const right = Math.max(lo, Math.min(want, hi));
		if (right === p.position.x + (p.width ?? 0)) return;
		setPhases(
			phases.map((q, j) => {
				if (j === i) return { ...q, width: right - q.position.x };
				if (nxt && j === i + 1) return { ...q, position: { ...q.position, x: right }, width: nxtRight - right };
				return q;
			})
		);
	}

	// Views: overview, focus on one phase, path ------------------------------------
	let focusId = $state<string | null>(null);
	const focus = $derived.by(() => {
		if (!focusId) return null;
		const i = phases.findIndex((p) => p.id === focusId);
		if (i < 0) return null;
		const p = phases[i];
		const ids: Record<string, true> = {};
		for (const s of steps) if (phaseAt([p], s)) ids[s.id] = true;
		const es: Record<string, true> = {};
		for (const e of edges) if (ids[e.source] && ids[e.target]) es[e.id] = true;
		return { phaseId: p.id, letter: phaseLetter(i), name: (p.data as PhaseData).label, label: `${phaseLetter(i)}: ${(p.data as PhaseData).label}`, nodes: ids, edges: es };
	});
	let pathChoices = $state<Record<string, string>>({});
	let activePathId = $state<string | null>(null);

	const pathResult = $derived(ui.view === 'path' ? computePath(nodes, edges, pathChoices) : null);
	const activePath = $derived(meta?.paths?.find((p) => p.id === activePathId) ?? null);
	const highlightTitle = $derived(
		pathResult ? `Path: ${activePath?.name ?? describePath(pathResult)}` : focus ? `Phase ${focus.label}` : ''
	);
	/** What a path or phase export shows, for its footer */
	const highlightScope = $derived(
		pathResult
			? `Path: ${activePath?.name ?? describePath(pathResult)}`
			: focus
				? `Phase ${focus.letter} only${focus.name.trim() ? `: ${focus.name.trim()}` : ''}`
				: ''
	);

	$effect(() => {
		ui.highlight = pathResult
			? { nodes: pathResult.nodes, edges: pathResult.edges }
			: focus
				? { nodes: focus.nodes, edges: focus.edges }
				: null;
	});

	function focusPhase(id: string) {
		const i = phases.findIndex((p) => p.id === id);
		if (i < 0) return;
		const p = phases[i];
		focusId = id;
		ui.view = 'map';
		fitFree({ x: p.position.x, y: p.position.y, width: p.width ?? 600, height: p.height ?? 600 }, 350);
	}

	function showAll() {
		focusId = null;
		// "Show all" really shows all, however small that makes it
		fitToSteps(MIN_ZOOM);
	}

	function setView(v: 'map' | 'overview' | 'path') {
		if (v !== 'map') focusId = null;
		quickAdd = null;
		if (v === 'overview') {
			// Nothing on the hidden map should react to Delete while the overview is open
			nodes = nodes.map((n) => (n.selected ? { ...n, selected: false } : n));
			edges = edges.map((e) => (e.selected ? { ...e, selected: false } : e));
			ui.editingId = null;
		}
		ui.view = v;
	}

	/** Find step (B14b): the steps with their numbers, searched by FindStep */
	const findItems = $derived(findAt ? steps.map((s) => ({ id: s.id, number: ui.numberOf[s.id], label: (s.data as StepData).label ?? '' })) : []);

	function openFind() {
		const r = findBtn?.getBoundingClientRect();
		findAt = { left: Math.max(8, Math.min((r?.left ?? 8) - 8, window.innerWidth - 328)), top: (r?.bottom ?? 48) + 6 };
	}

	/** Back to the map: the selected step if there is one, else nothing in particular (shortcuts work again) */
	function closeFind() {
		findAt = null;
		const sel = steps.find((s) => s.selected);
		if (sel) selectAndFocus(sel.id);
		else (document.activeElement as HTMLElement | null)?.blur?.();
	}

	/** A step picked in Find: zoom to it, select it and give it the focus */
	function findPick(id: string) {
		findAt = null;
		if (ui.view !== 'map') setView('map');
		ui.editingId = null;
		ui.selectedLaneId = null;
		ui.selectedPhaseId = null;
		const step = nodes.find((n) => n.id === id);
		if (!step) return;
		const { w, h } = sizeOf(step);
		setCenter(step.position.x + w / 2, step.position.y + h / 2, { zoom: Math.max(getZoom(), 0.8), duration: 300 });
		selectAndFocus(id);
	}

	/** A map check issue clicked in the export preview: close the dialog and show what it is about */
	function pickIssue(issue: MapIssue) {
		infographicOpen = false;
		if (ui.view === 'overview') setView('map');
		ui.editingId = null;
		if (issue.stepId) {
			const step = nodes.find((n) => n.id === issue.stepId);
			if (!step) return;
			nodes = nodes.map((n) => (n.id === step.id ? (n.selected ? n : { ...n, selected: true }) : n.selected ? { ...n, selected: false } : n));
			edges = edges.map((e) => (e.selected ? { ...e, selected: false } : e));
			ui.selectedLaneId = null;
			ui.selectedPhaseId = null;
			const { w, h } = sizeOf(step);
			setCenter(step.position.x + w / 2, step.position.y + h / 2, { zoom: Math.max(getZoom(), 0.8), duration: 300 });
		} else {
			ui.selectedLaneId = issue.laneId ?? null;
			ui.selectedPhaseId = issue.phaseId ?? null;
		}
		if (issue.stepId && issue.kind === 'truncated-label') ui.detailsId = issue.stepId;
	}

	const phaseCards = $derived(ui.view === 'overview' ? buildPhaseCards(nodes, ui.numberOf, ui.laneIdOf) : []);

	// Path view
	function choosePath(decisionId: string, edgeId: string) {
		pathChoices = { ...pathChoices, [decisionId]: edgeId };
		activePathId = null;
	}
	function selectPath(id: string) {
		const p = meta?.paths?.find((x) => x.id === id);
		if (!p) return;
		pathChoices = { ...p.choices };
		activePathId = id;
	}
	function savePath(name: string) {
		if (!meta || !pathResult) return;
		// Keep only the answers that are actually on this route
		const choices: Record<string, string> = {};
		for (const d of pathResult.decisions) if (d.chosen) choices[d.id] = d.chosen;
		const p: SavedPath = { id: uid('path-'), name, choices };
		updateMeta({ paths: [...(meta.paths ?? []), p] });
		activePathId = p.id;
		showToast(`Saved the path “${name}”.`);
	}
	function deletePath(id: string) {
		if (!meta) return;
		const p = meta.paths?.find((x) => x.id === id);
		if (!confirm(`Delete the saved path “${p?.name ?? ''}”?`)) return;
		updateMeta({ paths: (meta.paths ?? []).filter((x) => x.id !== id) });
		activePathId = null;
	}

	/**
	 * Calm canvas (B35): the minimap shows only while the map moves (panning, zooming, the zoom
	 * buttons, Fit, dragging in the minimap) and fades about 2 s after the last move. While the
	 * pointer is over it, it stays (CSS). Waypoint's own framing (opening a map, Show all, phase
	 * focus) does not wake it.
	 */
	let minimapAwake = $state(false);
	let minimapTimer: ReturnType<typeof setTimeout> | undefined;
	let quietUntil = 0;
	function wakeMinimap() {
		minimapAwake = true;
		clearTimeout(minimapTimer);
		minimapTimer = setTimeout(() => (minimapAwake = false), 2000);
	}

	// Zoom-aware detail: near shows everything, far shows the skeleton
	const onMove: OnMove = (_event, viewport) => {
		band = null;
		if (performance.now() >= quietUntil) wakeMinimap();
		const z = viewport.zoom;
		const bucket = z < 0.45 ? 'far' : z < 0.75 ? 'mid' : 'near';
		if (bucket !== ui.zoomBucket) ui.zoomBucket = bucket;
	};
	// The zoom as a CSS variable (phase names grow as the map shrinks), written when a move ends:
	// changing it restyles everything on the canvas, too costly on every frame of a pinch (B48)
	const onMoveEnd: OnMove = (_event, viewport) => {
		canvasEl?.style.setProperty('--z', String(Math.round(viewport.zoom * 1000) / 1000));
	};

	// Role and task grid: switch, linking, columns ----------------------------------------
	/** Turning the grid on snaps every step into a cell (keeping its lane and phase); off leaves them where they are */
	function setGrid(on: boolean) {
		if (!meta || on === grid) return;
		// Cards lined up in one role cannot share a cell: say so before spreading them out
		const spread = on ? spreadAlongRow(nodes, edges) : 0;
		if (spread && !confirm(`${spread} cards share a role at the same point and will be spread along the row. Ctrl+Z puts them back.`)) return;
		meta = { ...meta, grid: on || undefined };
		if (on) nodes = syncFrame(snapToGrid(nodes, edges));
		recorder.changed();
		showToast(on ? 'Grid on: cards sit in columns and are numbered by column.' : 'Grid off: numbers follow the arrows again.');
	}

	/** Arrows from each column to the next, as a starting point; one undo step */
	/**
	 * Tidy up (B13): lays the map out again, each step kept in its lane and phase. The layout
	 * code loads only when pressed; the result goes in as one change, so one Ctrl+Z undoes it.
	 */
	let tidying = $state(false);
	async function tidyUp() {
		if (!meta || grid || tidying) return;
		tidying = true;
		try {
			const { tidyLayout } = await import('$lib/layout');
			recorder.settle();
			const next = syncFrame(tidyLayout(nodes, edges));
			const moved = next.filter((n, i) => n !== nodes[i] && n.type === 'step').length;
			if (!next.some((n, i) => n !== nodes[i])) {
				showToast('The map is already tidy.');
				return;
			}
			nodes = next;
			showToast(`Tidied up: ${moved} ${moved === 1 ? 'step' : 'steps'} moved, each in its own lane and phase. Ctrl+Z puts them back.`);
			setTimeout(() => fitToSteps(), 50);
		} finally {
			tidying = false;
		}
	}

	function linkColumns() {
		const added = linkInOrder(nodes, edges);
		if (!added.length) {
			showToast('Every column is already linked to the next.');
			return;
		}
		edges = [...edges.map((e) => (e.selected ? { ...e, selected: false } : e)), ...added];
		showToast(`Added ${added.length} ${added.length === 1 ? 'arrow' : 'arrows'}. Check them, and press Ctrl+Z to take them all away.`);
	}

	/** Which build this window runs (B30); fixed when Vite starts */
	const buildVersion: Version = typeof __WAYPOINT_VERSION__ === 'undefined' ? { kind: 'unknown' } : __WAYPOINT_VERSION__;
	const buildLabel = versionLabel(buildVersion);
	/**
	 * Keeps the top bar inside the window with nothing on top of anything else (B37). Tries each
	 * level from full to shortest and keeps the first that fits. Runs when the window changes size
	 * and when what the bar shows changes (title, status, save state, view).
	 */
	let fitTopbarRun: (() => void) | null = null;
	function fitTopbar(el: HTMLElement) {
		let raf = 0;
		const over = () => {
			if (el.scrollWidth > el.clientWidth + 1 || el.scrollWidth > document.documentElement.clientWidth + 1) return true;
			// Something in the title group cut off by its clip: its right edge past the group's
			const d = el.querySelector('.doc-title');
			if (!d) return false;
			const right = d.getBoundingClientRect().right;
			return [...d.children].some((c) => c.getBoundingClientRect().right > right + 1);
		};
		const run = async () => {
			for (let level = 0; level <= 3; level++) {
				topFit = level;
				await tick();
				if (!over()) return;
			}
		};
		const schedule = () => {
			cancelAnimationFrame(raf);
			raf = requestAnimationFrame(() => void run());
		};
		fitTopbarRun = schedule;
		const ro = new ResizeObserver(schedule);
		ro.observe(el);
		schedule();
		return {
			destroy: () => {
				ro.disconnect();
				cancelAnimationFrame(raf);
				fitTopbarRun = null;
			}
		};
	}
	$effect(() => {
		// What changes the bar's width besides the window: read so the effect reruns
		void [meta?.title, meta?.status, meta?.version, saveState, info, auth.mode, libraryOpen, ui.outlineOpen, usedIn.length];
		fitTopbarRun?.();
	});
	/** Top-bar title: the full name as a tooltip, only while the box is too narrow to show it (B25) */
	function fullWhenCut(el: HTMLInputElement, _title: string) {
		const update = () => {
			el.title = el.scrollWidth > el.clientWidth + 1 ? el.value : '';
		};
		const ro = new ResizeObserver(update);
		ro.observe(el);
		el.addEventListener('input', update);
		requestAnimationFrame(update);
		return {
			update: () => requestAnimationFrame(update),
			destroy: () => {
				ro.disconnect();
				el.removeEventListener('input', update);
			}
		};
	}
	const emptyCount = $derived(grid ? emptyColumns(nodes).length : 0);
	const hasEmptyColumns = $derived(emptyCount > 0);

	/** Move a phase one place left or right with its cards (B27); grid on only. One change, so one Ctrl+Z */
	function movePhaseBy(id: string, dir: -1 | 1) {
		if (!grid) return;
		const next = movePhase(nodes, id, dir);
		if (next) nodes = syncFrame(next);
	}

	function insertColumnAt(col: number) {
		nodes = syncFrame(insertColumn(nodes, Math.max(0, col)));
	}

	function removeEmpty() {
		const before = emptyColumns(nodes).length;
		const { nodes: next, removed } = removeEmptyColumns(nodes);
		if (!removed) {
			showToast(before ? 'The empty columns are the only ones in their phase, so they stay.' : 'There are no empty columns between the cards.');
			return;
		}
		nodes = syncFrame(next);
		showToast(`Removed ${removed} empty ${removed === 1 ? 'column' : 'columns'}.`);
	}

	/** Grid on: dragged cards land in the nearest free cell, in the role they were dropped on */
	function snapDragged(ids: string[]) {
		let list = nodes;
		for (const id of ids) {
			const n = list.find((x) => x.id === id && x.type === 'step');
			if (!n) continue;
			const { w, h } = sizeOf(n);
			const cy = n.position.y + h / 2;
			const lane = laneAtY(cy);
			const col = nearestFreeColumn(list, columnAtX(n.position.x + w / 2), lane?.id ?? null, id);
			const y = lane ? lane.position.y + (lane.height ?? LANE_H) / 2 - h / 2 : n.position.y;
			const pos = { x: Math.round(colCentre(col) - w / 2), y: Math.round(y) };
			list = list.map((x) => (x.id === id ? { ...x, position: pos } : x));
		}
		nodes = syncFrame(list);
	}

	// Clicking an empty cell adds a task there (grid on, nothing selected); a faint outline shows where
	let hoverCell = $state<{ col: number; laneId: string } | null>(null);
	let paneDown: { x: number; y: number; hadSelection: boolean; naming: boolean } | null = null;
	const nothingSelected = () => ui.selectedCount === 0 && !ui.selectedLaneId && !ui.selectedPhaseId && !ui.editingId;
	/** A step's name is being typed: a click on an empty cell saves it and adds the next card there */
	const namingStep = () => !!ui.editingId && steps.some((s) => s.id === ui.editingId);
	/** A click on an empty cell adds a card now: nothing to clear first, or only a name being typed */
	const clickAdds = () => nothingSelected() || (namingStep() && !ui.selectedLaneId && !ui.selectedPhaseId && !selectedEdge);

	function cellUnder(e: PointerEvent | MouseEvent) {
		const t = e.target as Element;
		if (!t.closest?.('.svelte-flow__pane') || t.closest('.svelte-flow__node')) return null;
		const p = screenToFlowPosition({ x: e.clientX, y: e.clientY });
		const lane = lanes.find((l) => p.y >= l.position.y && p.y < l.position.y + (l.height ?? LANE_H));
		if (!lane || p.x < GRID_X0) return null;
		const col = columnAtX(p.x);
		// Up to the first column past the lane's end: that cell hangs outside it, and a click adds the column (B49)
		if (col > columnAtX((lane.width ?? LANE_W) - 1) + 1) return null;
		return occupant(nodes, col, lane.id) ? null : { col, laneId: lane.id };
	}

	// Canvas-first roles and phases (B50): the band under the pointer, and the view it was placed in
	let band = $state<Band | null>(null);
	let bandVp = $state({ x: 0, y: 0, zoom: 1 });
	const bandFrame = (): BandFrame => ({
		lanes: lanes.map((l) => ({ id: l.id, y: l.position.y, h: l.height ?? LANE_H, w: l.width ?? LANE_W })),
		phases: phases.map((p) => ({ id: p.id, x: p.position.x, w: p.width ?? 0 })),
		grid
	});
	const bandsOn = () => !!meta && ui.view === 'map' && !ui.editingId && !focusId;
	// The buttons' component loads on the first hover: it is not needed to open a map (first-load budget)
	let CanvasBands = $state<typeof CanvasBandsType | null>(null);
	function setBand(next: Band | null) {
		if (sameBand(next, band)) return;
		if (next && !CanvasBands) import('./CanvasBands.svelte').then((m) => (CanvasBands = m.default));
		if (next) bandVp = getViewport();
		band = next;
	}
	/** The row under the roles and the strip past the phases: a plain click there adds (B50) */
	const addBand = (b: Band | null) => b?.kind === 'roleBelow' || b?.kind === 'addPhase' || b?.kind === 'firstAdd';
	const plain = (e: MouseEvent) => !e.ctrlKey && !e.shiftKey && !e.metaKey;
	function bandUnder(e: PointerEvent) {
		const t = e.target as Element;
		// On the buttons themselves: keep them
		if (t.closest?.('.bands .ui')) return band;
		if (!t.closest?.('.svelte-flow__pane, .svelte-flow__node-lane, .svelte-flow__node-phase')) return null;
		const b = bandAt(screenToFlowPosition({ x: e.clientX, y: e.clientY }), bandFrame(), HIT_PX / getZoom());
		// The empty canvas under the roles and past the phases adds only where a click adds a card:
		// with something selected, that click just clears the selection (as for "Click to add a task")
		return addBand(b) && !(plain(e) && nothingSelected()) ? null : b;
	}
	/** Keyboard: a focused role or phase name shows its move buttons (B50) */
	function onCanvasFocusIn(e: FocusEvent) {
		const t = e.target as Element;
		if (t.closest?.('.bands')) return;
		const lane = (t.closest?.('.lane-head') && t.closest('.svelte-flow__node-lane')) as HTMLElement | null;
		const phase = (t.closest?.('.phase .title') && t.closest('.svelte-flow__node-phase')) as HTMLElement | null;
		if (!bandsOn()) return;
		if (lane?.dataset.id) setBand({ kind: 'laneName', id: lane.dataset.id });
		else if (phase?.dataset.id && grid) setBand({ kind: 'phaseName', id: phase.dataset.id });
	}
	/** The name a band's buttons belong to */
	/** The band of a role or phase name (its move buttons), else null */
	const nameBand = (b: Band | null) => (b?.kind === 'laneName' || b?.kind === 'phaseName' ? b : null);
	const bandOwner = (b = nameBand(band)) =>
		b ? (document.querySelector(`.svelte-flow__node[data-id="${b.id}"] ${b.kind === 'laneName' ? '.lane-head' : '.title'}`) as HTMLElement | null) : null;
	function leaveBand(toNext: boolean) {
		const owner = bandOwner();
		owner?.focus();
		if (toNext) band = null;
	}

	function onCanvasPointerMove(e: PointerEvent) {
		overMap = true;
		const b = e.buttons || !bandsOn() ? null : bandUnder(e);
		setBand(b);
		if (b) {
			if (hoverCell) hoverCell = null;
			return;
		}
		// The outline only shows where a click will add a card
		if (!grid || ui.view !== 'map' || e.buttons || !clickAdds()) {
			if (hoverCell) hoverCell = null;
			return;
		}
		const c = cellUnder(e);
		if (c?.col !== hoverCell?.col || c?.laneId !== hoverCell?.laneId) hoverCell = c;
	}

	// Dragging the background draws a selection box (B53); Space + drag and middle drag pan.
	// Svelte Flow pans while Space is held; this only shows the open hand and keeps a focused
	// button from being pressed by the Space meant for panning
	let spaceHeld = $state(false);
	let overMap = false;
	function onSpace(e: KeyboardEvent, down: boolean) {
		if (e.key !== ' ') return;
		if (!down) {
			spaceHeld = false;
			return;
		}
		const t = e.target as HTMLElement | null;
		if (!overMap || t?.closest?.('input, textarea, select, [contenteditable="true"], .nokey')) return;
		e.preventDefault();
		spaceHeld = true;
	}

	function onCanvasPointerDown(e: PointerEvent) {
		paneDown = { x: e.clientX, y: e.clientY, hadSelection: !clickAdds(), naming: namingStep() };
	}

	function onPaneClick(e: MouseEvent) {
		ui.selectedLaneId = null;
		ui.selectedPhaseId = null;
		const down = paneDown;
		paneDown = null;
		if (addBand(band) && down && !down.hadSelection && !down.naming && plain(e) && Math.hypot(e.clientX - down.x, e.clientY - down.y) <= 4) {
			if (band!.kind === 'roleBelow') insertLaneAt(lanes.length);
			else if (band!.kind === 'firstAdd') firstPhasesPastEnd();
			else addPhaseOnCanvas();
			return;
		}
		// Only a plain click: not the end of a pan, and not the click that clears a selection
		if (!grid || ui.view !== 'map' || !down || down.hadSelection) return;
		if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
		const c = cellUnder(e);
		if (!c) return;
		// The name being typed is saved when its box loses focus; make sure it has before adding
		// and record it now, so the last card and the new one are two undo steps
		// (the box may already have lost focus when the button went down)
		if (down.naming || namingStep()) {
			if (namingStep()) (document.activeElement as HTMLElement | null)?.blur?.();
			flushSync();
			recorder.settle();
		}
		const lane = lanes.find((l) => l.id === c.laneId)!;
		const at = cellCorner('task', c.col, lane, 0);
		const { w, h } = newSize('task');
		addStep('task', { x: at.x + w / 2, y: at.y + h / 2 }, true);
		// The card and the name typed into it are one undo step
		recorder.hold();
		hoverCell = null;
	}

	/** Where Tab and Enter would put the next card, for the outline on a selected card */
	const nextCells = $derived.by(() => {
		if (!grid || ui.view !== 'map' || !selectedNode || ui.selectedCount !== 1) return [];
		const lane = laneAt(lanes, selectedNode);
		if (!lane) return [];
		const col = columnOf(selectedNode);
		const out: { col: number; lane: Node; key: string }[] = [];
		if (!occupant(nodes, col + 1, lane.id)) out.push({ col: col + 1, lane, key: 'Tab' });
		const below = lanes.slice(lanes.indexOf(lane) + 1).find((l) => !occupant(nodes, col, l.id));
		if (below) out.push({ col, lane: below, key: 'Enter' });
		return out;
	});

	// Process ----------------------------------------------------------------------
	function updateMeta(patch: Partial<ProcessMeta>) {
		// Waypoint publishes nothing: status and version are set by hand in Process details
		if (meta) meta = { ...meta, ...patch };
	}

	async function exportBpmnFile() {
		fileOpen = false;
		if (!meta) return;
		// The map as it is at the click; the exporter loads on first use, as it is not needed to open a map
		const m = $state.snapshot(meta);
		const [n, e] = [nodes, edges];
		const { exportBpmn } = await import('$lib/export/bpmn');
		// R7: with Jump, loop-backs leave as paired link events, as the map draws them
		download(`${slug(m.title)}.bpmn`, exportBpmn(m, n, e, { loopBacks: ui.loopBacks, joins: ui.bpmnJoins }), 'application/xml');
		showToast('BPMN file downloaded.');
	}

	function exportJsonFile() {
		fileOpen = false;
		const m = serialise();
		if (!m) return;
		download(`${slug(m.title)}.waypoint.json`, toProcessJson(m), 'application/json');
		showToast('Waypoint file downloaded.');
	}

	async function importJsonFile(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		input.value = '';
		if (chooseStorage) return showToast('Choose where your maps are saved first.');
		if (!file) return;
		try {
			let m = parseProcessJson(await file.text());
			await flush();
			// The file keeps its id (B28): if that map is already here, the user decides
			const existing = await store.get(m.id);
			let replaced = false;
			if (existing) {
				const choice = await askImport(m.title || 'Untitled process', existing.title || 'Untitled process');
				if (choice === 'cancel') return;
				if (choice === 'both') m = asCopy(m, uid('map-'));
				else replaced = true;
			}
			if (replaced && meta?.id === m.id) {
				// Replacing the open map: stop its autosave so the old version is not written back
				ready = false;
				clearTimeout(saveTimer);
				pending = null;
				meta = null;
			}
			if (unsavedStart && meta?.id === unsavedStart.id) dropUnsaved();
			// An import is on purpose, so it may write a file that was moved away earlier
			await store.save(m, { create: true });
			upsertSummary(m);
			movedId = null;
			// Calm canvas (B35): an imported map opens like one picked from the list, with the list out of the way
			libraryOpen = false;
			load(m);
			showToast(replaced ? `Replaced “${m.title}” with the imported file.` : `Imported “${m.title}”.`);
		} catch (err) {
			if (meta) ready = true;
			showToast(`That file could not be imported because ${errorText(err)}.`);
		}
	}

	// Import clash dialog (B28): Replace, Keep both or Cancel
	let importAsk = $state<{ incoming: string; existing: string } | null>(null);
	let importAnswer: ((c: 'replace' | 'both' | 'cancel') => void) | null = null;
	function askImport(incoming: string, existing: string) {
		importAsk = { incoming, existing };
		return new Promise<'replace' | 'both' | 'cancel'>((resolve) => {
			importAnswer = (c) => {
				importAsk = null;
				importAnswer = null;
				resolve(c);
			};
		});
	}

	/**
	 * Keyboard for a modal question (B28 fix-up): focus starts on Cancel, Escape means Cancel,
	 * Tab and Shift+Tab stay inside, and focus goes back where it was when the question closes.
	 */
	function dialogKeys(el: HTMLElement, cancel: () => void) {
		const before = document.activeElement as HTMLElement | null;
		const buttons = () => [...el.querySelectorAll<HTMLElement>('button:not([disabled])')];
		requestAnimationFrame(() => (el.querySelector<HTMLElement>('[data-cancel]') ?? el).focus());
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				e.preventDefault();
				cancel();
			} else if (e.key === 'Tab') {
				const all = buttons();
				if (!all.length) return;
				const i = all.indexOf(document.activeElement as HTMLElement);
				const next = e.shiftKey ? (i <= 0 ? all.length - 1 : i - 1) : i === -1 || i === all.length - 1 ? 0 : i + 1;
				e.preventDefault();
				all[next].focus();
			}
		};
		el.addEventListener('keydown', onKey);
		return {
			destroy() {
				el.removeEventListener('keydown', onKey);
				if (before?.isConnected) before.focus();
			}
		};
	}

	// Folder storage -----------------------------------------------------------------
	/** Swaps the storage and reloads the process list from it. */
	async function useStore(next: ProcessStore) {
		await flush();
		ready = false;
		clearTimeout(saveTimer);
		dropUnsaved();
		movedId = null;
		meta = null;
		nodes = [];
		edges = [];
		loaded = false;
		store = next;
		await loadLibrary();
	}

	async function connectFolder(): Promise<boolean> {
		try {
			const handle = await pickFolder();
			if (!handle) return false;
			const folder = new FolderStore(handle);
			const inFolder = new Set((await folder.list()).map((m) => m.id));
			// Offer to bring the maps made so far in this browser along
			const browser = new LocalStore();
			await flush();
			const candidates = (await browser.list()).filter((m) => !inFolder.has(m.id));
			const read = await Promise.all(candidates.map(async (s) => ({ summary: s, map: await browser.get(s.id) })));
			// The untouched worked example is never offered (B28); the question names what would be copied
			const local = mapsWorthCopying(read, createSampleMap());
			if (local.length && confirm(copyQuestion(local.map((s) => s.title), handle.name))) {
				for (const s of local) {
					const m = read.find((x) => x.summary.id === s.id)?.map;
					if (m) await folder.save(m, { create: true });
				}
			}
			await rememberFolder(handle);
			chooseBrowser(false);
			chooseStorage = false;
			await useStore(folder);
			showToast(`Maps are now saved in “${handle.name}”.`);
			return true;
		} catch (err) {
			showToast(`That folder could not be used: ${errorText(err)}`);
			return false;
		}
	}

	async function saveInBrowser() {
		chooseBrowser(true);
		chooseStorage = false;
		await loadLibrary();
	}

	async function disconnectFolder() {
		if (!confirm('Stop saving to this folder?\n\nThe files stay in the folder. Waypoint goes back to the maps saved in this browser.')) return;
		await forgetFolder();
		chooseBrowser(true);
		await useStore(new LocalStore());
		showToast('Maps are saved in this browser again.');
	}

	async function reconnectFolder() {
		const handle = folderToReconnect;
		if (!handle) return;
		try {
			const permission = await handle.requestPermission({ mode: 'readwrite' });
			if (permission !== 'granted') {
				showToast('Waypoint needs permission to open that folder. Try again, or use this browser for now.');
				return;
			}
			folderToReconnect = null;
			await useStore(new FolderStore(handle));
		} catch (err) {
			showToast(`That folder could not be opened: ${errorText(err)}`);
		}
	}

	async function useBrowserForNow() {
		folderToReconnect = null;
		await useStore(new LocalStore());
	}

	// Feedback ---------------------------------------------------------------------
	let toastTimer: ReturnType<typeof setTimeout> | undefined;
	function showToast(message: string) {
		toast = message;
		clearTimeout(toastTimer);
		toastTimer = setTimeout(() => (toast = null), 4200);
	}

	function onWindowClick(e: MouseEvent) {
		if (fileOpen && !(e.target as Element).closest('.file-menu')) fileOpen = false;
		if (findAt && !(e.target as Element).closest('.find, .find-btn')) findAt = null;
	}
	/** Input types without their own text undo */
	const NOT_TEXT = ['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file'];

	function onWindowKey(e: KeyboardEvent) {
		// While the import question is open, its own keys apply and nothing reaches the map
		if (importAsk) return;
		if (e.key === 'Escape') {
			if (ui.detailsId) {
				ui.detailsId = null;
				return;
			}
			procAt = null;
			fileOpen = false;
			quickAdd = null;
			ui.selectedLaneId = null;
			ui.selectedPhaseId = null;
			if (ui.view !== 'map') setView('map');
			else if (focusId && !ui.editingId) showAll();
			return;
		}
		// Undo and redo. Text fields keep their own undo for what is being typed;
		// sliders, checkboxes and lists have none, so the map's undo applies there
		if ((e.ctrlKey || e.metaKey) && !e.altKey && ['z', 'y'].includes(e.key.toLowerCase())) {
			const t = e.target as HTMLElement;
			const textField =
				!!t.closest?.('textarea, [contenteditable="true"]') ||
				(t instanceof HTMLInputElement && !NOT_TEXT.includes(t.type));
			if (textField || ui.editingId || infographicOpen || mermaidOpen || !meta) return;
			e.preventDefault();
			if (e.key.toLowerCase() === 'y' || e.shiftKey) redo();
			else undo();
			return;
		}
		const t = e.target as Element;
		// F2 renames a selected role card too (its name is a button, so this comes before the check below)
		if (e.key === 'F2' && ui.selectedLaneId && !ui.editingId && !infographicOpen && !mermaidOpen && !t.closest?.('input, textarea, select, [contenteditable="true"], [role="dialog"]')) {
			e.preventDefault();
			ui.editingId = ui.selectedLaneId;
			return;
		}
		// Canvas-first (B50): Alt + arrows move the focused or selected role (up, down) or phase (left, right)
		if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.startsWith('Arrow') && meta && ui.view === 'map' && !ui.editingId && !t.closest?.('input, textarea, select, [contenteditable="true"], [role="dialog"]')) {
			const vertical = e.key === 'ArrowUp' || e.key === 'ArrowDown';
			const dir = e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 1;
			const inBand = t.closest?.('.bands') ? nameBand(band) : null;
			const laneId = (t.closest?.('.svelte-flow__node-lane') as HTMLElement | null)?.dataset.id ?? (inBand?.kind === 'laneName' ? inBand.id : null) ?? ui.selectedLaneId;
			const phaseId = (t.closest?.('.svelte-flow__node-phase') as HTMLElement | null)?.dataset.id ?? (inBand?.kind === 'phaseName' ? inBand.id : null) ?? ui.selectedPhaseId;
			if (vertical && laneId) {
				e.preventDefault();
				moveLane(laneId, dir);
				return;
			}
			if (!vertical && phaseId) {
				// Alt + Left is the browser's Back: never let it through here
				e.preventDefault();
				if (grid) movePhaseBy(phaseId, dir);
				else showToast('Please enable the Grid to move phases.');
				return;
			}
		}
		if (e.key === 'Tab' && !e.shiftKey && bandOwner() === t) {
			const first = document.querySelector('.bands .bar button:not(:disabled)') as HTMLElement | null;
			if (first) {
				e.preventDefault();
				first.focus();
				return;
			}
		}
		// Delete on a clicked role or phase name (B52): the name button keeps the focus, so the key reaches here
		if (e.key === 'Delete' && meta && ui.view === 'map' && !ui.editingId && !t.closest?.('input, textarea, select, [contenteditable="true"], [role="dialog"]')) {
			const laneId = (t.closest?.('.svelte-flow__node-lane') as HTMLElement | null)?.dataset.id ?? (t === document.body ? ui.selectedLaneId : null);
			const phaseId = (t.closest?.('.svelte-flow__node-phase') as HTMLElement | null)?.dataset.id ?? (t === document.body ? ui.selectedPhaseId : null);
			if (laneId && laneId === ui.selectedLaneId) {
				e.preventDefault();
				deleteNamed('lane', laneId);
				return;
			}
			if (phaseId && phaseId === ui.selectedPhaseId) {
				e.preventDefault();
				deleteNamed('phase', phaseId);
				return;
			}
		}
		// Building shortcuts only apply when the map has focus, not a field or button
		if (t.closest?.('input, textarea, select, button, a, [contenteditable="true"], [role="dialog"]')) return;
		// Find step (B14b): "/" on the map; Ctrl+F stays the browser's
		if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && meta && !ui.editingId && !infographicOpen && !mermaidOpen) {
			e.preventDefault();
			openFind();
			return;
		}
		if (ui.editingId || infographicOpen || mermaidOpen || quickAdd || ui.view === 'overview') return;
		const sel = steps.filter((s) => s.selected);
		// Grid on, nothing selected, focus on the map (not in the top bar or a panel): Tab picks the first step
		if (grid && e.key === 'Tab' && !e.shiftKey && !sel.length && !selectedEdge && ui.view === 'map' && (t === document.body || t.closest?.('.svelte-flow'))) {
			const first = firstStep();
			if (first) {
				e.preventDefault();
				selectAndFocus(first.id);
			}
			return;
		}
		if (sel.length !== 1 || selectedEdge) return;
		const id = sel[0].id;
		if (e.key === 'Tab' && !e.shiftKey) {
			e.preventDefault();
			addNext(id);
		} else if (e.key === 'Enter' && grid) {
			// Grid on: Enter adds parallel work below; F2 or a double-click renames
			e.preventDefault();
			addBelow(id);
		} else if (e.key === 'Enter') {
			// Grid off: Enter opens the details on the card (B52); F2 or a double-click renames
			e.preventDefault();
			ui.detailsId = id;
		} else if (e.key === 'F2') {
			e.preventDefault();
			ui.editingId = id;
		} else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
			e.preventDefault();
			duplicate(id);
		}
	}

	// Let canvas components call into the editor
	actions.addNext = addNext;
	actions.openLinked = openLinked;
	/** From a sub-process to its map, remembering where we came from (B12) */
	async function openLinked(id: string) {
		if (!meta || meta.id === id) return;
		const from = { id: meta.id, title: meta.title || 'Untitled process' };
		await openMap(id, true);
		if (meta?.id === id) trail = [...trail, from];
	}
	/** The breadcrumb's back step */
	async function goBack() {
		const parent = trail[trail.length - 1];
		if (!parent) return;
		await openMap(parent.id, true);
		if (meta?.id === parent.id) trail = trail.slice(0, -1);
	}
	// "Used in": the maps in this folder that link to the open one; read once per map opened
	// (B82: keyed on the map's id only, not on every save that renews the list or the meta)
	const openId = $derived(meta?.id);
	$effect(() => {
		const id = openId;
		const others = untrack(() => maps.filter((m) => m.id !== id));
		usedIn = [];
		if (!id) return;
		let stale = false;
		(async () => {
			const found: { id: string; title: string }[] = [];
			for (const m of others) {
				const full = await store.get(m.id).catch(() => null);
				if (full?.nodes.some((n) => n.type === 'step' && (n.data as StepData).linkedMapId === id)) found.push({ id: m.id, title: m.title || 'Untitled process' });
			}
			if (!stale) usedIn = found;
		})();
		return () => (stale = true);
	});
	actions.insertColumn = (id, side) => {
		const s = steps.find((x) => x.id === id);
		if (s) insertColumnAt(columnOf(s) + (side === 'after' ? 1 : 0));
	};
	actions.duplicate = duplicate;
	actions.remove = removeStep;
	actions.setLane = moveStepToLane;
	actions.moveDivider = moveDivider;
	actions.focusPhase = focusPhase;

	const miniColour = (n: Node) => {
		if (n.type === 'phase') return 'transparent';
		if (ui.notation === 'infographic') {
			return n.type === 'lane' ? infoTheme.dots : colourFor(ui.laneOf[n.id]);
		}
		return n.type === 'lane' ? laneTint((n.data as LaneData).tint, ui.infoTheme === 'dark').fill : 'var(--ink)';
	};

	const initials = (name: string) =>
		name
			.split(/\s+/)
			.filter(Boolean)
			.slice(0, 2)
			.map((p) => p[0]!.toUpperCase())
			.join('');
</script>

<svelte:window
	onclick={onWindowClick}
	onkeydown={(e) => {
		onSpace(e, true);
		onWindowKey(e);
	}}
	onkeyup={(e) => onSpace(e, false)}
	onblur={() => (spaceHeld = false)}
/>

<div class="app" class:library-closed={!libraryOpen} class:outline-closed={!ui.outlineOpen} class:topbar-hidden={ui.topbarHidden}>
	{#if ui.topbarHidden}
		<!-- The title bar folded away (Andre, 8 Dec): this button at the top left brings it back -->
		<button type="button" class="icon-btn topbar-show" onclick={() => setTopbarHidden(false)} aria-label="Show title bar" title="Show title bar">
			<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
				<path d="M3 5 H17 M3 10 H17 M3 15 H17" />
			</svg>
		</button>
	{/if}
	<header class="topbar" class:fit-3={topFit >= 3} use:fitTopbar inert={ui.topbarHidden}>
		<button type="button" class="icon-btn" onclick={() => { fileOpen = false; findAt = null; setTopbarHidden(true); }} aria-label="Hide title bar" title="Hide title bar for more room">
			<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none">
				<path d="M5 12.5 L10 7.5 L15 12.5" stroke-linecap="round" stroke-linejoin="round" />
			</svg>
		</button>
		<button
			type="button"
			class="icon-btn"
			onclick={() => (libraryOpen = !libraryOpen)}
			aria-label={libraryOpen ? 'Hide process list' : 'Show process list'}
			aria-expanded={libraryOpen}
		>
			<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
				<path d="M3 5 H17 M3 10 H17 M3 15 H17" />
			</svg>
		</button>

		<div class="brand">
			<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
				<circle cx="6" cy="18" r="3" class="b-start" />
				<path d="M6 15 V9 a3 3 0 0 1 3 -3 H15" class="b-route" />
				<path d="M18 2.5 L21.5 6 L18 9.5 L14.5 6 Z" class="b-gate" />
			</svg>
			<span>Waypoint</span>
		</div>

		<!-- One File menu (Andre, 8 Dec): make, open, import and save maps, then export them for other tools -->
		<div class="file-menu">
			<button type="button" class="ghost" aria-haspopup="menu" aria-expanded={fileOpen} onclick={() => (fileOpen = !fileOpen)}>
				File
				<svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true"><path d="M2.5 4.5 L6 8 L9.5 4.5" /></svg>
			</button>
			{#if fileOpen}
				<div class="menu" role="menu">
					<button type="button" role="menuitem" onclick={async () => { fileOpen = false; libraryOpen = false; await createMap(); }}>
						<strong>New process</strong>
					</button>
					<button type="button" role="menuitem" onclick={() => { fileOpen = false; libraryOpen = true; }}>
						<strong>Open…</strong><span class="fmt">process list</span>
					</button>
					<button type="button" role="menuitem" onclick={() => { fileOpen = false; importEl?.click(); }}>
						<strong>Import…</strong><span class="fmt">.json</span>
					</button>
					<button type="button" role="menuitem" onclick={exportJsonFile} disabled={!meta} title="Changes save as you go; this saves a copy as a file">
						<strong>Save a copy…</strong><span class="fmt">.json</span>
					</button>
					<hr />
					<span class="menu-head">Export</span>
					<button type="button" role="menuitem" onclick={async () => { fileOpen = false; await flush(); infographicOpen = true; }} disabled={!meta}>
						<strong>Picture…</strong><span class="fmt">SVG PNG HTML</span>
					</button>
					<button type="button" role="menuitem" onclick={exportBpmnFile} disabled={!meta}>
						<strong>BPMN</strong><span class="fmt">.bpmn</span>
					</button>
					<!-- R13: exclusive join gateways in the BPMN file, on or off (remembered); the menu stays open -->
					<button
						type="button"
						role="menuitemcheckbox"
						class="menu-option"
						aria-checked={ui.bpmnJoins}
						title="Adds a gateway where alternative paths meet again. Parallel joins always get one."
						onclick={() => setBpmnJoins(!ui.bpmnJoins)}
					>
						<span>Join gateways in BPMN</span><span class="check" aria-hidden="true">{ui.bpmnJoins ? '✓' : ''}</span>
					</button>
					<button type="button" role="menuitem" onclick={async () => { fileOpen = false; await flush(); mermaidOpen = true; }} disabled={!meta}>
						<strong>Mermaid…</strong><span class="fmt">.mmd</span>
					</button>
				</div>
			{/if}
		</div>

		{#if meta}
			<div class="doc-title">
				{#if trail.length}
					{@const parent = trail[trail.length - 1]}
					<button type="button" class="crumb" onclick={goBack} title={`Back to “${parent.title}”${trail.length > 1 ? ` (${trail.map((c) => c.title).join(' › ')} › ${meta.title})` : ''}`}>‹ <span>{parent.title}</span></button>
					<span class="crumb-sep" aria-hidden="true">›</span>
				{/if}
				<input
					class="title"
					use:fullWhenCut={meta.title}
					value={meta.title}
					aria-label="Process title"
					placeholder="Untitled process"
					oninput={(e) => updateMeta({ title: e.currentTarget.value })}
				/>
				<button type="button" class="status proc-btn s-{meta.status}" aria-haspopup="dialog" aria-expanded={!!procAt} title="Process details: owner, status, purpose" onclick={toggleProc}>{STATUS_LABEL[meta.status]}, v{meta.version}</button>
				{#if usedIn.length}<button type="button" class="used-pill proc-btn" title="Maps that link to this one" onclick={toggleProc}>Used in {usedIn.length}</button>{/if}
				<span class="save" class:error={saveState === 'error'} aria-live="polite">{saveLabel}</span>
			</div>
			<div class="history" role="group" aria-label="Undo and redo">
				<button type="button" class="icon-btn" onclick={undo} disabled={!canUndo} aria-label="Undo" title="Undo (Ctrl+Z)">
					<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none">
						<path d="M7 8 H12.5 a3.5 3.5 0 0 1 0 7 H9" />
						<path d="M9.5 5.5 L7 8 L9.5 10.5" stroke-linejoin="round" />
					</svg>
				</button>
				<button type="button" class="icon-btn" onclick={redo} disabled={!canRedo} aria-label="Redo" title="Redo (Ctrl+Y)">
					<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none">
						<path d="M13 8 H7.5 a3.5 3.5 0 0 0 0 7 H11" />
						<path d="M10.5 5.5 L13 8 L10.5 10.5" stroke-linejoin="round" />
					</svg>
				</button>
				<button
					type="button"
					class="icon-btn find-btn"
					bind:this={findBtn}
					aria-label="Find a step"
					aria-expanded={!!findAt}
					title="Find a step by number or name (/)"
					onclick={() => (findAt ? closeFind() : openFind())}
				>
					<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none">
						<path d="M13 8.5 a4.5 4.5 0 1 1 -9 0 a4.5 4.5 0 1 1 9 0 Z" />
						<path d="M12 12 L16 16" stroke-linecap="round" />
					</svg>
				</button>
			</div>
		{/if}

		<div class="spacer"></div>

		<div class="segmented" role="radiogroup" aria-label="Notation">
			<button type="button" role="radio" aria-checked={ui.notation === 'simple'} class:on={ui.notation === 'simple'} onclick={() => setNotation('simple')}>Simple</button>
			<button type="button" role="radio" aria-checked={ui.notation === 'bpmn'} class:on={ui.notation === 'bpmn'} onclick={() => setNotation('bpmn')}>BPMN</button>
			<button type="button" role="radio" aria-checked={info} class:on={info} onclick={() => setNotation('infographic')}>Infographic</button>
		</div>

		<!-- B51: the whole app light or dark; System follows Windows (replaces the Infographic's own background button, G A) -->
		<!-- B66: shows what a click gives (☾ in light, ☀ in dark), as its tooltip says -->
		<button type="button" class="theme-switch" onclick={toggleTheme} aria-label="Switch to {ui.infoTheme === 'dark' ? 'light' : 'dark'} theme" title="Switch to {ui.infoTheme === 'dark' ? 'light' : 'dark'}">{ui.infoTheme === 'dark' ? '☀' : '☾'}</button>

		<div class="account">
			{#if auth.mode === 'entra'}
				{#if user}
					<span class="avatar" title="Signed in as {user.name}">{initials(user.name)}</span>
				{:else}
					<button type="button" class="ghost" onclick={signIn}>Sign in</button>
				{/if}
			{:else}
				<span class="local" title={isPackage ? "Maps are saved in this browser, or in a folder you choose. Nothing leaves this computer." : "Maps are saved in this browser. Set up Microsoft sign-in to share them."}>Local mode</span>
			{/if}
		</div>

		<span class="version v-{buildVersion.kind}" title={topFit >= 1 && buildLabel.short !== buildLabel.text ? `${buildLabel.text}. ${buildLabel.tip}` : buildLabel.tip}>{topFit >= 1 ? buildLabel.short : buildLabel.text}</span>
	</header>

	<aside class="library" aria-label="Process list" inert={!libraryOpen}>
		<Library
			{maps}
			currentId={meta?.id ?? null}
			storeName={store.name}
			unsavedId={unsavedStart?.id ?? null}
			{twoFileIds}
			canArchive={!!store.archive}
			onopen={async (id) => {
				// Calm canvas (B35): the list steps aside when a map from it opens (first, so the map is
				// framed for the wider canvas); it comes back if the map did not open. ☰ brings it back.
				libraryOpen = false;
				await openMap(id);
				if (meta?.id !== id) libraryOpen = true;
			}}
			oncreate={async () => {
				const before = meta?.id;
				libraryOpen = false;
				await createMap();
				if (!meta || meta.id === before) libraryOpen = true;
			}}
			ondelete={deleteMap}
			onarchive={archiveMap}
			storageKind={store.kind}
			folderSupported={canUseFolder}
			{integrations}
			note={connectionsNote(buildVersion, isPackage)}
			onconnectfolder={connectFolder}
			ondisconnectfolder={disconnectFolder}
		/>
	</aside>

	<!-- svelte-ignore a11y_no_noninteractive_element_interactions (mousedown only stops middle-click autoscroll) -->
	<main
		class="canvas"
		class:minimap-rest={!minimapAwake}
		class:ig={info}
		class:ig-dark={info && ui.infoTheme === 'dark'}
		class:ig-light={info && ui.infoTheme === 'light'}
		class:zoom-mid={ui.zoomBucket === 'mid'}
		class:zoom-far={ui.zoomBucket === 'far'}
		class:has-highlight={!!ui.highlight}
		class:space-pan={spaceHeld}
		class:card-drag={ui.dragging}
		style:--ig-bg={infoTheme.bg}
		style:--ig-dots={infoTheme.dots}
		style:--ig-surface={infoTheme.surface}
		style:--ig-text={infoTheme.text}
		style:--ig-text2={infoTheme.text2}
		style:--ig-edge={infoTheme.edge}
		style:--ig-label-bg={infoTheme.labelBg}
		style:--ig-lane="{Math.round(infoTheme.laneAlpha * 100)}%"
		bind:this={canvasEl}
		ondragover={onDragOver}
		ondrop={onDrop}
		ondblclick={onCanvasDblClick}
		onpointermove={onCanvasPointerMove}
		onpointerdowncapture={onCanvasPointerDown}
		onfocusin={onCanvasFocusIn}
		onwheelcapture={() => {
			// Scrolling pans without Svelte Flow's onmove: the bands were placed for the old view (B50)
			band = null;
		}}
		onpointerleave={() => {
			hoverCell = null;
			if (!document.activeElement?.closest('.bands, .lane-head, .phase .title')) band = null;
			overMap = false;
		}}
		onmousedown={(e) => {
			// Middle drag pans (B53): no autoscroll
			if (e.button === 1) e.preventDefault();
		}}
	>
		{#if needsSignIn}
			<div class="signin">
				<h2>Sign in to see your organisation's processes</h2>
				<p>Process maps are stored in SharePoint. Use your work account to open them.</p>
				<button type="button" class="primary" onclick={signIn}>Sign in with Microsoft</button>
			</div>
		{:else if folderToReconnect}
			<div class="signin">
				<h2>Reconnect to your Waypoint folder</h2>
				<p>Your maps are saved in “{folderToReconnect.name}”. Edge asks for permission again after a restart.</p>
				<div class="gate-actions">
					<button type="button" class="primary" onclick={reconnectFolder}>Reconnect folder</button>
					<button type="button" class="ghost" onclick={useBrowserForNow}>Use this browser for now</button>
				</div>
			</div>
		{:else if chooseStorage}
			<div class="signin storage-choice">
				<h2>Where should your maps be saved?</h2>
				<p>Choose a folder, for example on your drive or one your cloud storage syncs. Each map is saved there as a file you can copy, back up and share.</p>
				<div class="gate-actions">
					<button type="button" class="primary" onclick={connectFolder}>Choose a folder…</button>
					<button type="button" class="ghost" onclick={saveInBrowser}>Save in this browser instead</button>
				</div>
				<p class="storage-warning">{BROWSER_SAVE_WARNING}</p>
			</div>
		{:else if loaded && !meta && maps.length === 0}
			<!-- Empty folder, empty screen: nothing is written until a map gets its first real change (B28) -->
			<div class="signin empty-library">
				<h2>No processes here yet</h2>
				<p>Start a new process, or import a Waypoint file. Nothing is saved to {store.name} until you name the process or add something to it.</p>
				<div class="gate-actions">
					<button type="button" class="primary" onclick={createMap}>New process</button>
					<button type="button" class="ghost" onclick={() => importEl?.click()}>Import a file</button>
				</div>
			</div>
		{:else}
			<SvelteFlow
				bind:nodes
				bind:edges
				{nodeTypes}
				{edgeTypes}
				zoomOnDoubleClick={false}
				panOnScroll
				panOnScrollMode={PanOnScrollMode.Free}
				selectionOnDrag
				panOnDrag={[1]}
				selectionMode={SelectionMode.Partial}
				selectionKey={null}
				multiSelectionKey={['Control', 'Meta', 'Shift']}
				paneClickDistance={4}
				onconnectstart={onConnectStart}
				onconnectend={onConnectEnd}
				onnodepointerenter={({ node }) => (hoverStep = node.type === 'step' ? node.id : null)}
				onnodepointerleave={({ node }) => {
					if (hoverStep === node.id) hoverStep = null;
				}}
				connectionMode={ConnectionMode.Loose}
				connectionLineType={ConnectionLineType.Straight}
				defaultEdgeOptions={EDGE_DEFAULTS}
				snapGrid={[20, 20]}
				deleteKey={['Backspace', 'Delete']}
				minZoom={MIN_ZOOM}
				maxZoom={MAX_ZOOM}
				elevateNodesOnSelect={false}
				elevateEdgesOnSelect={false}
				proOptions={{ hideAttribution: true }}
				colorMode={ui.infoTheme}
				onlyRenderVisibleElements
				onpaneclick={({ event }) => onPaneClick(event)}
				onmove={onMove}
				onmoveend={onMoveEnd}
				onnodedragstart={() => (ui.dragging = true)}
				onnodedragstop={({ nodes: dragged }) => {
					ui.dragging = false;
					if (grid) snapDragged(dragged.filter((n) => n.type === 'step').map((n) => n.id));
					else if (phases.length && !lanes.length) nodes = syncFrame(nodes);
				}}
			>
				<Background variant={BackgroundVariant.Dots} gap={20} size={1.4} />
				<Controls position="bottom-left">
					{#snippet after()}
						<ControlButton
							class="key-toggle"
							title={ui.keyOpen ? 'Hide the key' : 'Show the key for shapes and lines'}
							aria-label="Key for shapes and lines"
							aria-pressed={ui.keyOpen}
							onclick={() => setKeyOpen(!ui.keyOpen)}
						>
							<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h3M4 12h3M4 18h3M10 6h10M10 12h10M10 18h10" /></svg>
						</ControlButton>
						<ControlButton
							class="loop-toggle"
							title={ui.loopBacks === 'jump' ? 'Loop-backs: Jump (short stubs at each end). Click for the whole line' : 'Loop-backs: Line. Click for Jump: short stubs at each end'}
							aria-label="Loop-backs as jumps"
							aria-pressed={ui.loopBacks === 'jump'}
							onclick={() => setLoopBacks(ui.loopBacks === 'jump' ? 'line' : 'jump')}
						>
							<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 8H8a4 4 0 0 0 0 8h2M6 13l-3 3 3 3" /></svg>
						</ControlButton>
						<ControlButton
							class="minimap-toggle"
							title={ui.minimapOpen ? 'Hide the minimap' : 'Show the minimap'}
							aria-label="Minimap"
							aria-pressed={ui.minimapOpen}
							onclick={() => setMinimapOpen(!ui.minimapOpen)}
						>
							<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 5.5h17v13h-17zM12 12h6v4.5h-6z" /></svg>
						</ControlButton>
					{/snippet}
				</Controls>
				{#if ui.minimapOpen}
					<MiniMap position="bottom-right" pannable zoomable nodeColor={miniColour} />
				{/if}
				<Palette onadd={(k) => addStep(k, undefined, true)} />
				{#if band && CanvasBands && bandsOn()}
					<CanvasBands
						{band}
						vp={bandVp}
						frame={bandFrame()}
						onaddrole={insertLaneAt}
						onsplit={splitPhaseAt}
						onfirstsplit={firstPhasesAt}
						onturngridon={() => setGrid(true)}
						onmovelane={moveLane}
						onmovephase={movePhaseBy}
						onleave={leaveBand}
					/>
				{/if}
				{#if grid && ui.view === 'map'}
					<ViewportPortal target="front">
						{#if hoverCell}
							{@const lane = lanes.find((l) => l.id === hoverCell?.laneId)}
							{#if lane}
								<div
									class="grid-cell"
									class:addable={clickAdds()}
									style:transform="translate({colLeft(hoverCell.col) + 10}px, {lane.position.y + 10}px)"
									style:width="{COL_W - 20}px"
									style:height="{(lane.height ?? LANE_H) - 20}px"
									aria-hidden="true"
								>
									{#if clickAdds()}<span>Click to add a task</span>{/if}
								</div>
							{/if}
						{/if}
						{#each nextCells as c (c.key)}
							<div
								class="grid-cell next"
								style:transform="translate({colLeft(c.col) + 10}px, {c.lane.position.y + 10}px)"
								style:width="{COL_W - 20}px"
								style:height="{(c.lane.height ?? LANE_H) - 20}px"
								aria-hidden="true"
							>
								<span>{c.key}</span>
							</div>
						{/each}
					</ViewportPortal>
				{/if}
				{#if ui.keyOpen && ui.view === 'map'}
					<ShapeKey {nodes} {edges} />
				{/if}
			</SvelteFlow>
			{#if quickAdd}
				<QuickAdd x={quickAdd.x} y={quickAdd.y} onpick={pickQuickAdd} onclose={() => (quickAdd = null)} />
			{/if}

			{#if meta}
				<div class="view-bar">
					<!-- Calm canvas (B35): views and the grid tools share one bar; nothing floats over the map -->
					<div class="view-pill">
					<div class="view-switch" role="radiogroup" aria-label="View">
						<button type="button" role="radio" aria-checked={ui.view === 'map'} class:on={ui.view === 'map'} onclick={() => setView('map')}>Map</button>
						<button type="button" role="radio" aria-checked={ui.view === 'overview'} class:on={ui.view === 'overview'} onclick={() => setView('overview')}>Overview</button>
						<button type="button" role="radio" aria-checked={ui.view === 'path'} class:on={ui.view === 'path'} onclick={() => setView('path')}>Path view</button>
					</div>

					{#if ui.view === 'map'}
						<span class="view-sep" aria-hidden="true"></span>
						<div class="grid-tools" role="group" aria-label="Role and task grid">
							<button
								type="button"
								class:on={grid}
								aria-pressed={grid}
								onclick={() => setGrid(!grid)}
								title={grid ? 'Grid on: cards sit in columns and are numbered by column. Click to number by the arrows instead' : 'Put cards in a grid of roles and columns, numbered by column'}
							>
								Grid
							</button>
							{#if grid}
								<button type="button" onclick={linkColumns} title="Add arrows from each column to the next, as a starting point">Link in order</button>
								<!-- Whole-map actions only; Column before and after are on the card toolbar -->
								<button
									type="button"
									class="remove-empty" class:ready={hasEmptyColumns} onclick={removeEmpty}
									disabled={!hasEmptyColumns}
									title={hasEmptyColumns ? 'Remove empty columns between the cards' : 'No empty columns'}
								>
									{hasEmptyColumns ? `Remove empty columns (${emptyCount})` : 'Remove empty columns'}
								</button>
							{/if}
						</div>
						<span class="view-sep" aria-hidden="true"></span>
						<div class="grid-tools">
							<button
								type="button"
								class="tidy-btn"
								onclick={tidyUp}
								disabled={grid || tidying}
								title={grid ? 'The grid already lines cards up' : 'Even out the spacing: cards line up in columns by the arrows, each staying in its lane and phase. Ctrl+Z puts them back'}
							>
								Tidy up
							</button>
						</div>
					{/if}
					</div>

					{#if meta && twoFiles?.id === meta.id}
						<div class="moved-bar two-files" role="alert">
							<span>{twoFiles.text} Changes are not saved until then.</span>
						</div>
					{:else if meta && movedId === meta.id}
						<div class="moved-bar" role="alert">
							<span>This map was moved or deleted outside Waypoint. Changes are not saved.</span>
							<button type="button" class="strong" onclick={saveAgain}>Save it again</button>
						</div>
					{/if}

					{#if ui.view === 'map' && focus}
						<div class="focus-pill" role="status">
							<span>Showing phase {focus.label}</span>
							<button type="button" onclick={() => { infographicOpen = true; }}>Export</button>
							<button type="button" class="strong" onclick={showAll}>Show all</button>
						</div>
					{/if}

					{#if ui.view === 'path' && pathResult}
						<PathPanel
							result={pathResult}
							totalSteps={steps.filter((s) => (s.data as StepData).kind !== 'document').length}
							saved={meta.paths ?? []}
							activeId={activePathId}
							suggestedName={describePath(pathResult)}
							onchoose={choosePath}
							onselect={selectPath}
							onsave={savePath}
							ondelete={deletePath}
							onexport={() => (infographicOpen = true)}
							onclose={() => setView('map')}
						/>
					{/if}
				</div>

				{#if ui.view === 'overview'}
					<Overview
						title={meta.title || 'Untitled process'}
						cards={phaseCards}
						onopen={focusPhase}
						onaddphases={addPhase}
						onclose={() => setView('map')}
					/>
				{/if}
			{/if}
		{/if}
	</main>

	<aside class="outline-pane" aria-label="Outline" inert={!ui.outlineOpen}>
		{#if ui.outlineOpen && meta}
			{#await import('./Outline.svelte') then M}
				<M.default {nodes} {edges} selectedId={selectedNode?.id ?? null} onpick={findPick} onclose={() => setOutlineOpen(false)} />
			{/await}
		{/if}
	</aside>
	{#if !ui.outlineOpen && meta}
		<button type="button" class="outline-tab" onclick={() => setOutlineOpen(true)} title="Show the outline: every step in order" aria-label="Show the outline"><span class="chev" aria-hidden="true">‹</span><span class="word">Outline</span></button>
	{/if}
	{#if procAt && meta}
		{#await import('./ProcessDetails.svelte') then M}
			<M.default {meta} left={procAt.left} top={procAt.top} stepCount={steps.length} laneCount={lanes.length} {usedIn} onmeta={updateMeta} onopenparent={(id: string) => { procAt = null; openMap(id); }} onclose={() => (procAt = null)} />
		{/await}
	{/if}

	{#if findAt && meta}
		<FindStep items={findItems} left={findAt.left} top={findAt.top} onpick={findPick} onclose={closeFind} />
	{/if}
	<!-- B78: the picture builder and the Mermaid code load only when their dialog opens -->
	{#if infographicOpen && meta}
		{#await import('./InfographicExport.svelte') then M}
			<M.default
				{meta}
				{nodes}
				{edges}
				highlight={ui.highlight}
				{highlightTitle}
				{highlightScope}
				keepNumbers={ui.view === 'map' && !!focus}
				folder={store instanceof FolderStore ? store : null}
				onclose={() => (infographicOpen = false)}
				onpick={pickIssue}
				ontoast={showToast}
			/>
		{/await}
	{/if}

	{#if mermaidOpen && meta}
		{#await import('./MermaidExport.svelte') then M}
			<M.default {meta} {nodes} {edges} onclose={() => (mermaidOpen = false)} ontoast={showToast} />
		{/await}
	{/if}

	{#if toast}
		<div class="toast" role="status">{toast}</div>
	{/if}

	{#if importAsk}
		<div class="modal-backdrop">
			<div class="modal" role="dialog" aria-modal="true" aria-labelledby="import-clash-title" tabindex="-1" use:dialogKeys={() => importAnswer?.('cancel')}>
				<h2 id="import-clash-title">This map is already here</h2>
				<p>“{importAsk.incoming}” is the same map as “{importAsk.existing}” in {store.name}.</p>
				<div class="gate-actions">
					<button type="button" class="primary" onclick={() => importAnswer?.('replace')}>Replace</button>
					<button type="button" class="ghost" onclick={() => importAnswer?.('both')}>Keep both</button>
					<button type="button" class="ghost" data-cancel onclick={() => importAnswer?.('cancel')}>Cancel</button>
				</div>
				<p class="modal-note">Replace overwrites the map with the file. Keep both adds the file as a copy, with “(copy)” after its name.</p>
			</div>
		</div>
	{/if}

	<input type="file" accept=".json,application/json" hidden bind:this={importEl} onchange={importJsonFile} />
</div>
