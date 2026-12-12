// The extension ships its own copies of the page agent and the core engine (extensions cannot
// load files from outside their folder). Run `npm run sync:extension` after editing either;
// a test fails if a copy is stale.
import { copyFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const SYNCED = [
  ['src/agent/page-agent.js', 'extension/page-agent.js'],
  ...['hash', 'fingerprint', 'graph', 'coverage', 'expected', 'live', 'guide'].map((f) => [`src/core/${f}.js`, `extension/core/${f}.js`]),
];
const root = (p) => fileURLToPath(new URL('../' + p, import.meta.url));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  mkdirSync(root('extension/core'), { recursive: true });
  for (const [from, to] of SYNCED) copyFileSync(root(from), root(to));
  console.log(`extension synced (${SYNCED.length} files)`);
}
