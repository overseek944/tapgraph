// @ts-check
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const TEMPLATE = fileURLToPath(new URL('./template.html', import.meta.url));
const require = createRequire(import.meta.url);
const LIBS = ['cytoscape/dist/cytoscape.min.js', 'dagre/dist/dagre.min.js', 'cytoscape-dagre/cytoscape-dagre.js'];

/**
 * Self-contained HTML report: the template with graph + analysis + charters embedded.
 * By default the graph library loads from a CDN (small file, easy to share).
 * offline:true inlines it instead, for networks that block CDNs.
 */
export function buildViewer({ graph, analysis, charters, title = '', offline = false, expected = null }) {
  const data = JSON.stringify({ graph, analysis, charters, title, expected }).replace(/</g, '\\u003c');
  let html = readFileSync(TEMPLATE, 'utf8').replace('__TAPGRAPH_DATA__', () => data);
  if (offline) {
    const inline = LIBS.map((p) => `<script>${readFileSync(require.resolve(p), 'utf8').replace(/<\/script/gi, '<\\/script')}</script>`).join('\n');
    html = html.replace(/<script src="https:[^"]+"><\/script>\n?/g, '').replace('<script>\n(() => {', () => inline + '\n<script>\n(() => {');
  }
  return html;
}
