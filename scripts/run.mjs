// Runs a TypeScript script through Vite, so `$lib` imports and Svelte libraries
// resolve exactly as they do in the app. The script must export `main(args)`.
//
//   node scripts/run.mjs scripts/measure.ts [args...]
import { resolve } from 'node:path';
import { createServer } from 'vite';

const [file, ...args] = process.argv.slice(2);
if (!file) {
	console.error('Usage: node scripts/run.mjs <script.ts> [args...]');
	process.exit(2);
}

const server = await createServer({
	logLevel: 'error',
	appType: 'custom',
	server: { middlewareMode: true, hmr: false, ws: false },
	optimizeDeps: { noDiscovery: true, include: [] }
});
try {
	const mod = await server.ssrLoadModule(resolve(file));
	if (typeof mod.main !== 'function') throw new Error(`${file} does not export main()`);
	await mod.main(args);
} catch (err) {
	console.error(err instanceof Error ? (err.stack ?? err.message) : err);
	process.exitCode = 1;
} finally {
	await server.close();
}
