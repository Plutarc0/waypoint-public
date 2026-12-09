/**
 * Process names in a narrow list (B25). Names wrap to two lines; past that the end is cut.
 * When two names would still look the same once cut, those names are cut in the middle
 * instead: the first words, then "…", then the end from where they start to differ.
 * Pure: the caller passes a text-width function (canvas measureText in the app).
 */
export type Measure = (text: string) => number;

export const ELLIPSIS = '…';

/** Greedy word wrap, as the browser does for normal text; a word wider than the line is broken. */
export function wrapLines(text: string, width: number, measure: Measure): string[] {
	const lines: string[] = [];
	let line = '';
	for (const word of text.split(/\s+/).filter(Boolean)) {
		const next = line ? `${line} ${word}` : word;
		if (measure(next) <= width) {
			line = next;
			continue;
		}
		if (line) lines.push(line);
		// A single word longer than the line: break it by characters
		let rest = word;
		while (measure(rest) > width && rest.length > 1) {
			let n = rest.length - 1;
			while (n > 1 && measure(rest.slice(0, n)) > width) n--;
			lines.push(rest.slice(0, n));
			rest = rest.slice(n);
		}
		line = rest;
	}
	if (line) lines.push(line);
	return lines;
}

export const fits = (text: string, width: number, measure: Measure, maxLines = 2) =>
	wrapLines(text, width, measure).length <= maxLines;

/**
 * What the list shows of a name when it is cut at the end after `maxLines` lines:
 * the text of those lines (the ellipsis itself is left out, as it is the same for all).
 */
export function visiblePart(text: string, width: number, measure: Measure, maxLines = 2): string {
	const lines = wrapLines(text, width, measure);
	if (lines.length <= maxLines) return lines.join(' ');
	// The last visible line also has to make room for the ellipsis
	const shown = lines.slice(0, maxLines);
	let last = shown[maxLines - 1];
	while (last && measure(last + ELLIPSIS) > width) last = last.slice(0, -1);
	shown[maxLines - 1] = last;
	return shown.join(' ').trimEnd();
}

const words = (t: string) => t.split(/\s+/).filter(Boolean);
const norm = (t: string) => words(t).join(' ').toLowerCase();

/**
 * Labels for a list of names: the name itself, unless it would look the same as another name
 * once cut; those get a middle cut that fits in `maxLines` lines.
 */
export function listLabels(names: string[], width: number, measure: Measure, maxLines = 2): string[] {
	const seen = names.map((n) => norm(visiblePart(n, width, measure, maxLines)));
	return names.map((name, i) => {
		if (fits(name, width, measure, maxLines)) return name;
		const others = names.filter((n, j) => j !== i && seen[j] === seen[i] && norm(n) !== norm(name));
		if (!others.length) return name;
		// First word where this name differs from every name it would be confused with
		const w = words(name);
		let d = 0;
		for (const o of others) {
			const ow = words(o).map((x) => x.toLowerCase());
			let k = 0;
			while (k < w.length && k < ow.length && w[k].toLowerCase() === ow[k]) k++;
			d = Math.max(d, k);
		}
		const tail = w.slice(d).join(' ');
		// Keep as many leading words as still fit with the tail (a long tail is cut at its end by the list)
		for (let k = d - 1; k > 0; k--) {
			const label = `${w.slice(0, k).join(' ')} ${ELLIPSIS} ${tail}`;
			if (fits(label, width, measure, maxLines)) return label;
		}
		return `${ELLIPSIS} ${tail}`;
	});
}
