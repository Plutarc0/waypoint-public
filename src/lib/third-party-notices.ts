// Third-party notices (licence review point 1): every npm package whose code or files end up in a build, with its
// licence and copyright text. Built from the modules Vite actually bundled, so a new library is never missed.
// The client build writes third-party-notices.txt next to the page; build-portable.mjs puts it inside the Mini.
// It sits in src (not scripts) because vite.config.ts imports it, and every copy of Waypoint ships src.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, sep } from 'node:path';
import type { Plugin } from 'vite';

export const NOTICES_FILE = 'third-party-notices.txt';

/** Fonts are pulled in from CSS by file path, so they are not always in the module graph: listed by hand */
const ALWAYS = ['@fontsource-variable/public-sans', '@fontsource-variable/bricolage-grotesque'];

interface Pkg {
	name: string;
	version: string;
	license: string;
	source: string;
	text: string;
}

/** The package folder that holds a module: the deepest node_modules/<name> or node_modules/@scope/<name> */
function packageDir(id: string): string | null {
	const path = id.replace(/^\0/, '').split('?')[0];
	const marker = `${sep}node_modules${sep}`;
	const at = path.lastIndexOf(marker);
	if (at < 0) return null;
	const rest = path.slice(at + marker.length).split(sep);
	const n = rest[0].startsWith('@') ? 2 : 1;
	if (rest.length <= n) return null;
	return path.slice(0, at + marker.length) + rest.slice(0, n).join(sep);
}

function licenceText(dir: string): string {
	const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying|notice)(\.(md|txt|markdown))?$/i.test(f) || /^licen[cs]e[-.]/i.test(f));
	return file ? readFileSync(join(dir, file), 'utf8').trim() : '';
}

function readPkg(dir: string): Pkg | null {
	const file = join(dir, 'package.json');
	if (!existsSync(file)) return null;
	const p = JSON.parse(readFileSync(file, 'utf8'));
	if (!p.name) return null;
	let license = typeof p.license === 'string' ? p.license : p.license?.type ?? (Array.isArray(p.licenses) ? p.licenses.map((l: { type: string }) => l.type).join(' OR ') : 'see text');
	let text = licenceText(dir);
	license = license.replace(/^\((.*)\)$/, '$1');
	if (license === 'see text' && /^(the )?mit license/i.test(text)) license = 'MIT';
	const repo = typeof p.repository === 'string' ? p.repository : p.repository?.url;
	let source = (p.homepage || repo || '').replace(/^git\+/, '').replace(/\.git$/, '').replace(/^git:\/\//, 'https://').replace(/^github:/, '');
	// npm's shorthand "owner/repo" means a GitHub repository
	if (/^[\w.-]+\/[\w.-]+$/.test(source)) source = `https://github.com/${source}`;
	if (!text) {
		const author = typeof p.author === 'string' ? p.author : p.author?.name;
		text = `${license} licence${author ? `, copyright ${author}` : ''}. The package ships no licence file.`;
	}
	return { name: p.name, version: p.version ?? '', license, source, text };
}

/** The notices as plain text, one section per package, sorted by name */
export function formatNotices(pkgs: Pkg[], own = ''): string {
	const head = [
		...(own ? ['==== Waypoint ====', '', own.trim(), '', ''] : []),
		'Waypoint includes the open-source software and fonts below. Their licences ask that these notices go with every copy.',
		'',
		...pkgs.map((p) => `- ${p.name} ${p.version} (${p.license})`),
		''
	];
	const body = pkgs.map((p) => [`==== ${p.name} ${p.version} (${p.license}) ====`, ...(p.source ? [`Source: ${p.source}`] : []), '', p.text, ''].join('\n'));
	return [...head, ...body].join('\n');
}

export function thirdPartyNotices(): Plugin {
	let ssr = false;
	let root = process.cwd();
	return {
		name: 'waypoint-third-party-notices',
		apply: 'build',
		configResolved(c) {
			ssr = !!c.build.ssr;
			root = c.root;
		},
		generateBundle() {
			if (ssr) return;
			const dirs = new Set<string>();
			for (const id of this.getModuleIds()) {
				const dir = packageDir(id);
				// Only modules that made it into an output chunk or asset: tree-shaken packages are not shipped
				if (dir && this.getModuleInfo(id)?.isIncluded !== false) dirs.add(dir);
			}
			for (const name of ALWAYS) dirs.add(join(root, 'node_modules', name));
			const byName = new Map<string, Pkg>();
			for (const dir of dirs) {
				// A module can sit in a sub-folder with its own package.json (e.g. "type" only): walk up to the named one
				let d = dir;
				let p = readPkg(d);
				while (!p && dirname(d) !== d) p = readPkg((d = dirname(d)));
				if (p && !byName.has(`${p.name}@${p.version}`)) byName.set(`${p.name}@${p.version}`, p);
			}
			const pkgs = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
			this.emitFile({ type: 'asset', fileName: NOTICES_FILE, source: formatNotices(pkgs, existsSync(join(root, 'LICENSE')) ? readFileSync(join(root, 'LICENSE'), 'utf8') : '') });
		}
	};
}
