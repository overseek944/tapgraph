// @ts-check
/**
 * Traces -> graph.
 *
 * A trace is the raw, append-only record of one session (crawl, manual QA,
 * or a Playwright test). Traces are the source of truth; the graph is derived
 * and can always be rebuilt with different fingerprint rules.
 *
 * Stitching rule: an action's "after" state is the LAST snapshot seen before
 * the next action, i.e. the state the UI settled into. If no snapshot arrives,
 * the action was a self-loop.
 */
import { DEFAULT_CONFIG, stateOf, requestSig, hash, learnChrome, learnFloating, learnDataDialogs } from './fingerprint.js';

/** @param {any[]} traces @param {any} [config] */
export function buildGraph(traces, config = {}) {
  const cfg = { ...DEFAULT_CONFIG, ...config };
  // Learn site chrome from everything recorded, unless the caller fixed it (the side panel uses the map's).
  if (!cfg.chromeSigs) {
    const snaps = [];
    for (const t of traces) for (const e of t.events || []) { if (e.t === 'snapshot') snaps.push(e.snap); else if (e.t === 'action' && e.before) snaps.push(e.before); }
    cfg.chromeSigs = learnChrome(snaps, cfg);
    if (!cfg.floatSigs) cfg.floatSigs = learnFloating(snaps, cfg, cfg.chromeSigs);
    if (!cfg.dataDialogs) cfg.dataDialogs = learnDataDialogs(snaps, cfg);
  }
  if (!cfg.dataDialogs) cfg.dataDialogs = [];
  if (!cfg.floatSigs) cfg.floatSigs = [];
  const g = {
    version: 1,
    generatedAt: new Date().toISOString(),
    baseUrl: traces.find((t) => t.baseUrl)?.baseUrl || '',
    config: { ...cfg, chromeSigs: [...cfg.chromeSigs], floatSigs: [...cfg.floatSigs], dataDialogs: [...cfg.dataDialogs] },
    entries: /** @type {string[]} */ ([]),
    states: /** @type {Record<string, any>} */ ({}),
    transitions: /** @type {Record<string, any>} */ ({}),
    walks: /** @type {any[]} */ ([]),
    /** screen variants a tester ticked as seen: {screen, variant, source, role} */
    variantsSeen: /** @type {any[]} */ ([]),
    /** bugs testers reported from the side panel: {title, after (transition id), state, source, role, ts, trace} */
    bugs: /** @type {any[]} */ ([]),
    /** probes and combinations a tester ticked as tried: {id, source, role} */
    checks: /** @type {any[]} */ ([]),
    /**
     * The same walks at full granularity (screen + visible context). Charters are planned here,
     * because "click Cart (2)" is only possible where the header really shows a non-empty cart.
     */
    fine: { entries: /** @type {string[]} */ ([]), screenOf: /** @type {Record<string,string>} */ ({}), edges: /** @type {Record<string, any>} */ ({}) },
    traces: traces.map((t) => ({ id: t.id, source: t.source, startedAt: t.startedAt, meta: t.meta || {} })),
  };

  const addState = (snap, source) => {
    const st = stateOf(snap, cfg);
    let s = g.states[st.id];
    if (!s) {
      s = g.states[st.id] = {
        id: st.id, route: st.route, label: st.label, dialog: st.dialog, vw: st.vw, url: snap.url, keys: st.keys,
        actions: [], contexts: {}, visits: 0, sources: {},
      };
    }
    for (const { elIndex, count, ...a } of st.actions) if (!s.actions.some((x) => x.key === a.key)) s.actions.push(a);
    const c = s.contexts[st.context.id] || (s.contexts[st.context.id] = { keys: st.context.keys, visits: 0 });
    c.visits++;
    g.fine.screenOf[st.fullId] = st.id;
    s.visits++;
    s.sources[source] = (s.sources[source] || 0) + 1;
    return st;
  };

  const outcomes = new Map();
  for (const trace of traces) {
    const source = trace.source || 'manual';
    let cur = /** @type {string|null} */ (null);
    let curFull = '';
    let pend = /** @type {any} */ (null);
    let walk = /** @type {any} */ (null);
    const role = trace.meta?.role || '';
    const startWalk = (entry, full) => {
      walk = { trace: trace.id, source, role, tester: trace.meta?.tester || null, build: trace.meta?.build || null, at: trace.startedAt || null, entry, steps: [] };
      if (!g.entries.includes(entry)) g.entries.push(entry);
      if (full && !g.fine.entries.includes(full)) g.fine.entries.push(full);
    };
    const endWalk = () => { if (walk) g.walks.push(walk); walk = null; };

    const finalize = () => {
      if (!pend) return;
      const p = pend; pend = null;
      const to = p.after || p.from;
      const toFull = p.afterFull || p.fromFull;
      cur = to; curFull = toFull;
      if (p.type === 'input' && to === p.from) {
        // Typing that changes nothing is not a transition, but the tester did use that field:
        // the walk remembers it, so a form field counts as tested and a journey step "fill in Name" can be met.
        if (walk) (walk.typed || (walk.typed = [])).push({ at: walk.steps.length, state: p.from, label: p.label });
        return;
      }
      const id = 't_' + hash([p.from, p.key, to].join('|'));
      let t = g.transitions[id];
      if (!t) {
        t = g.transitions[id] = {
          id, from: p.from, to, type: p.type, key: p.key, label: p.label, role: p.role, selector: p.selector,
          count: 0, sources: {}, requests: {}, httpErrors: {}, errors: [], dialogs: [],
        };
      }
      if (p.region === 'chrome') t.global = true; // site-wide navigation (header, nav, footer)
      t.count++;
      t.sources[source] = (t.sources[source] || 0) + 1;
      if (p.type === 'click' || p.type === 'change') {
        // Same screen, same visible context, same action: remember every place it led to.
        const vk = p.fromFull + '|' + p.key;
        const v = outcomes.get(vk) || outcomes.set(vk, { state: p.from, key: p.key, label: p.label, context: p.ctx, targets: new Map() }).get(vk);
        v.targets.set(to, id);
      }
      for (const r of p.requests) t.requests[r] = (t.requests[r] || 0) + 1;
      for (const r of p.httpErrors) t.httpErrors[r] = (t.httpErrors[r] || 0) + 1;
      for (const e of p.errors) if (!t.errors.includes(e)) t.errors.push(e);
      for (const d of p.dialogs) if (!t.dialogs.includes(d)) t.dialogs.push(d);
      if (!walk) startWalk(p.from, p.fromFull);
      walk.steps.push(id);
      const fk = [p.fromFull, id, toFull].join('|');
      const fe = g.fine.edges[fk] || (g.fine.edges[fk] = { from: p.fromFull, to: toFull, t: id, label: p.label, count: 0 });
      fe.count++;
      // Shortest recorded way to get here from the start of a session: a ready-made repro recipe.
      const here = { walk: g.walks.length, steps: walk.steps.length };
      if (!t.repro || here.steps < t.repro.steps) t.repro = here;
      if ((p.errors.length || p.httpErrors.length) && (!t.errorRepro || here.steps < t.errorRepro.steps)) t.errorRepro = here;
    };

    let lastSnap = null; // an action without its own `before` acted on the last snapshot
    for (const ev of trace.events || []) {
      if (ev.t === 'snapshot') {
        lastSnap = ev.snap;
        const st = addState(ev.snap, source);
        if (pend) { pend.after = st.id; pend.afterFull = st.fullId; } else { cur = st.id; curFull = st.fullId; }
      } else if (ev.t === 'action') {
        const beforeSnap = ev.before || lastSnap;
        if (ev.before) lastSnap = ev.before;
        const st = beforeSnap ? addState(beforeSnap, source) : null;
        // What the actor saw when acting is the freshest truth about where the last action led
        // (scripted tests click faster than the page agent's settle timer).
        if (pend && st) { pend.after = st.id; pend.afterFull = st.fullId; }
        finalize();
        const from = st ? st.id : cur;
        if (!from) continue;
        const fromFull = st ? st.fullId : curFull;
        if (!walk) startWalk(from, fromFull);
        const elementAction = ev.type === 'click' || ev.type === 'change' || ev.type === 'input';
        const base = elementAction && st ? st.keyOf(ev.elIndex, ev.el) : `nav|${ev.type}`;
        const key = ev.type === 'click' || !elementAction ? base : `${ev.type}:${base}`;
        const known = st && st.actions.find((a) => a.key === base);
        const verb = { click: '', change: 'Change ', input: 'Type in ' }[ev.type] ?? '';
        pend = {
          from, fromFull, ctx: st ? st.context.keys : [], key, type: ev.type, region: known?.region || ev.el?.region, // `known` carries the learned region role: ev.el?.role || 'nav', selector: ev.el?.selector || '',
          label: ev.label || verb + (known?.label || ev.el?.name || ev.el?.role || ev.type),
          requests: [], httpErrors: [], errors: [], dialogs: [],
        };
      } else if (ev.t === 'request' && pend) {
        const sig = requestSig(ev.method, ev.url, trace.baseUrl || g.baseUrl);
        pend.requests.push(sig);
        if (ev.status === 0 || ev.status >= 400) pend.httpErrors.push(`${sig} → ${ev.status || 'failed'}`);
      } else if (ev.t === 'error' && pend) {
        pend.errors.push(ev.message);
      } else if (ev.t === 'dialog' && pend) {
        pend.dialogs.push(ev.message);
      } else if (ev.t === 'bug') {
        finalize();
        g.bugs.push({ title: ev.title, after: walk && walk.steps.length ? walk.steps[walk.steps.length - 1] : null, state: cur, source, role, ts: ev.ts, trace: trace.id });
      } else if (ev.t === 'check') {
        if (ev.id && !g.checks.some((c) => c.id === ev.id && c.role === role && c.source === source)) g.checks.push({ id: ev.id, source, role });
      } else if (ev.t === 'variant') {
        if (!g.variantsSeen.some((v) => v.screen === ev.screen && v.variant === ev.variant && v.role === role && v.source === source)) g.variantsSeen.push({ screen: ev.screen, variant: ev.variant, source, role });
      } else if (ev.t === 'reset') {
        finalize(); endWalk(); cur = null; lastSnap = null;
      }
    }
    finalize();
    if (!walk && cur) startWalk(cur, curFull);
    endWalk();
  }

  // Actions offered by most states are global navigation (header links etc).
  const states = Object.values(g.states);
  const freq = new Map();
  for (const s of states) for (const a of s.actions) freq.set(a.key, (freq.get(a.key) || 0) + 1);
  const globalKeys = new Set([...freq].filter(([, n]) => states.length >= 4 && n / states.length >= 0.6).map(([k]) => k));
  for (const t of Object.values(g.transitions)) if (globalKeys.has(t.key)) t.global = true;

  g.variations = [...outcomes.values()].filter((v) => v.targets.size > 1)
    .map((v) => ({ state: v.state, key: v.key, label: v.label, context: v.context, targets: [...v.targets.keys()], transitions: [...v.targets.values()] }));

  const incoming = new Map();
  for (const t of Object.values(g.transitions)) if (t.from !== t.to && t.type !== 'back') incoming.set(t.to, [...(incoming.get(t.to) || []), t]);
  disambiguateLabels(states, globalKeys, incoming);
  return g;
}

/** States sharing a label get a suffix naming what is unique about them. */
function disambiguateLabels(states, globalKeys, incoming = new Map()) {
  const byLabel = new Map();
  for (const s of states) byLabel.set(s.label, [...(byLabel.get(s.label) || []), s]);
  for (const group of byLabel.values()) {
    if (group.length < 2) continue;
    const routes = new Set(group.map((s) => s.route));
    if (routes.size === group.length) {
      const home = [...group].sort((a, b) => b.visits - a.visits)[0]; // the usual place keeps the plain name
      group.forEach((s) => { if (s !== home) s.label += ` (at ${s.route})`; });
      continue;
    }
    group.forEach((s, i) => {
      const others = group.filter((o) => o !== s);
      const rank = (a) => (a.region === 'main' ? 0 : 2) + (a.role === 'textbox' ? 1 : 0);
      // a name a person would recognise: "[Delete]" tells two screens apart, "[0]" or "[12.50]" does not
      const wordy = (t) => /\p{L}{3}/u.test(String(t || ''));
      const unique = [...s.actions].sort((a, b) => rank(a) - rank(b))
        .find((a) => a.region === 'main' && wordy(a.label) && !globalKeys.has(a.key) && others.every((o) => !o.actions.some((b) => b.key === a.key)));
      const lost = !unique && s.keys.find((k) => wordy(k.split('|').slice(1).join(' ')) && others.every((o) => !o.keys.includes(k)));
      s._suffix = unique ? ` [${unique.label.slice(0, 28)}]` : lost ? ` [${lost.split('|').slice(1).join(' ').slice(0, 28)}]` : null;
      s._i = i;
    });
    // Still ambiguous: name the variant by the action that usually leads to it ("Dashboard (after “Notifications”)").
    for (const s of group) {
      if (s._suffix) continue;
      const how = (incoming.get(s.id) || []).sort((a, b) => b.count - a.count)[0];
      const cand = how ? ` (after “${how.label.slice(0, 26)}”)` : null;
      s._suffix = cand && !group.some((o) => o !== s && o._suffix === cand) ? cand : ` #${s._i + 1}`;
      s.weak = true; // told apart only by how it was reached or by a number: fine on a map, noise for a tester
    }
    for (const s of group) { s.base = s.label; s.label += s._suffix; delete s._suffix; delete s._i; }
  }
}
