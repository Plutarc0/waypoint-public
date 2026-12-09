/**
 * Which build a window runs (B30). One numbering scheme: the release number.
 * Worked out when Vite starts (vite.config.ts) and passed to the app as __WAYPOINT_VERSION__:
 *   dev  (has .git): from `git describe --tags --match release-* --long`, plus "-dirty" when
 *                    `git status` lists a changed file that is not a doc file (B60, `codeChanged`)
 *   prod (no .git):  from version.json, written into prod's root by scripts/ship.ps1
 *   mini:            the portable one-file build (scripts/build-portable.mjs), numbered on its own (R12)
 * Pure, so it can be tested and imported by vite.config.ts.
 */
export type Version =
	| { kind: 'prod'; release: number }
	| { kind: 'mini'; mini: number }
	| { kind: 'dev'; release: number; ahead: number; hash: string; changes: boolean }
	| { kind: 'unknown' };

/** "release-008-2-g5f2ea7a-dirty" → dev, release 8, 2 commits on, changes */
export function fromDescribe(text: string | null | undefined): Version {
	const m = /^release-(\d+)-(\d+)-g([0-9a-f]+)(-dirty)?$/.exec((text ?? '').trim());
	if (!m) return { kind: 'unknown' };
	return { kind: 'dev', release: Number(m[1]), ahead: Number(m[2]), hash: m[3], changes: !!m[4] };
}

/** Doc files never count as changes for the dev label (B60): any *.md, and everything in roles/, log/ and mockups/ (B68) */
export const isDocPath = (path: string): boolean => /\.md$/i.test(path) || /^(roles|log|mockups)\//.test(path);

/**
 * True when `git status --porcelain -z --untracked-files=no` lists a file that is not a doc file (B60),
 * so the Brain can save the plan mid-run without the dev label (and b30) saying "changes".
 * Entries are "XY path"; a rename or copy is followed by its old path as a separate entry.
 */
export function codeChanged(porcelainZ: string): boolean {
	const parts = porcelainZ.split('\0');
	for (let i = 0; i < parts.length; i++) {
		const entry = parts[i];
		if (entry.length < 4) continue;
		if (!isDocPath(entry.slice(3))) return true;
		if (entry[0] === 'R' || entry[0] === 'C') {
			i++;
			if (parts[i] && !isDocPath(parts[i])) return true;
		}
	}
	return false;
}

/** version.json in prod: { "release": 9 } (or "release-009") */
export function fromVersionFile(text: string | null | undefined): Version {
	try {
		const raw = JSON.parse(text ?? '');
		const r = typeof raw?.release === 'number' ? raw.release : Number(/^release-(\d+)$/.exec(String(raw?.release))?.[1]);
		return Number.isInteger(r) && r > 0 ? { kind: 'prod', release: r } : { kind: 'unknown' };
	} catch {
		return { kind: 'unknown' };
	}
}

/**
 * The note under Connections in Process details (B34). The .env file and the README mean nothing
 * to someone using a released copy, so only dev names them. The colleague package (B33) has
 * no sign-in, SharePoint or Teams at all, so it says where maps are kept instead.
 */
export function connectionsNote(v: Version, pkg = false): string {
	if (pkg) return 'Nothing leaves this computer: maps are saved in this browser, or in a folder you choose.';
	return v.kind === 'dev'
		? 'Sign-in, SharePoint lists and Teams are set up in the .env file. The README explains each one.'
		: 'Ask whoever looks after Waypoint to set up sign-in, SharePoint and Teams.';
}

/**
 * What the top bar shows, and its tooltip. `short` is used when the top bar would not fit
 * otherwise (B37): "Dev 10+3" ("*" for uncommitted changes); the tooltip then starts with the full text.
 */
export function versionLabel(v: Version): { text: string; short: string; tip: string } {
	if (v.kind === 'mini') return { text: `Mini version ${v.mini}`, short: `Mini ${v.mini}`, tip: `Waypoint Mini, the portable one-file copy, version ${v.mini}` };
	if (v.kind === 'prod') return { text: `Release ${v.release}`, short: `Release ${v.release}`, tip: `Waypoint release ${v.release}` };
	if (v.kind === 'dev') {
		const text = `Dev: release ${v.release} + ${v.ahead}${v.changes ? ' + changes' : ''}`;
		const short = `Dev ${v.release}+${v.ahead}${v.changes ? '*' : ''}`;
		const tip = `Development copy, ${v.ahead} commit${v.ahead === 1 ? '' : 's'} after release ${v.release} (commit ${v.hash})${v.changes ? ', with uncommitted changes' : ''}`;
		return { text, short, tip };
	}
	return { text: 'Version unknown', short: 'Version unknown', tip: 'This copy does not say which release it is' };
}
