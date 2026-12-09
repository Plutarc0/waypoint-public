/**
 * Mermaid as a picture style (B46). The only file that imports the `mermaid` library. The
 * Picture dialog reaches it through EXTRA_STYLES (styles.ts), which loads this file only when
 * Mermaid is picked, so nothing else loads Mermaid. Draws toMermaid()'s code (B40, the same
 * options as the Mermaid code dialog) with Mermaid itself: bundled, offline, strict security,
 * labels as SVG text (HTML labels would stop the PNG: a canvas will not export them). Waypoint
 * frames it with its title, footer and Draft marker (frame.ts).
 *
 * To remove Mermaid drawing: see styles.ts.
 */
import mermaid from 'mermaid';
import type { Edge, Node } from '@xyflow/svelte';
import type { ProcessMeta } from '$lib/types';
import { toMermaid, type MermaidOptions } from '$lib/export/mermaid';
import { FONT, type Infographic } from '$lib/export/infographic';
import { framePicture, nestable } from '$lib/export/frame';
import type { FrameOptions, StyleValues } from '$lib/export/styles';

let ready = false;

export async function draw(meta: ProcessMeta, nodes: Node[], edges: Edge[], values: StyleValues, frame: FrameOptions): Promise<Infographic> {
	if (!ready) {
		mermaid.initialize({
			startOnLoad: false,
			securityLevel: 'strict',
			htmlLabels: false,
			fontFamily: FONT,
			// Same code, same picture: Copy code and Save .svg give identical text
			deterministicIds: true,
			handDrawnSeed: 1,
			flowchart: { useMaxWidth: false }
		});
		ready = true;
	}
	const opt: MermaidOptions = {
		direction: values.direction === 'TB' ? 'TB' : 'LR',
		lanes: values.lanes !== false,
		colours: values.colours !== false
	};
	const { svg } = await mermaid.render(`${frame.idPrefix}-mermaid`, toMermaid(meta, nodes, edges, opt));
	return framePicture(meta, nestable(svg), frame);
}
