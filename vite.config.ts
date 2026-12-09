import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vitest/config';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { codeChanged, fromDescribe, fromVersionFile, type Version } from './src/lib/version';
import { thirdPartyNotices } from './src/lib/third-party-notices';

/** Which build this is, worked out once when Vite starts (B30). Dev has git; prod has version.json. */
function readVersion(): Version {
	// The portable one-file build has its own numbering: "Mini version 1" (scripts/build-portable.mjs)
	const mini = Number(process.env.WAYPOINT_MINI);
	if (Number.isInteger(mini) && mini > 0) return { kind: 'mini', mini };
	// scripts/package.ps1 builds a trial package from a git archive (no .git) and passes git describe (B33)
	if (process.env.WAYPOINT_DESCRIBE) return fromDescribe(process.env.WAYPOINT_DESCRIBE);
	const root = process.cwd();
	if (existsSync(join(root, '.git'))) {
		const local = process.env.LOCALAPPDATA;
		const copilot = local && existsSync(local) ? readdirSync(local).find((d) => d.startsWith('github-copilot-git-')) : undefined;
		const gits = [copilot && local ? join(local, copilot, 'cmd', 'git.exe') : null, 'git'].filter((g): g is string => !!g);
		for (const git of gits) {
			try {
				const run = (args: string[]) => execFileSync(git, args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
				const out = run(['describe', '--tags', '--match', 'release-*', '--long']).trim();
				// B60: uncommitted doc files (the Brain's plan edits) do not count as changes
				const status = run(['--no-optional-locks', 'status', '--porcelain', '-z', '--untracked-files=no']);
				return fromDescribe(codeChanged(status) ? `${out}-dirty` : out);
			} catch {
				/* try the next git */
			}
		}
		return { kind: 'unknown' };
	}
	const file = join(root, 'version.json');
	return existsSync(file) ? fromVersionFile(readFileSync(file, 'utf8')) : { kind: 'unknown' };
}

export default defineConfig({
	plugins: [sveltekit(), thirdPartyNotices()],
	// The portable build (svelte.config.js) inlines fonts too, so the one file carries everything
	...(process.env.WAYPOINT_PORTABLE === '1' ? { build: { assetsInlineLimit: () => true } } : {}),
	define: {
		__WAYPOINT_VERSION__: JSON.stringify(readVersion()),
		// The colleague package (B33): sign-in, SharePoint and Teams off and not mentioned
		__WAYPOINT_PACKAGE__: JSON.stringify(process.env.WAYPOINT_PACKAGE === '1'),
		// Mermaid as a picture style (B46): WAYPOINT_MERMAID=0 leaves the style and the library out of the build
		__WAYPOINT_MERMAID__: JSON.stringify(process.env.WAYPOINT_MERMAID !== '0')
	},
	// Missed by Vite's start-up scan or only imported lazily: a cold dev server would find these later, re-bundle
	// every dependency and reload open pages; Mermaid could then load half old, half new (B46)
	optimizeDeps: { include: ['@xyflow/svelte', '@azure/msal-browser', ...(process.env.WAYPOINT_MERMAID !== '0' ? ['mermaid'] : [])] },
	test: {
		include: ['tests/**/*.test.ts'],
		environment: 'node'
	}
});
