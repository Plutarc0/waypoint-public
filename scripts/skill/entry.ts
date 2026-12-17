// Entry point of the skill's one-file compile.mjs (scripts/build-skill.mjs bundles it)
import { main } from '../compile';

await main(process.argv.slice(2));
