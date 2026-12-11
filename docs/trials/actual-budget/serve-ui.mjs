// Record of the 2026-12-11 trial. Replace <tapgraph>, <run-dir> and <actual-repo> with real paths before running.
// Static server for the prebuilt Actual web client (SPA fallback + cross-origin isolation headers it needs).
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
const ROOT = '<run-dir>/node_modules/@actual-app/web/build';
const T = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.wasm': 'application/wasm', '.ico': 'image/x-icon', '.txt': 'text/plain' };
export const start = (port = 0) => new Promise((res) => {
  const s = createServer(async (req, rsp) => {
    const p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname));
    const H = { 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' };
    const send = async (f) => { const b = await readFile(join(ROOT, f)); rsp.writeHead(200, { 'content-type': T[extname(f)] || 'application/octet-stream', ...H }); rsp.end(b); };
    try { await send(p === '/' ? 'index.html' : p); } catch { if (extname(p)) { rsp.writeHead(404, H); rsp.end('nf'); } else await send('index.html'); }
  });
  s.listen(port, () => res({ s, url: `http://localhost:${s.address().port}/` }));
});
if (process.argv[2] === 'run') start(Number(process.argv[3] || 5006)).then(({ url }) => console.log('Actual on ' + url));
