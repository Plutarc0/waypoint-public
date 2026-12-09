// npm run build:portable: one self-contained build-portable/Waypoint Mini <n>.html that opens straight from a
// file (a thumb drive, a shared folder), with no web server. Works the same on Windows, macOS and Linux.
// Sign-in, SharePoint and Teams are left out (WAYPOINT_PACKAGE), as they need a web address.
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Waypoint Mini's version: shown in its top bar and in the file name. Raise it for each new thumb-drive copy. */
const MINI_VERSION = 2;

const env = { ...process.env, WAYPOINT_PORTABLE: '1', WAYPOINT_PACKAGE: '1', WAYPOINT_MINI: String(MINI_VERSION) };
const r = spawnSync('npx', ['vite', 'build'], { stdio: 'inherit', env, shell: process.platform === 'win32' });
if (r.status !== 0) process.exit(r.status ?? 1);

// Keep only the page, named with its version: everything it needs is inside it, and the tab icon goes in as well
const out = 'build-portable';
const icon = readFileSync(join(out, 'favicon.svg'));
const name = `Waypoint Mini ${MINI_VERSION}.html`;
const page = join(out, name);
// Third-party notices (src/lib/third-party-notices.ts) go in as a comment right after the doctype: readable in any
// text editor, and the About box shows the same text. "-->" would end the comment early, so it is broken up.
const notices = readFileSync(join(out, 'third-party-notices.txt'), 'utf8').replaceAll('-->', '-- >');
const html = readFileSync(join(out, 'index.html'), 'utf8')
	.replace(/^(<!doctype html>)/i, (doctype) => `${doctype}\n<!-- THIRD-PARTY NOTICES\n\n${notices}\n-->`)
	.replace('href="/favicon.svg"', `href="data:image/svg+xml;base64,${icon.toString('base64')}"`)
	.replace('<title>Waypoint</title>', `<title>Waypoint Mini ${MINI_VERSION}</title>`);
if (!html.includes('<!-- THIRD-PARTY NOTICES')) throw new Error('The page has no doctype to put the third-party notices after');
writeFileSync(page, html);
for (const f of readdirSync(out)) if (f !== name) rmSync(join(out, f), { recursive: true, force: true });
console.log(`Portable Waypoint: ${page}. Copy it anywhere and double-click it.`);
