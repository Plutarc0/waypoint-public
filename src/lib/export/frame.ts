/**
 * A picture drawn by another library (B46, styles.ts), framed the Waypoint way: title and
 * purpose on top, the footer underneath (B05) and the "Draft" or "In review" marker in the top
 * right corner, on the light background of the Simple and BPMN pictures. Same sizes and places
 * as buildInfographic with the keys off. With `interactive`, the result carries `parts`, so
 * interactiveHtml gives it the B09a zoom and pan (it has no step details).
 */
import type { ProcessMeta } from '$lib/types';
import { STATUS_LABEL } from '$lib/util';
import { FONT, FOOT_LH, FOOT_SIZE, MARK_COLOUR, esc, fit, footerLines, footerParts, textWidth, type Infographic } from '$lib/export/infographic';
import { PLAIN_THEME } from '$lib/export/notations';
import type { FrameOptions } from '$lib/export/styles';

const PAD = 36;
const r1 = (v: number) => Math.round(v * 10) / 10;

/** The drawn picture: one `<svg>` element with its own width and height */
export interface InnerPicture {
	svg: string;
	width: number;
	height: number;
}

export function framePicture(meta: ProcessMeta, inner: InnerPicture, opts: FrameOptions): Infographic {
	const t = PLAIN_THEME;
	const p = opts.idPrefix;
	const titleText = meta.title || 'Untitled process';
	const subText = meta.description || (meta.owner ? `Process owner: ${meta.owner}` : '');
	const headerH = opts.title ? (subText ? 88 : 60) : 0;
	const width = Math.round(Math.max(inner.width + PAD * 2, opts.title ? 520 : 0));

	const footer = opts.footer ? footerLines(footerParts(meta, opts.scope), width - PAD * 2, FOOT_SIZE) : [];
	const live = opts.footer && opts.liveUrl ? fit(`Live map: ${opts.liveUrl}`, width - PAD * 2, FOOT_SIZE, false) : '';
	const footLines = footer.length + (live ? 1 : 0);
	const footerH = footLines ? 18 + footLines * FOOT_LH : 0;
	const height = Math.round(PAD * 2 + headerH + inner.height + footerH);

	const markText = opts.statusMark && meta.status !== 'published' ? (STATUS_LABEL[meta.status] ?? '').toUpperCase() : '';
	const markW = markText ? textWidth(markText, 11, true) * 1.15 + 22 : 0;
	const titleRoom = width - PAD * 2 - (markText ? markW + 16 : 0);

	const mapX = PAD + Math.max(0, (width - PAD * 2 - inner.width) / 2);
	const mapY = PAD + headerH;
	const map = `<g transform="translate(${r1(mapX)} ${mapY})">${inner.svg}</g>`;

	const out: string[] = [
		`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" ` +
			`role="img" aria-labelledby="${p}-title${subText ? ` ${p}-desc` : ''}" font-family="${esc(FONT)}">`,
		`<title id="${p}-title">${esc(titleText)}</title>`
	];
	if (subText) out.push(`<desc id="${p}-desc">${esc(subText)}</desc>`);
	out.push(`<rect width="${width}" height="${height}" rx="18" fill="${t.bg}"/>`);
	if (opts.title) {
		out.push(`<text x="${PAD}" y="${PAD + 26}" font-size="26" font-weight="800" fill="${t.text}">${esc(fit(titleText, titleRoom, 26, true))}</text>`);
		if (subText) out.push(`<text x="${PAD}" y="${PAD + 54}" font-size="14.5" fill="${t.text2}">${esc(fit(subText, width - PAD * 2, 14.5, false))}</text>`);
	}
	out.push(map);
	if (footLines) {
		const fy = mapY + inner.height + 18;
		out.push(`<g class="wp-footer" font-size="${FOOT_SIZE}" fill="${t.text2}">`);
		footer.forEach((l, i) => out.push(`<text x="${PAD}" y="${r1(fy + i * FOOT_LH + 12)}">${esc(l)}</text>`));
		if (live) out.push(`<a href="${esc(opts.liveUrl!)}" target="_blank"><text x="${PAD}" y="${r1(fy + footer.length * FOOT_LH + 12)}" text-decoration="underline">${esc(live)}</text></a>`);
		out.push('</g>');
	}
	if (markText) {
		const mx = width - PAD - markW;
		const my = opts.title ? PAD + 6 : 7;
		out.push(
			`<g class="wp-status-mark"><rect x="${r1(mx)}" y="${my}" width="${r1(markW)}" height="22" rx="11" fill="none" stroke="${MARK_COLOUR}" stroke-width="1.5"/>` +
				`<text x="${r1(mx + markW / 2)}" y="${my + 11}" text-anchor="middle" dominant-baseline="central" font-size="11" font-weight="800" letter-spacing="1.2" fill="${MARK_COLOUR}">${esc(markText)}</text></g>`
		);
	}
	out.push('</svg>');

	return {
		svg: out.join('\n'),
		width,
		height,
		details: [],
		title: titleText,
		parts: opts.interactive
			? {
					defs: '<defs></defs>',
					map,
					mapY,
					mapH: inner.height,
					title: opts.title ? titleText : '',
					sub: opts.title ? subText : '',
					mark: markText,
					laneKey: [],
					shapeKey: [],
					footer: opts.footer ? footerParts(meta, opts.scope) : [],
					liveUrl: opts.footer && opts.liveUrl ? opts.liveUrl : undefined
				}
			: undefined
	};
}

/**
 * A library's SVG made ready to nest: explicit width and height from its viewBox, no
 * max-width style, so it draws at its own size inside the frame.
 */
export function nestable(svg: string): InnerPicture {
	const root = /<svg\b[^>]*>/.exec(svg);
	if (!root) throw new Error('the picture has no SVG');
	const vb = /viewBox="\s*([-\d.]+)[\s,]+([-\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*"/.exec(root[0]);
	if (!vb) throw new Error('the picture has no size');
	const width = Math.ceil(Number(vb[3]));
	const height = Math.ceil(Number(vb[4]));
	const tag = root[0]
		.replace(/\s(width|height)="[^"]*"/g, '')
		.replace(/\sstyle="[^"]*"/, '')
		.replace(/^<svg\b/, `<svg width="${width}" height="${height}"`);
	return { svg: tag + svg.slice(root.index + root[0].length), width, height };
}
