/**
 * Picture styles drawn by another library (B46), next to Simple, BPMN and Infographic. The
 * library loads only when the style is picked (`draw` imports it), so nothing here adds to
 * what loads on opening Waypoint. The Picture dialog shows each entry's choices and ticks.
 *
 * Mermaid is built unless WAYPOINT_MERMAID=0 (then no Mermaid chunk is emitted). To remove it
 * for good: delete its entry below and `src/lib/export/mermaid-draw.ts`, then
 * `npm uninstall mermaid` (README, "Mermaid pictures"). B40's Mermaid code export stays.
 */
import type { Edge, Node } from '@xyflow/svelte';
import type { Infographic } from '$lib/export/infographic';
import type { ProcessMeta } from '$lib/types';

/** What Waypoint draws around the library's picture (frame.ts) */
export interface FrameOptions {
	title: boolean;
	footer: boolean;
	statusMark: boolean;
	scope?: string;
	liveUrl?: string;
	interactive?: boolean;
	/** Keeps ids unique when several pictures share a page */
	idPrefix: string;
}

export type StyleValues = Record<string, string | boolean>;

export interface ExtraStyle {
	id: string;
	label: string;
	/** Segmented choices; the first option is the default */
	choices: { key: string; label: string; options: [string, string][] }[];
	/** Ticks under Show, on by default */
	ticks: { key: string; label: string }[];
	/** Said under the Interactive tick */
	interactiveNote: string;
	draw(meta: ProcessMeta, nodes: Node[], edges: Edge[], values: StyleValues, frame: FrameOptions): Promise<Infographic>;
}

export const EXTRA_STYLES: ExtraStyle[] = [
	...(__WAYPOINT_MERMAID__
		? [
				{
					id: 'mermaid',
					label: 'Mermaid',
					choices: [{ key: 'direction', label: 'Direction', options: [['LR', 'Left to right'], ['TB', 'Top to bottom']] as [string, string][] }],
					ticks: [
						{ key: 'lanes', label: 'Lanes' },
						{ key: 'colours', label: 'Colours' }
					],
					interactiveNote: 'Zoom and pan only: Mermaid pictures show no step details on hover.',
					draw: async (...a: Parameters<ExtraStyle['draw']>) => (await import('$lib/export/mermaid-draw')).draw(...a)
				}
			]
		: [])
];

/** The starting values for a style: first option of each choice, every tick on */
export const styleDefaults = (s: ExtraStyle): StyleValues =>
	Object.fromEntries([...s.choices.map((c) => [c.key, c.options[0][0]]), ...s.ticks.map((t) => [t.key, true])]);
