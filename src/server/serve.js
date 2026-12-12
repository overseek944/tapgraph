// @ts-check
/**
 * `tapgraph serve`: a small local hub between the tester's browser and an AI agent.
 *
 *   extension  --POST /events-->  hub  <--/live /wait /history /gaps--  agent (via `tapgraph mcp`)
 *   extension  <--GET /hints----  hub  <--POST /hints----------------  agent
 *
 * It also saves every live session as a trace file, so the team map grows by itself.
 * Binds to 127.0.0.1 only and accepts browser requests only from extensions.
 */
import { createServer } from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { prepare, advise } from '../core/live.js';
import { buildGraph } from '../core/graph.js';
import { compareExpected, indexModel } from '../core/expected.js';
import { nextUp } from '../core/guide.js';

/** @param {{port?:number, map?:any, model?:any, tracesDir?:string, log?:(s:string)=>void}} opts */
export function startServer(opts = {}) {
  const { port = 7717, map = null, model = null, changed = null, tracesDir = 'traces', log = () => {} } = opts;
  const ctx = prepare(map, model, { changed });
  const idx = indexModel(model || { version: 1, screens: [] });
  /** @type {Map<string, any>} */ const sessions = new Map();
  let current = /** @type {any} */ (null);
  let seq = 0;
  /** @type {any[]} */ let hints = [];
  /** @type {Array<() => void>} */ let waiters = [];
  const dirty = new Set();

  const flush = () => {
    for (const id of dirty) {
      try { mkdirSync(tracesDir, { recursive: true }); writeFileSync(join(tracesDir, `${id}.trace.json`), JSON.stringify(sessions.get(id))); } catch (e) { log('could not save trace: ' + e); }
    }
    dirty.clear();
  };
  const timer = setInterval(flush, 1500);

  const live = () => {
    if (!current) return { ready: false, note: 'No tester session yet. Ask the tester to press Start in the TapGraph side panel with the local server connected.' };
    const a = /** @type {any} */ (advise(ctx, current));
    if (a.ready) a.screen.code = idx.screensForRoute(a.screen.route).map((s) => ({ screen: s.id, source: s.source, reads: s.reads, guards: s.guards, variants: s.variants }));
    return { seq, session: { id: current.id, baseUrl: current.baseUrl, meta: current.meta }, ...a };
  };
  const history = (n) => {
    if (!current) return [];
    const g = buildGraph([current], ctx.cfg);
    return g.walks.flatMap((w) => w.steps).slice(-n).map((id) => {
      const t = g.transitions[id];
      return { action: t.label, from: g.states[t.from].label, to: g.states[t.to].label, route: g.states[t.to].route, requests: Object.keys(t.requests), failed: Object.keys(t.httpErrors), errors: t.errors };
    });
  };
  const gaps = () => {
    if (!model) return { note: 'No code model loaded. Start the server with --model expected-model.json.' };
    const graphs = [...(map ? [map] : []), ...(current ? [buildGraph([current], ctx.cfg)] : [])];
    const c = compareExpected(graphs, model, { changed });
    return { summary: c.summary, openSequences: c.sequences.filter((q) => q.status !== 'done'), screensNeverReached: c.screens.filter((s) => !s.seen).map((s) => ({ name: s.name, route: s.route })), notInModel: c.unexpected };
  };

  /** where the tester could go next: nearest untested ground and unfinished sequences, with routes */
  const next = (limit) => {
    if (!model) return { note: 'No code model loaded. Start the server with --model expected-model.json.' };
    if (!current) return { note: 'No tester session yet.' };
    const a = /** @type {any} */ (advise(ctx, current));
    if (!a.ready) return { note: 'The session has no page yet.' };
    const graphs = [...(map ? [map] : []), buildGraph([current], ctx.cfg)];
    return { at: { screen: a.screen.label, route: a.screen.route }, ...nextUp(ctx, compareExpected(graphs, model, { changed }), a.screen, { limit }) };
  };

  const server = createServer((req, res) => {
    const origin = req.headers.origin;
    if (origin && !origin.startsWith('chrome-extension://')) { res.writeHead(403); return res.end('extensions only'); }
    const cors = { 'access-control-allow-origin': origin || '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'GET,POST,OPTIONS' };
    const json = (code, body) => { res.writeHead(code, { 'content-type': 'application/json', ...cors }); res.end(JSON.stringify(body)); };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
    const url = new URL(req.url || '/', 'http://x');
    const body = () => new Promise((resolve) => { let raw = ''; req.on('data', (c) => (raw += c)); req.on('end', () => { try { resolve(JSON.parse(raw || '{}')); } catch { resolve({}); } }); });

    if (url.pathname === '/health') return json(200, { ok: true, map: !!map, model: !!model, session: current?.id || null, seq });
    if (url.pathname === '/map') return map ? json(200, map) : json(404, {});
    if (url.pathname === '/model') return model ? json(200, model) : json(404, {});
    if (url.pathname === '/changed') return changed ? json(200, changed) : json(404, {});
    if (url.pathname === '/live') return json(200, live());
    if (url.pathname === '/history') return json(200, history(Number(url.searchParams.get('n') || 20)));
    if (url.pathname === '/gaps') return json(200, gaps());
    if (url.pathname === '/next') return json(200, next(Number(url.searchParams.get('n') || 5)));
    if (url.pathname === '/wait') {
      const since = Number(url.searchParams.get('since') || 0);
      const timeout = Math.min(Number(url.searchParams.get('timeout') || 25), 50) * 1000;
      if (seq > since) return json(200, live());
      const done = () => { clearTimeout(t); waiters = waiters.filter((w) => w !== done); json(200, live()); };
      const t = setTimeout(done, timeout);
      waiters.push(done);
      return;
    }
    if (url.pathname === '/hints' && req.method === 'GET') return json(200, hints.slice(-5));
    if (url.pathname === '/hints' && req.method === 'POST') {
      return void body().then((b) => {
        if (!b.text) return json(400, { error: 'text required' });
        hints.push({ id: hints.length + 1, ts: Date.now(), text: String(b.text).slice(0, 600) });
        json(200, { ok: true });
      });
    }
    if (url.pathname === '/events' && req.method === 'POST') {
      return void body().then((b) => {
        if (!b.session?.id || !Array.isArray(b.events)) return json(400, { error: 'session and events required' });
        let s = sessions.get(b.session.id);
        if (!s) {
          s = { version: 1, source: 'manual', ...b.session, events: [] };
          sessions.set(s.id, s);
          hints = [];
          log(`session ${s.id} started on ${s.baseUrl}`);
        }
        s.events.push(...b.events);
        current = s; seq += b.events.length; dirty.add(s.id);
        const w = waiters; waiters = [];
        // Let the page settle into its next snapshot before waking the agent.
        if (b.events.some((e) => e.t === 'snapshot' || e.t === 'error')) w.forEach((f) => f()); else waiters = w;
        json(200, { ok: true, seq });
      });
    }
    json(404, { error: 'not found' });
  });

  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      const addr = /** @type {any} */ (server.address());
      resolve({ url: `http://127.0.0.1:${addr.port}`, close: () => { clearInterval(timer); flush(); waiters.forEach((f) => f()); server.close(); } });
    });
  });
}
