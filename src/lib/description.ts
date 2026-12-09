/**
 * Step descriptions as lines and bullets. A description stays one string in the
 * map; each line break starts a new line, and a line starting with "- " is a
 * bullet. Nothing else is read as markup: no HTML, no Markdown. Used by the hover
 * card, the interactive export and the BPMN documentation, so all show the same.
 */

/** One paragraph line, or a run of consecutive bullets */
export type DescBlock = { type: 'line'; text: string } | { type: 'bullets'; items: string[] };

const BULLET = /^\s*- +/;

/** Line breaks as \n, trailing spaces gone, blank lines at either end dropped */
export function descriptionText(s: string | undefined | null): string {
	return (s ?? '')
		.replace(/\r\n?/g, '\n')
		.split('\n')
		.map((l) => l.replace(/\s+$/, ''))
		.join('\n')
		.replace(/^\n+|\n+$/g, '');
}

/** The description as blocks: a single-line description is one line, as before */
export function descriptionBlocks(s: string | undefined | null): DescBlock[] {
	const out: DescBlock[] = [];
	for (const raw of descriptionText(s).split('\n')) {
		// A blank line, or a bullet not filled in yet ("- " loses its space when trimmed)
		if (!raw.trim() || raw.trim() === '-') continue;
		if (BULLET.test(raw)) {
			const item = raw.replace(BULLET, '').trim();
			if (!item) continue;
			const last = out[out.length - 1];
			if (last?.type === 'bullets') last.items.push(item);
			else out.push({ type: 'bullets', items: [item] });
		} else out.push({ type: 'line', text: raw.trim() });
	}
	return out;
}

/** Words and non-empty lines, for the map check's long-description advice */
export function descriptionSize(s: string | undefined | null): { words: number; lines: number } {
	const t = descriptionText(s);
	return {
		words: t.split(/\s+/).filter((w) => w && w !== '-').length,
		lines: t.split('\n').filter((l) => l.trim()).length
	};
}

/** Over this many words or lines a description gets advice in the map check */
export const LONG_DESCRIPTION = { words: 60, lines: 5 };
