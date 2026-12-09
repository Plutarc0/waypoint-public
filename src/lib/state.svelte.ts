import type { InfoTheme, Notation } from './types';
import type { LoopBacks } from './loopbacks';
import type { DrawnRoute } from './export/arrows';

const NOTATION_KEY = 'waypoint:notation';
const startDark = typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark';
const OUTLINE_KEY = 'waypoint:outline-open';
const KEY_KEY = 'waypoint:key-open';
const PALETTE_KEY = 'waypoint:palette-collapsed';
const MINIMAP_KEY = 'waypoint:minimap';
const LOOP_KEY = 'waypoint:loop-backs';
const JOINS_KEY = 'waypoint:bpmn-joins';
const TOPBAR_KEY = 'waypoint:topbar-hidden';

function read(key: string) {
	try {
		return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
	} catch {
		return null;
	}
}
function write(key: string, value: string) {
	try {
		localStorage.setItem(key, value);
	} catch {
		/* storage unavailable: keep the choice for this session only */
	}
}

const savedNotation = read(NOTATION_KEY);

/** Shared UI state, read by node components and panels. */
export const ui = $state({
	notation: (savedNotation === 'bpmn' || savedNotation === 'infographic'
		? savedNotation
		: 'simple') as Notation,
	/** A click on the top-bar toggle, for this session only (B66): null follows Windows */
	themeOverride: null as InfoTheme | null,
	/** The theme in use: Windows' setting, or the toggle's. The Infographic canvas follows it (G A) */
	infoTheme: (startDark ? 'dark' : 'light') as InfoTheme,
	selectedLaneId: null as string | null,
	selectedPhaseId: null as string | null,
	/** Map: normal editing. Overview: phase cards. Path: one route highlighted. */
	view: 'map' as 'map' | 'overview' | 'path',
	/** Steps and arrows to emphasise; everything else is dimmed. Null = nothing dimmed. */
	highlight: null as { nodes: Record<string, true>; edges: Record<string, true> } | null,
	/** Detail level from the zoom: near shows everything, far shows the skeleton */
	zoomBucket: 'near' as 'near' | 'mid' | 'far',
	/** Phases in order, for the phase bands' letters */
	phases: [] as { id: string; label: string }[],
	/** Id of the step, lane or arrow whose name is being typed on the canvas */
	editingId: null as string | null,
	/** Right-hand outline panel (B52): steps in order, hidden until someone opens it (remembered) */
	outlineOpen: read(OUTLINE_KEY) === 'true',
	/** Step whose details editor is open on the card (B52) */
	detailsId: null as string | null,
	/** Other maps in this folder, for a sub-process's Linked map chip (B52) */
	mapChoices: [] as { id: string; title: string }[],
	/** Key for shapes and line styles on the canvas (off unless switched on) */
	keyOpen: read(KEY_KEY) === 'true',
	/** "Add to map" panel shrunk to a strip of icons */
	// Calm canvas (B35): "Add to map" starts as the icon strip until someone opens it
	paletteCollapsed: read(PALETTE_KEY) !== 'false',
	/** Minimap in the bottom-right corner (closed unless opened, D111) */
	// D111 (B82): closed until the user opens it; then it stays as they left it
	minimapOpen: read(MINIMAP_KEY) === 'true',
	/** Loop-backs (B10): the whole dotted line, or a labelled stub at each end (remembered) */
	loopBacks: (read(LOOP_KEY) === 'jump' ? 'jump' : 'line') as LoopBacks,
	/** R13: the BPMN export adds an exclusive gateway at every join of alternative paths (on unless switched off, remembered) */
	bpmnJoins: read(JOINS_KEY) !== 'false',
	/** Title bar folded away to a ☰ button at the top left, for more map (remembered) */
	topbarHidden: read(TOPBAR_KEY) === 'true',
	/** Arrows that go back to an earlier step (backEdges() in graph.ts), by arrow id */
	backEdges: {} as Record<string, true>,
	/** Every arrow's route as the picture in this view draws it, by arrow id (B11, B11b: arrowRoutes()) */
	routes: {} as Record<string, DrawnRoute>,
	/** Infographic names moved beside an arrow on their shape's bottom side (B11b: namesAside()) */
	nameAside: {} as Record<string, true>,
	/** A card is being dragged */
	dragging: false,
	/** B75: while an arrow is being drawn, the card under the pointer and its side nearest the pointer */
	dropHint: null as { id: string; side: 't' | 'r' | 'b' | 'l' } | null,
	/** B75: the hovered card and the selected cards: their arrows are drawn above their pills */
	lifted: {} as Record<string, true>,
	/** Number of selected steps and arrows (toolbars only show for a single selection) */
	selectedCount: 0,
	/** Lanes in display order, for the step toolbar */
	lanes: [] as { id: string; label: string }[],
	/** B82: lane name by lane id */
	laneLabel: {} as Record<string, string>,
	/** Lane id per step id (null = outside all lanes) */
	laneIdOf: {} as Record<string, string | null>,
	/** Infographic view: lane colour index per step id (-1 = no lane) */
	laneOf: {} as Record<string, number>,
	/** Infographic view: step number per step id, in flow order ("7", or "9a", "9b" for alternatives) */
	numberOf: {} as Record<string, string>,
	/** Start and end steps: room (map px) from the step's centre left to just clear of its lane's name strip (B26) */
	nameRoom: {} as Record<string, number>,
	/** The open map uses the role and task grid (grid.ts): lanes show faint column lines */
	grid: false
});

export function setNotation(n: Notation) {
	ui.notation = n;
	write(NOTATION_KEY, n);
}

/**
 * The theme (B66, D64): Waypoint follows Windows (prefers-color-scheme) every time it opens, and live
 * while open; the top-bar toggle switches light and dark for this session. Nothing is stored.
 */
export function applyTheme() {
	if (typeof document === 'undefined') return;
	ui.infoTheme = ui.themeOverride ?? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
	document.documentElement.dataset.theme = ui.infoTheme;
}

export function toggleTheme() {
	ui.themeOverride = ui.infoTheme === 'dark' ? 'light' : 'dark';
	applyTheme();
}

/** Windows changed its setting while Waypoint is open: follow it again */
export function followWindowsTheme() {
	ui.themeOverride = null;
	applyTheme();
}

export function setOutlineOpen(open: boolean) {
	ui.outlineOpen = open;
	write(OUTLINE_KEY, String(open));
}

export function setKeyOpen(open: boolean) {
	ui.keyOpen = open;
	write(KEY_KEY, String(open));
}

export function setPaletteCollapsed(collapsed: boolean) {
	ui.paletteCollapsed = collapsed;
	write(PALETTE_KEY, String(collapsed));
}

export function setLoopBacks(v: LoopBacks) {
	ui.loopBacks = v;
	write(LOOP_KEY, v);
}

export function setBpmnJoins(on: boolean) {
	ui.bpmnJoins = on;
	write(JOINS_KEY, String(on));
}

export function setTopbarHidden(hidden: boolean) {
	ui.topbarHidden = hidden;
	write(TOPBAR_KEY, String(hidden));
}

export function setMinimapOpen(open: boolean) {
	ui.minimapOpen = open;
	write(MINIMAP_KEY, String(open));
}

/**
 * Editor actions that canvas components (toolbars, nodes) can call.
 * The editor fills these in when it mounts.
 */
export const actions = {
	addNext: (_id: string) => {},
	/** Opens a sub-process's linked map, remembering the way back (B12) */
	openLinked: (_mapId: string) => {},
	duplicate: (_id: string) => {},
	remove: (_id: string) => {},
	setLane: (_id: string, _laneId: string) => {},
	/** Moves the right-hand boundary of a phase to x (map units) */
	moveDivider: (_id: string, _x: number) => {},
	focusPhase: (_id: string) => {},
	/** Grid on: an empty column before or after a step's column */
	insertColumn: (_id: string, _side: 'before' | 'after') => {}
};
