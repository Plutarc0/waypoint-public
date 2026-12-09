/**
 * The lane palette: one colour family per lane, in every view.
 *
 * `INFO_COLOURS` is the master palette (the bold colours of the infographic).
 * The pastel lane fill and its edge line used in Simple and BPMN notation are
 * worked out from it here, so a lane keeps its colour family when you switch
 * views and there is only one list of colours to change. A lane's `tint` index
 * picks the same entry from both lists.
 */

/** Bold colours, one per lane, picked by the lane's tint index */
/** Okabe-Ito (Wong 2011), B51: every pair stays apart for colour-blind readers (tests/palette-cvd.test.ts) */
export const INFO_COLOURS = ['#0072B2', '#E69F00', '#009E73', '#D55E00', '#CC79A7', '#56B4E9'];

/** The calm grey-green the pastels are mixed into, so they sit with the app's paper colour */
const PASTEL_BASE = '#F3F5F4';
const EDGE_BASE = '#C4CCC8';
/** How much of the bold colour goes into the fill and into the edge line */
export const FILL_STRENGTH = 0.12;
export const EDGE_STRENGTH = 0.35;

type RGB = [number, number, number];

const toRgb = (hex: string): RGB => {
	const h = hex.replace('#', '');
	return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
};
const toHex = (rgb: RGB) =>
	'#' + rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('').toUpperCase();

/** `amount` of `colour` mixed into `base`, as CSS color-mix(in srgb) does */
export function mix(colour: string, base: string, amount: number): string {
	const a = toRgb(colour);
	const b = toRgb(base);
	return toHex([0, 1, 2].map((i) => b[i] + (a[i] - b[i]) * amount) as RGB);
}

/** WCAG relative luminance */
function luminance(hex: string): number {
	const [r, g, b] = toRgb(hex).map((v) => {
		const c = v / 255;
		return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two colours, 1 to 21 */
export function contrast(a: string, b: string): number {
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
}

export interface LaneTint {
	/** Pastel band colour (Simple and BPMN) */
	fill: string;
	/** Line between lanes and beside the lane name */
	edge: string;
}

/** Dark theme (B51): the same mix into the dark paper, a little stronger so the bands still show */
const DARK_TINTS: LaneTint[] = INFO_COLOURS.map((c) => ({ fill: mix(c, '#15222C', 0.16), edge: mix(c, '#2C3F4B', 0.45) }));

/** Pastel fill and edge for each entry of INFO_COLOURS, same order and length */
export const LANE_TINTS: LaneTint[] = INFO_COLOURS.map((c) => ({
	fill: mix(c, PASTEL_BASE, FILL_STRENGTH),
	edge: mix(c, EDGE_BASE, EDGE_STRENGTH)
}));

/**
 * Tint index for a new lane: the palette entry the fewest existing lanes use,
 * the earliest on a tie. A new map's lanes so take all six colours in order,
 * and a map that has lost a lane fills the gap before repeating a colour.
 */
export function nextTint(used: (number | undefined)[]): number {
	const count = LANE_TINTS.map(() => 0);
	for (const t of used) count[(((t ?? 0) % count.length) + count.length) % count.length]++;
	return count.indexOf(Math.min(...count));
}

/** The tint for a lane's tint index; any whole number works, it wraps round */
export const laneTint = (index: number | undefined, dark = false): LaneTint =>
	(dark ? DARK_TINTS : LANE_TINTS)[(((index ?? 0) % LANE_TINTS.length) + LANE_TINTS.length) % LANE_TINTS.length];
