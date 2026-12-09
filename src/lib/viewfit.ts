/**
 * Fitting a part of the map into the free part of the canvas: whatever the
 * "Add to map" panel, the view bar and (if given) the minimap leave uncovered.
 * Pure, so it can be tested. Screen rectangles are relative to the canvas's
 * top-left corner, in pixels.
 *
 * Calm canvas (B35): the editor passes the icon strip (or the open panel) and no
 * minimap, because the minimap only shows while the map moves. The view bar's
 * bottom edge is passed as `top`, so phase names never sit under Map / Grid.
 */

export interface Rect {
	x: number;
	y: number;
	width: number;
	height: number;
}

export interface FitOptions {
	/** Space kept clear inside the free area, in pixels */
	margin?: number;
	minZoom?: number;
	maxZoom?: number;
	/** Height at the top of the canvas taken by the view bar, in pixels */
	top?: number;
}

export interface Fit {
	/** Svelte Flow viewport: screen = map * zoom + (x, y) */
	x: number;
	y: number;
	zoom: number;
	/** The free area used, margin already taken off */
	free: Rect;
	/** True when even the smallest zoom could not show it all; the frame then starts at the top left */
	clamped: boolean;
}

export const FIT_MARGIN = 24;

/**
 * The free areas to try. The panel takes a column on the left, full height.
 * The minimap sits in the bottom-right corner: keep either the band above it or
 * the column left of it, whichever gives the larger zoom. `top` is the band the
 * view bar takes across the top.
 */
export function freeAreas(
	canvas: { width: number; height: number },
	panel: Rect | null,
	minimap: Rect | null,
	top = 0
): Rect[] {
	const left = panel ? Math.min(canvas.width, panel.x + panel.width) : 0;
	const y = Math.max(0, Math.min(canvas.height, top));
	const full = { x: left, y, width: canvas.width - left, height: canvas.height - y };
	if (!minimap) return [full];
	return [
		{ ...full, height: Math.max(0, minimap.y - y) },
		{ ...full, width: Math.max(0, minimap.x - left) }
	];
}

function inset(r: Rect, m: number): Rect {
	return { x: r.x + m, y: r.y + m, width: Math.max(1, r.width - 2 * m), height: Math.max(1, r.height - 2 * m) };
}

/** Where to put the viewport so that `bounds` (map units) fills the free area. */
export function fitIntoFree(
	bounds: Rect,
	canvas: { width: number; height: number },
	panel: Rect | null,
	minimap: Rect | null,
	{ margin = FIT_MARGIN, minZoom = 0.2, maxZoom = 2, top = 0 }: FitOptions = {}
): Fit {
	const bw = Math.max(1, bounds.width);
	const bh = Math.max(1, bounds.height);
	let best: { free: Rect; need: number } | null = null;
	for (const area of freeAreas(canvas, panel, minimap, top)) {
		const free = inset(area, margin);
		const need = Math.min(free.width / bw, free.height / bh);
		if (!best || need > best.need) best = { free, need };
	}
	const { free, need } = best!;
	const clamped = need < minZoom;
	const zoom = Math.min(maxZoom, Math.max(minZoom, need));
	// Too wide or too tall to show at the smallest zoom: that direction lines up with the left or top, so the
	// start stays in view; a direction that still fits stays centred (R12)
	const x = bw * zoom > free.width ? free.x - bounds.x * zoom : free.x + (free.width - bw * zoom) / 2 - bounds.x * zoom;
	const y = bh * zoom > free.height ? free.y - bounds.y * zoom : free.y + (free.height - bh * zoom) / 2 - bounds.y * zoom;
	return { x, y, zoom, free, clamped };
}
