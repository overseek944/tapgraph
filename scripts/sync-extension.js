// The extension ships its own copy of the page agent (extensions cannot load files
// from outside their folder). Run `npm run sync:extension` after editing the agent;
// test/agent-sync.test.js fails if the copy is stale.
import { copyFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const from = fileURLToPath(new URL('../src/agent/page-agent.js', import.meta.url));
const to = fileURLToPath(new URL('../extension/page-agent.js', import.meta.url));
copyFileSync(from, to);
console.log('extension/page-agent.js synced');
