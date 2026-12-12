// @ts-check
/**
 * Explorer: drives a real browser through the UI the way a curious tester
 * would, and writes a trace (same format as human recordings).
 *
 * Phase 1 (actions):   try every touch point of every reachable state once.
 * Phase 2 (sequences): with the budget left, try actions right after other
 *                      actions (pairs) WITHOUT resetting in between, so hidden
 *                      state accumulates. This is where flow bugs surface.
 *
 * The crawler only discovers. It does not count as "tested" in coverage.
 */
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { stateOf, DEFAULT_CONFIG } from '../core/fingerprint.js';

export const AGENT_PATH = fileURLToPath(new URL('../agent/page-agent.js', import.meta.url));
const CLICK_ROLES = new Set(['link', 'button', 'tab', 'menuitem', 'checkbox', 'radio', 'switch', 'clickable', 'option']);
const DEFAULT_DENY = 'log ?out|sign ?out|delete account|unsubscribe|deactivate';
const BACK = 'nav|back';
const FILL = 'nav|fill';

export async function launchBrowser({ headless = true } = {}) {
  const attempts = [{}, { channel: 'chrome' }, { executablePath: process.env.TAPGRAPH_CHROME || '/usr/bin/google-chrome' }];
  let last;
  for (const a of attempts) {
    try { return await chromium.launch({ headless, ...a }); } catch (e) { last = e; }
  }
  throw new Error('No browser found. Run `npx playwright install chromium`, install Chrome, or set TAPGRAPH_CHROME.\n' + last);
}

const defaultValue = (el, inputs) => {
  for (const [re, v] of Object.entries(inputs)) if (new RegExp(re, 'i').test(el.name)) return v;
  return { email: 'qa@example.com', number: '1', tel: '5550100', url: 'https://example.com', password: 'Passw0rd!', date: '2030-01-01' }[el.type] ?? 'test';
};

/**
 * @param {{url:string, maxActions?:number, pairs?:boolean, back?:boolean, headless?:boolean, config?:any,
 *          deny?:string, settleMs?:number, deepLinks?:string[], replay?:string[], browser?:any, width?:number, storageState?:string, setup?:string, resetUrl?:string, role?:string, inputs?:Record<string,string>, log?:(s:string)=>void}} opts
 */
export async function explore(opts) {
  const { url, maxActions = 150, pairs = true, back = true, headless = true, inputs = {}, log = () => {} } = opts;
  const quiet = opts.settleMs ?? 150; // how long the page must be still before it counts as settled
  const cfg = { ...DEFAULT_CONFIG, ...(opts.config || {}), granularity: 'full' }; // explore every visible context
  const deny = new RegExp(opts.deny || cfg.deny || DEFAULT_DENY, 'i');
  const trace = {
    version: 1, id: 'crawl-' + Date.now().toString(36), source: 'crawl', startedAt: new Date().toISOString(),
    baseUrl: url, meta: { maxActions, pairs, back, ...(opts.role ? { role: opts.role } : {}) }, events: /** @type {any[]} */ ([]),
  };
  const ev = (e) => { e.ts = Date.now(); trace.events.push(e); return trace.events.length - 1; };

  // ---- online model (the crawler's own memory; the real graph is rebuilt from the trace) ----
  const known = new Map();       // stateId -> state (with .snap)
  const tried = new Map();       // stateId -> Set<key>
  const edges = new Map();       // stateId -> Map<key, Map<toId, count>>
  const triedPairs = new Set();  // `${stateId}|${k1}>${k2}`
  const abandoned = new Set();
  const recipe = new Map();      // stateId -> shortest key sequence from a fresh session that reached it
  const replayFails = new Map();
  let walkKeys = /** @type {string[]} */ ([]);
  let entryId = '';
  // Addresses to open directly once the ordinary exploration has nothing left (from the code model's
  // routes, or --deep-links). A screen nobody links to in an empty app is still a screen.
  const deep = [...new Set((opts.deepLinks || []).filter(Boolean))];
  const startOf = new Map();     // stateId -> the address its recipe starts from
  let curStart = url;
  let actions = 0; let resets = 0;

  // Optional project hook: log in through the UI, seed data, dismiss a banner. Runs in every fresh session.
  const setupFn = opts.setup ? await import(pathToFileURL(resolve(opts.setup)).href).then((m) => m.setup || m.default) : null;
  // the minimiser replays many short recipes: it brings its own browser and gets it back open
  const browser = opts.browser || await launchBrowser({ headless });
  /** @type {import('playwright-core').BrowserContext} */ let context;
  /** @type {import('playwright-core').Page} */ let page;
  /** @type {any} */ let cur;
  /** @type {any} */ let prev = null;
  let depth = 0;

  async function observe(reason) {
    let snap;
    for (let i = 0; i < 5 && !snap; i++) {
      try {
        await page.waitForLoadState('domcontentloaded', { timeout: 5000 });
        await page.evaluate((q) => window['__tapgraph'].settle(q), quiet);
        snap = await page.evaluate((r) => window['__tapgraph'].snapshot(r), reason);
      } catch { await new Promise((r) => setTimeout(r, 150)); }
    }
    if (!snap) throw new Error('page agent unreachable at ' + page.url());
    // A screen with nothing to touch right after an action is almost always still loading
    // (a worker starting, a database opening). Give it time before calling it a dead end.
    for (let waited = 0; snap.elements.length === 0 && waited < 10000; waited += 500) {
      await new Promise((r) => setTimeout(r, 500));
      snap = await page.evaluate(async ([q, r]) => { await window['__tapgraph'].settle(q); return window['__tapgraph'].snapshot(r); }, [quiet, reason]).catch(() => snap);
    }
    ev({ t: 'snapshot', snap });
    const st = /** @type {any} */ (stateOf(snap, cfg));
    st.snap = snap;
    if (!recipe.has(st.id) || recipe.get(st.id).length > walkKeys.length) { recipe.set(st.id, [...walkKeys]); startOf.set(st.id, curStart); }
    if (snap.blocker && st.actions.length < snap.elements.length / 2) log(`  ${st.label}: most of the page is covered by <${snap.blocker}>; what is underneath cannot be pressed`);
    if (!known.has(st.id)) { known.set(st.id, st); log(`  state ${known.size}: ${st.label}  (${st.actions.length} touch points)`); }
    return st;
  }

  async function reset(start = url) {
    curStart = start;
    if (context) await context.close();
    // a narrow window is another product in many apps: `width` lets a crawl cover the phone layout
    context = await browser.newContext({ ...(opts.storageState ? { storageState: opts.storageState } : {}), ...(opts.width ? { viewport: { width: opts.width, height: opts.width < 700 ? 850 : 800 } } : {}) });
    // Server-side state would make recipes unrepeatable; ask the backend to reset before each session.
    if (opts.resetUrl) await context.request.post(opts.resetUrl).catch((e) => log('  reset request failed: ' + e.message));
    await context.addInitScript({ path: AGENT_PATH });
    page = await context.newPage();
    context.on('page', (p) => { ev({ t: 'dialog', message: 'opened new tab: ' + p.url() }); p.close().catch(() => {}); });
    page.on('console', (m) => { if (m.type() === 'error' && !/^Failed to load resource/.test(m.text())) ev({ t: 'error', message: m.text().slice(0, 300) }); });
    page.on('pageerror', (e) => ev({ t: 'error', message: String(e.message || e).slice(0, 300) }));
    page.on('download', (d) => { ev({ t: 'dialog', message: 'started a download: ' + d.suggestedFilename() }); d.cancel().catch(() => {}); });
    page.on('dialog', (d) => { ev({ t: 'dialog', message: `${d.type()}: ${d.message().slice(0, 200)}` }); d.accept().catch(() => {}); });
    page.on('response', (r) => { const q = r.request(); if (['fetch', 'xhr'].includes(q.resourceType())) ev({ t: 'request', method: q.method(), url: q.url(), status: r.status() }); });
    page.on('requestfailed', (q) => { if (['fetch', 'xhr'].includes(q.resourceType())) ev({ t: 'request', method: q.method(), url: q.url(), status: 0 }); });
    if (setupFn) await setupFn({ context, page, baseUrl: url });
    ev({ t: 'reset' }); // anything the hook did is before this marker and is not part of the walk
    resets++; walkKeys = [];
    await page.goto(start, { waitUntil: 'domcontentloaded' });
    // an address opened directly often shows its frame first and its content after a lazy load
    if (start !== url) await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
    cur = await observe('load');
    if (!entryId) entryId = cur.id;
    depth = 0; prev = null;
  }

  const candidates = (st) => {
    // page-body touch points first: they lead deeper; site-wide navigation can wait
    if (st.snap.blocker) return back && st.id !== entryId ? [BACK] : []; // the page is covered; pressing through it proves nothing
    const keys = st.actions.filter((a) => !a.external && CLICK_ROLES.has(a.role) && !deny.test(a.label))
      .sort((a, b) => (a.region === 'main' ? 0 : 1) - (b.region === 'main' ? 0 : 1)).map((a) => a.key);
    if (st.snap.elements.some((e) => e.role === 'textbox' && !e.disabled) && st.snap.elements.some((e) => e.disabled)) keys.push(FILL);
    if (back && st.id !== entryId) keys.push(BACK);
    return keys;
  };
  const untried = (id) => (abandoned.has(id) ? [] : candidates(known.get(id)).filter((k) => !tried.get(id)?.has(k)));
  const markTried = (id, k) => { if (!tried.has(id)) tried.set(id, new Set()); tried.get(id).add(k); };
  const unreliable = new Map();  // `${id}|${k}|${to}` -> times the expected target was missed

  async function autofill(snap) {
    for (const e of snap.elements) {
      if (e.role !== 'textbox' || e.disabled || e.type === 'file') continue;
      try {
        const h = (await page.evaluateHandle((i) => window['__tapgraph'].el(i), e.i)).asElement();
        if (h && !(await h.inputValue().catch(() => 'x'))) await h.fill(defaultValue(e, inputs), { timeout: 1000 });
      } catch { /* not fillable */ }
    }
  }

  async function perform(key) {
    const from = cur; const before = from.snap;
    markTried(from.id, key);
    if (key === BACK) {
      if (depth <= 0) return false;
      ev({ t: 'action', type: 'back', el: null, elIndex: -1, label: 'Browser back' });
      await page.goBack({ waitUntil: 'domcontentloaded', timeout: 5000 }).catch(() => {});
      depth--;
    } else if (key === FILL) {
      ev({ t: 'action', type: 'fill', el: null, elIndex: -1, label: 'Fill in the form fields' });
      await autofill(before);
    } else {
      const a = from.actions.find((x) => x.key === key);
      if (!a) return false;
      if (a.role === 'button') await autofill(before);
      const h = (await page.evaluateHandle((i) => window['__tapgraph'].el(i), a.elIndex)).asElement();
      if (!h) return false;
      // `before` is the snapshot event just above in the trace, so it is not repeated here
      const at = ev({ t: 'action', type: 'click', el: before.elements.find((e) => e.i === a.elIndex), elIndex: a.elIndex });
      // styled checkboxes and radios hide the real input under their label: press the label, as a person does
      const viaLabel = () => (a.role === 'checkbox' || a.role === 'radio') && h.evaluate((el) => (el.labels && el.labels[0] ? (el.labels[0].click(), true) : false)).catch(() => false);
      try { await h.click({ timeout: 2000 }); } catch (e) { if (await viaLabel()) e = null; if (e) { trace.events.splice(at, 1); log(`  could not click “${a.label}” on ${from.label}: ${String(e.message).split('\n')[0]}`); return false; } }
      depth++;
    }
    actions++;
    walkKeys.push(key);
    cur = await observe('settle');
    if (!edges.has(from.id)) edges.set(from.id, new Map());
    const m = edges.get(from.id);
    if (!m.has(key)) m.set(key, new Map());
    m.get(key).set(cur.id, (m.get(key).get(cur.id) || 0) + 1);
    if (prev) triedPairs.add(`${prev.from}|${prev.key}>${key}`);
    prev = { from: from.id, key };
    return true;
  }

  /** shortest known path from `start` to a state matching `goal`: [{k, to}] */
  function plan(start, goal) {
    const seen = new Set([start]);
    let frontier = [{ id: start, path: /** @type {{k:string,to:string}[]} */ ([]) }];
    while (frontier.length) {
      const next = [];
      for (const n of frontier) {
        if (goal(n.id)) return n.path;
        for (const [k, targets] of edges.get(n.id) || []) {
          if (k === BACK) continue; // destination depends on history
          for (const [to] of [...targets].sort((a, b) => b[1] - a[1])) {
            if (seen.has(to) || (unreliable.get(`${n.id}|${k}|${to}`) || 0) >= 2) continue;
            seen.add(to); next.push({ id: to, path: [...n.path, { k, to }] });
          }
        }
      }
      frontier = next;
    }
    return null;
  }
  async function walk(path) {
    for (const step of path) {
      const from = cur.id;
      if (actions >= maxActions || !(await perform(step.k))) return false;
      if (cur.id !== step.to) { const u = `${from}|${step.k}|${step.to}`; unreliable.set(u, (unreliable.get(u) || 0) + 1); return false; }
    }
    return true;
  }

  function nextPair() {
    const p = plan(cur.id, (id) => pairAt(id) !== null);
    return p ? { path: p } : null;
  }
  function pairAt(id) {
    for (const [k1, targets] of edges.get(id) || []) {
      for (const mid of targets.keys()) {
        if (mid === id && k1 !== BACK) continue; // self-loop then X: low value, skip first pass
        for (const k2 of candidates(known.get(mid))) if (!triedPairs.has(`${id}|${k1}>${k2}`)) return { k1, k2 };
      }
    }
    return null;
  }

  if (!opts.replay) log(`Exploring ${url} (budget: ${maxActions} actions)`);
  await reset();
  try {
    if (opts.replay) {
      // Replay mode: press exactly these keys from a fresh session, stop at the first one that is not there.
      let done = 0;
      for (const k of opts.replay) { if (!(await perform(k))) break; done++; }
      // a request that fails slowly (a host that does not answer) must still land in this trace
      await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {});
      await page.waitForTimeout(300);
      trace.meta.replayed = done;
      return trace;
    }
    let phase = 1;
    let spins = 0;
    // With addresses to open directly, the budget is shared out: a real app is never "finished" from the start
    // page, so waiting for that would leave every other address looked at and never used.
    const share = deep.length ? Math.max(8, Math.floor(maxActions / (deep.length + 1))) : Infinity;
    let since = 0;
    const openNext = async () => {
      const link = deep.shift();
      let target; try { target = new URL(link, url).href; } catch { return; }
      log(`  opening ${link} directly`);
      since = actions;
      await reset(target);
    };
    while (actions < maxActions && resets < maxActions && spins++ < maxActions * 6) {
      if (deep.length && actions - since >= share) { await openNext(); continue; }
      const k = untried(cur.id)[0];
      if (k) { await perform(k); continue; }
      const path = plan(cur.id, (id) => untried(id).length > 0);
      if (path) { await walk(path); continue; }
      // Nothing reachable from here. Hidden state makes "the shortest path on the map" unreliable,
      // so go back the way that is known to work: fresh session + the exact recorded recipe.
      const stranded = [...known.keys()].filter((id) => untried(id).length > 0).sort((a, b) => recipe.get(a).length - recipe.get(b).length);
      if (stranded.length) {
        const target = stranded[0];
        await reset(startOf.get(target) || url);
        for (const key of recipe.get(target)) if (actions >= maxActions || !(await perform(key))) break;
        if (cur.id !== target) {
          const n = (replayFails.get(target) || 0) + 1;
          replayFails.set(target, n);
          if (n >= 2) { abandoned.add(target); log(`  gave up on ${known.get(target).label}: its recorded recipe no longer leads there`); }
        }
        continue;
      }
      if (deep.length) { await openNext(); continue; }
      if (!pairs) break;
      if (phase === 1) { phase = 2; log(`  all single actions tried after ${actions} actions; exploring sequences`); }
      const np = nextPair();
      if (!np) break;
      if (np.path.length && !(await walk(np.path))) continue;
      const pair = pairAt(cur.id);
      if (!pair) continue;
      triedPairs.add(`${cur.id}|${pair.k1}>${pair.k2}`);
      if (await perform(pair.k1)) if (candidates(cur).includes(pair.k2)) await perform(pair.k2);
    }
    // Out of budget with addresses still unopened: at least look at each, so the map knows the screen exists.
    while (deep.length && resets < maxActions * 2) {
      const link = deep.shift();
      let target; try { target = new URL(link, url).href; } catch { continue; }
      await reset(target);
    }
  } finally {
    if (opts.browser) await context.close().catch(() => {}); else await browser.close();
  }
  log(`Done: ${known.size} states, ${actions} actions, ${resets} sessions`);
  return trace;
}
