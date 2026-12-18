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

const clip = (s, n) => (s && String(s).length > n ? String(s).slice(0, n - 1) + '…' : s);

/**
 * The live view as an agent reads it. The side panel computes its own; this one is cut to what an agent
 * thinks with: on a real product the full advice was 440,000 characters per call (every control with its
 * page-matching details, every scenario in the app) and no agent could read it.
 * @param {any} a advice from `advise`
 */
export function forAgent(a) {
  const untested = (t) => t.status === 'new' || t.status === 'crawled' || t.seq || t.changed;
  const tp = (t) => ({
    label: t.label, status: t.status, ...(t.seq ? { tryNow: true } : {}), ...(t.changed ? { changed: true } : {}), ...(t.warn ? { warn: t.warn } : {}),
    ...(t.does ? { does: clip(t.does, 200) } : {}), ...(t.writes && t.writes.length ? { writes: t.writes } : {}),
    ...(t.affects && t.affects.length ? { affects: t.affects.slice(0, 3) } : {}),
    ...((t.probes || []).some((p) => !p.seen) ? { probes: t.probes.filter((p) => !p.seen).map((p) => ({ try: p.try, expect: p.expect })) } : {}),
  });
  const todo = a.touchpoints.filter(untested);
  const seqOut = (q) => ({ id: q.id, kind: q.kind, name: q.name, priority: q.priority, status: q.status, done: q.done, total: q.total, next: q.next, steps: q.steps, ...(q.needs ? { needs: q.needs } : {}), watch: clip(q.watch, 500), why: clip(q.why, 500) });
  const live = a.sequences.filter((q) => q.status === 'in-progress' || (q.status === 'open' && q.next && q.next.here));
  return {
    ready: a.ready,
    screen: { ...a.screen, variants: a.screen.variants.slice(0, 15).map((v) => ({ variant: v.variant, seen: v.seen })), combos: (a.screen.combos || []).map((g) => ({ form: g.form, factors: g.factors, left: g.rows.filter((r) => !r.seen).length })) },
    counts: a.counts,
    touchpoints: todo.slice(0, 40).map(tp),
    ...(todo.length > 40 ? { moreUntested: todo.length - 40 } : {}),
    alreadyTested: a.touchpoints.filter((t) => !untested(t)).map((t) => t.label).slice(0, 30),
    sequences: live.slice(0, 8).map(seqOut),
    sequencesElsewhere: a.sequences.filter((q) => !live.includes(q) && q.status !== 'done').length,
    findings: a.findings,
    lastAction: a.lastAction,
    session: { ...a.session, recent: a.session.recent.slice(-5) },
  };
}

/** @param {{port?:number, map?:any, model?:any, tracesDir?:string, log?:(s:string)=>void}} opts */
export function startServer(opts = {}) {
  const { port = 7717, host = '127.0.0.1', token = null, map = null, model = null, changed = null, tracesDir = 'traces', log = () => {} } = opts;
  const loopback = host === '127.0.0.1' || host === 'localhost' || host === '::1';
  // A hub that other machines can reach carries the team's sessions: never without a shared secret.
  if (!loopback && !token) throw new Error('serving on ' + host + ' needs --token <secret>: testers put the same token in their side panel');
  const ctx = prepare(map, model, { changed });
  const idx = indexModel(model || { version: 1, screens: [] });
  /** @type {Map<string, any>} */ const sessions = new Map();
  let current = /** @type {any} */ (null);
  let seq = 0;
  const lastSeen = new Map();   // session id -> time of its last event
  const graphs = new Map();     // session id -> { n: events when built, g }
  const graphOf = (s) => { const c = graphs.get(s.id); if (c && c.n === s.events.length) return c.g; const g = buildGraph([s], ctx.cfg); graphs.set(s.id, { n: s.events.length, g }); return g; };
  /** the session a request is about: the one it names, else the most recently active */
  const pick = (id) => (id && sessions.get(id)) || current;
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

  const live = (sid) => {
    const cur = pick(sid);
    if (!cur) return { ready: false, note: 'No tester session yet. Ask the tester to press Start in the TapGraph side panel with the local server connected.' };
    const a = /** @type {any} */ (advise(ctx, cur));
    if (a.ready) a.screen.code = idx.screensForRoute(a.screen.route).map((s) => ({ screen: s.id, source: s.source, reads: s.reads, guards: s.guards, variants: s.variants }));
    return { seq, ...(a.ready ? forAgent(a) : a), sessionId: cur.id, tester: { name: cur.meta?.tester || null, role: cur.meta?.role || null, build: cur.meta?.build || null, baseUrl: cur.baseUrl }, testers: sessions.size };
  };
  /**
   * Who is testing right now, and where. For the session `me`: what teammates have already pressed
   * on the screen it is on, so two people do not spend the afternoon on the same buttons.
   */
  const team = (me) => {
    const now = Date.now();
    const rows = [...sessions.values()].map((s) => {
      const a = /** @type {any} */ (advise(ctx, s));
      return { id: s.id, me: s.id === me, tester: s.meta?.tester || 'someone', role: s.meta?.role || null, screen: a.ready ? a.screen.label : null, state: a.ready ? a.screen.id : null, actions: a.ready ? a.session.actions : 0, idleSeconds: Math.round((now - (lastSeen.get(s.id) || now)) / 1000) };
    }).sort((a, b) => a.idleSeconds - b.idleSeconds);
    const mine = rows.find((r) => r.me);
    const also = new Map();
    if (mine && mine.state) {
      for (const s of sessions.values()) {
        if (s.id === me) continue;
        for (const t of Object.values(graphOf(s).transitions)) if (t.from === mine.state) also.set(t.key, [...new Set([...(also.get(t.key) || []), s.meta?.tester || 'a teammate'])]);
      }
    }
    return { testers: rows, alsoPressed: [...also].map(([key, by]) => ({ key, by })) };
  };
  const history = (n, sid) => {
    const current = pick(sid);
    if (!current) return [];
    const g = buildGraph([current], ctx.cfg);
    return g.walks.flatMap((w) => w.steps).slice(-n).map((id) => {
      const t = g.transitions[id];
      return { action: t.label, from: g.states[t.from].label, to: g.states[t.to].label, route: g.states[t.to].route, requests: Object.keys(t.requests), failed: Object.keys(t.httpErrors), errors: t.errors };
    });
  };
  const gaps = () => {
    if (!model) return { note: 'No code model loaded. Start the server with --model expected-model.json.' };
    // everyone who is testing right now counts, not only the last person who clicked
    const graphs = [...(map ? [map] : []), ...[...sessions.values()].map(graphOf)];
    const c = compareExpected(graphs, model, { changed });
    return { summary: c.summary, openSequences: c.sequences.filter((q) => q.status !== 'done'), screensNeverReached: c.screens.filter((s) => !s.seen).map((s) => ({ name: s.name, route: s.route })), notInModel: c.unexpected };
  };

  /** where the tester could go next: nearest untested ground and unfinished sequences, with routes */
  const next = (limit, sid) => {
    const cur = pick(sid);
    if (!model) return { note: 'No code model loaded. Start the server with --model expected-model.json.' };
    if (!cur) return { note: 'No tester session yet.' };
    const a = /** @type {any} */ (advise(ctx, cur));
    if (!a.ready) return { note: 'The session has no page yet.' };
    const graphs = [...(map ? [map] : []), ...[...sessions.values()].map(graphOf)];
    return { at: { screen: a.screen.label, route: a.screen.route }, ...nextUp(ctx, compareExpected(graphs, model, { changed }), a.screen, { limit }) };
  };

  const server = createServer((req, res) => {
    const origin = req.headers.origin;
    if (origin && !origin.startsWith('chrome-extension://')) { res.writeHead(403); return res.end('extensions only'); }
    const cors = { 'access-control-allow-origin': origin || '*', 'access-control-allow-headers': 'content-type, x-tapgraph-token', 'access-control-allow-methods': 'GET,POST,OPTIONS' };
    const json = (code, body) => { res.writeHead(code, { 'content-type': 'application/json', ...cors }); res.end(JSON.stringify(body)); };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
    const url = new URL(req.url || '/', 'http://x');
    if (token && req.headers['x-tapgraph-token'] !== token && url.searchParams.get('token') !== token) return json(401, { error: 'token required' });
    const sid = url.searchParams.get('session') || undefined;
    const body = () => new Promise((resolve) => { let raw = ''; req.on('data', (c) => (raw += c)); req.on('end', () => { try { resolve(JSON.parse(raw || '{}')); } catch { resolve({}); } }); });

    if (url.pathname === '/health') return json(200, { ok: true, map: !!map, model: !!model, session: current?.id || null, seq });
    if (url.pathname === '/map') return map ? json(200, map) : json(404, {});
    if (url.pathname === '/model') return model ? json(200, model) : json(404, {});
    if (url.pathname === '/changed') return changed ? json(200, changed) : json(404, {});
    if (url.pathname === '/live') return json(200, live(sid));
    if (url.pathname === '/team') return json(200, team(url.searchParams.get('me') || undefined));
    if (url.pathname === '/history') return json(200, history(Number(url.searchParams.get('n') || 20), sid));
    if (url.pathname === '/gaps') return json(200, gaps());
    if (url.pathname === '/next') return json(200, next(Number(url.searchParams.get('n') || 5), sid));
    if (url.pathname === '/wait') {
      const since = Number(url.searchParams.get('since') || 0);
      const timeout = Math.min(Number(url.searchParams.get('timeout') || 25), 50) * 1000;
      if (seq > since) return json(200, live(sid));
      const done = () => { clearTimeout(t); waiters = waiters.filter((w) => w !== done); json(200, live(sid)); };
      const t = setTimeout(done, timeout);
      waiters.push(done);
      return;
    }
    // a hint is for one tester when it names a session, otherwise for everyone
    if (url.pathname === '/hints' && req.method === 'GET') return json(200, hints.filter((h) => !h.session || !sid || h.session === sid).slice(-5));
    if (url.pathname === '/hints' && req.method === 'POST') {
      return void body().then((b) => {
        if (!b.text) return json(400, { error: 'text required' });
        hints.push({ id: hints.length + 1, ts: Date.now(), text: String(b.text).slice(0, 600), ...(b.session && sessions.has(b.session) ? { session: b.session } : {}) });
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
          if (sessions.size === 1) hints = [];
          log(`session ${s.id} started on ${s.baseUrl}`);
        }
        s.events.push(...b.events);
        current = s; seq += b.events.length; dirty.add(s.id); lastSeen.set(s.id, Date.now());
        const w = waiters; waiters = [];
        // Let the page settle into its next snapshot before waking the agent.
        if (b.events.some((e) => e.t === 'snapshot' || e.t === 'error')) w.forEach((f) => f()); else waiters = w;
        json(200, { ok: true, seq });
      });
    }
    json(404, { error: 'not found' });
  });

  return new Promise((resolve) => {
    server.listen(port, host, () => {
      const addr = /** @type {any} */ (server.address());
      resolve({ url: `http://${loopback ? '127.0.0.1' : host}:${addr.port}`, close: () => { clearInterval(timer); flush(); waiters.forEach((f) => f()); server.close(); } });
    });
  });
}
