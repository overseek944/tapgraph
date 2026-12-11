// Tiny Shop: a deliberately small app with two planted FLOW bugs (see README.md here).
// No dependencies. `node examples/demo-app/server.js` then open http://localhost:4173
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const PUBLIC = fileURLToPath(new URL('./public/', import.meta.url));
const PRODUCTS = [
  { id: 1, name: 'Enamel mug', price: 14 }, { id: 2, name: 'Canvas tote', price: 22 }, { id: 3, name: 'Desk lamp', price: 48 },
  { id: 4, name: 'Notebook', price: 9 }, { id: 5, name: 'Wool socks', price: 12 }, { id: 6, name: 'Water bottle', price: 19 },
];
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css' };

export function startDemo(port = 4173) {
  let orderSeq = 1000; let resets = 0;
  const server = createServer((req, res) => {
    const send = (code, body, type = 'application/json') => { res.writeHead(code, { 'content-type': type }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };
    if (req.url === '/api/products') return send(200, PRODUCTS);
    if (req.url === '/api/reset' && req.method === 'POST') { orderSeq = 1000; resets++; return send(200, { ok: true }); }
    if (req.url === '/api/resets') return send(200, { resets });
    if (req.url === '/api/orders' && req.method === 'POST') {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        const body = JSON.parse(raw || '{}');
        if (!body.items || !body.items.length) return send(400, { error: 'order has no items' });
        send(201, { id: ++orderSeq });
      });
      return;
    }
    const file = req.url === '/' ? 'index.html' : req.url.slice(1).split('?')[0];
    try { send(200, readFileSync(PUBLIC + file.replace(/\.\./g, ''), 'utf8'), TYPES[file.split('.').pop()] || 'text/plain'); } catch { send(404, 'not found', 'text/plain'); }
  });
  return new Promise((resolve) => server.listen(port, () => resolve({ server, url: `http://localhost:${server.address().port}/` })));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  startDemo(Number(process.env.PORT || 4173)).then(({ url }) => console.log('Tiny Shop on ' + url));
}
