// Builds the Claude skill (B86): build-skill/waypoint-map-compiler/ with SKILL.md and one self-contained
// compile.mjs (needs only Node 18+, no checkout, no npm install), and build-skill/waypoint-map-compiler.zip
// to upload to Claude.
//
//   node scripts/build-skill.mjs
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { zipFiles } from './skill/zip.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const name = 'waypoint-map-compiler';
const out = join(root, 'build-skill');
const dir = join(out, name);
rmSync(out, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });

await build({
	configFile: false,
	logLevel: 'warn',
	root,
	resolve: {
		alias: {
			$lib: join(root, 'src/lib'),
			// Only MarkerType is used at run time; it lives in the plain-JS core, not the Svelte components
			'@xyflow/svelte': '@xyflow/system'
		}
	},
	build: {
		ssr: join(root, 'scripts/skill/entry.ts'),
		outDir: dir,
		emptyOutDir: false,
		minify: false,
		target: 'node18',
		rollupOptions: { output: { format: 'es', entryFileNames: 'compile.mjs', inlineDynamicImports: true } }
	},
	ssr: { noExternal: true, target: 'node' }
});

const header = '#!/usr/bin/env node\n// Waypoint map compiler, bundled from waypoint-public scripts/compile.ts. MIT licence.\n';
const script = join(dir, 'compile.mjs');
writeFileSync(script, header + readFileSync(script, 'utf8'));
writeFileSync(join(dir, 'SKILL.md'), readFileSync(join(root, 'scripts/skill/SKILL.md')));

const files = ['SKILL.md', 'compile.mjs'].map((f) => ({ name: `${name}/${f}`, data: readFileSync(join(dir, f)) }));
writeFileSync(join(out, `${name}.zip`), zipFiles(files));
console.log(`Skill: ${dir} (compile.mjs ${readFileSync(script).length} bytes) and ${join(out, name + '.zip')}`);
