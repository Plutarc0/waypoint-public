import adapter from '@sveltejs/adapter-static';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';

/**
 * The portable build (`npm run build:portable`): one self-contained index.html that runs when opened
 * straight from a file, for example from a thumb drive, with no web server. Scripts, styles and fonts
 * are inlined, and pages are addressed by the part after # so a file:// address works.
 */
const portable = process.env.WAYPOINT_PORTABLE === '1';

/** @type {import('@sveltejs/kit').Config} */
const config = {
	preprocess: vitePreprocess(),
	kit: {
		// Single-page app output. Deploys as-is to Azure Static Web Apps.
		adapter: portable ? adapter({ pages: 'build-portable', assets: 'build-portable', fallback: undefined, strict: false }) : adapter({ fallback: 'index.html' }),
		...(portable ? { output: { bundleStrategy: 'inline' }, router: { type: 'hash' }, paths: { relative: true }, files: { routes: 'src/routes-portable' } } : {}),
		// Type-check the build scripts (npm run measure) along with the app
		typescript: {
			config: (cfg) => {
				cfg.include.push('../scripts/**/*.ts');
			}
		}
	}
};

export default config;
