// @ts-check
/**
 * The expected model: what an agent that read the CODEBASE says should exist
 * (screens, shared components, touch points, journeys, hazards). See docs/EXPECTED-MODEL.md.
 *
 * It is a prior, never proof. It gives the map a denominator ("140 screens
 * exist, testers have seen 37") and tells testers which SEQUENCES matter,
 * because the code shows which actions write state that other screens read.
 * Only what was observed in a running browser counts as seen or tested.
 *
 * Sizes this file is written for (measured on a 2.5-lakh-line product): 65 screens,
 * 190 shared components, 2,000 distinct touch points, 55 pieces of shared state.
 * Two rules keep the scenario list finite AND finishable at that size:
 *   - a shared component's touch point is ONE scenario, not one per screen it appears on;
 *   - cause→effect is counted "each choice", not "all pairs": every action that changes a
 *     piece of state must be followed by a look at SOME place that shows it, and every place
 *     that shows it must be looked at after SOME action that changes it. The full pair count
 *     is reported as a number, not as a to-do list.
 */
import { normName } from './fingerprint.js';

const PARAM = /^(:[\w-]+|\[[^\]]+\]|\{[^}]+\}|\*|<[^>]+>|\$[\w-]+)$/;

/** "/orders/[orderId]" | "/orders/{id}" | "#/orders/:id" -> same shape fingerprint.js produces */
export function normRoute(route) {
  const r = String(route || '/').trim();
  const hashIdx = r.indexOf('#');
  const norm = (p) => p.split('?')[0].split('/').map((s, i, all) => (s === '*' && i === all.length - 1 ? '*' : PARAM.test(s) || /^\d+$/.test(s) ? ':id' : s)).join('/').replace(/(.)\/$/, '$1') || '/';
  if (hashIdx < 0) return norm(r);
  const path = norm(r.slice(0, hashIdx) || '/'); const hash = norm(r.slice(hashIdx + 1).replace(/^!/, ''));
  return hash === '/' ? path : (path === '/' ? '' : path) + '#' + hash;
}

// The same few thousand names are compared millions of times while a tester works: remember the result.
const looseCache = new Map();
const loose = (s) => {
  const k = String(s || '');
  let v = looseCache.get(k);
  if (v === undefined) {
    v = normName(k.replace(/\(any of \d+\)/i, '').replace(/^(Change|Type in) /, '')).toLowerCase().replace(/[^a-z0-9#]+/g, ' ').trim();
    if (looseCache.size > 100000) looseCache.clear();
    looseCache.set(k, v);
  }
  return v;
};
const looseEq = (a, b) => !!a && !!b && (a === b || a.includes(b) || b.includes(a));
/**
 * How well a recorded label fits a touch-point name: 1 = the same words, below 1 = one contains the other
 * as whole words ("Cart" in "Cart #" = 0.67), 0 = unrelated. "Budget" does not fit "Rename budget" well
 * enough to count, and never beats an exact name on the same screen.
 */
const fit = (l, n) => {
  if (!l || !n) return 0;
  if (l === n) return 1;
  const [a, b] = l.length < n.length ? [l, n] : [n, l];
  return (' ' + b + ' ').includes(' ' + a + ' ') ? a.length / b.length : 0;
};
const MIN_FIT = 0.5;
/** keep only the best-fitting candidates */
const best = (scored) => { const top = Math.max(0, ...scored.map((x) => x.score)); return top >= MIN_FIT ? scored.filter((x) => x.score === top).map((x) => x.x) : []; };

/** `when` on a screen or component: only two words mean something to the matcher */
const layoutWord = (w) => (w === 'narrow' || w === 'wide' ? w : null);

const PROBES = ['\u0001zq', 'Save', '7'];
const broadCache = new Map();
/** A pattern such as ".+" says nothing: it would tick its touch point on every click. Such patterns only match repeated rows. */
export const broadPattern = (p) => {
  if (!broadCache.has(p)) { let b = false; try { const r = new RegExp(p, 'i'); b = PROBES.every((x) => r.test(x)); } catch { /* invalid: never matches */ } broadCache.set(p, b); }
  return broadCache.get(p);
};
const ROW = /\(any of \d+\)/i;
const patternHit = (label, tp) => {
  if (!tp || typeof tp !== 'object' || !tp.pattern) return false;
  if (broadPattern(tp.pattern)) return ROW.test(label);
  // "1,250.00 (any of 12)": the pattern describes the figure, not the recorder's row suffix
  const bare = String(label).replace(/ \(any of \d+\)$/i, '');
  try { const re = new RegExp(tp.pattern, 'i'); return re.test(label) || (bare !== label && re.test(bare)); } catch { return false; }
};

/**
 * Does a recorded label match a touch point from the code model?
 * `tp` is a name, or an object {name|touch, pattern?}. Use `pattern` (a regex on the recorded label)
 * for data-driven controls whose text the code cannot know, e.g. a product link: "any of \\d+".
 */
export const sameTouch = (label, tp) => patternHit(label, tp) || fit(loose(label), loose(typeof tp === 'string' ? tp : tp?.name || tp?.touch)) >= MIN_FIT;

const sameRoute = (stateRoute, modelRoute) => stateRoute === modelRoute || stateRoute.replace(/^#/, '') === modelRoute.replace(/^#/, '');
/** A model pattern also covers literal URLs: /accounts/:id matches /accounts/onbudget; a trailing * matches any depth. */
const patternMatches = (stateRoute, modelRoute) => {
  const a = stateRoute.replace(/^#/, '').split('/'); const b = modelRoute.replace(/^#/, '').split('/');
  const open = b[b.length - 1] === '*';
  if (open) b.pop();
  if (open ? a.length < b.length : a.length !== b.length) return false;
  return b.every((seg, i) => seg === ':id' || seg === a[i]);
};
/** is this state inside the dialog the model says the control lives in? (no dialog in the model = anywhere) */
/** is a control that the model places in `tp.dialog` reachable in this state? (no dialog on the control: always) */
export const inDialog = (state, tp) => !tp || !tp.dialog || looseEq(loose(state.dialog || ''), loose(tp.dialog));

/** @param {any} m @param {{partial?:boolean}} [opts] partial: a per-unit part file, which may refer to screens defined in other parts */
/** optional parts of a touch point: `options` (the values a control can take), `probes` (things worth trying on it), `repeat` */
function tpErrors(t, where) {
  const e = [];
  if (t.options !== undefined && !(Array.isArray(t.options) && t.options.length >= 2 && t.options.every((o) => typeof o === 'string' && o))) e.push(`${where}, touch point "${t.name}": options must be a list of at least two texts`);
  if (t.probes !== undefined && !(Array.isArray(t.probes) && t.probes.every((p) => p && typeof p.try === 'string' && p.try))) e.push(`${where}, touch point "${t.name}": each probe needs "try" (what to do), and should say "expect" and "why"`);
  return e;
}

export function validateModel(m, opts = {}) {
  const errors = [];
  if (!m || m.version !== 1) errors.push('version must be 1');
  const ids = new Set();
  for (const s of m?.screens || []) {
    if (!s.id || !s.route) errors.push(`screen needs id and route: ${JSON.stringify(s).slice(0, 80)}`);
    if (ids.has(s.id)) errors.push(`duplicate screen id ${s.id}`);
    ids.add(s.id);
    for (const t of s.touchpoints || []) { if (!t.name) errors.push(`touch point without name on screen ${s.id}`); errors.push(...tpErrors(t, `screen ${s.id}`)); }
  }
  for (const c of m?.components || []) {
    if (!c.id || !(c.usedBy === 'all' || Array.isArray(c.usedBy))) errors.push(`component needs id and usedBy (list of screen ids, or "all"): ${c.id || '?'}`);
    if (!opts.partial && Array.isArray(c.usedBy)) for (const sid of c.usedBy) if (!ids.has(sid)) errors.push(`component ${c.id}: unknown screen "${sid}"`);
    for (const t of c.touchpoints || []) { if (!t.name) errors.push(`touch point without name in component ${c.id}`); errors.push(...tpErrors(t, `component ${c.id}`)); }
  }
  for (const kind of ['journeys', 'hazards']) {
    for (const j of m?.[kind] || []) {
      if (!j.id || !Array.isArray(j.steps) || !j.steps.length) errors.push(`${kind} entry needs id and steps: ${j.id || '?'}`);
      for (const st of j.steps || []) if (!opts.partial && !ids.has(st.screen)) errors.push(`${kind} ${j.id}: unknown screen "${st.screen}"`);
      if (kind === 'hazards' && !j.why) errors.push(`hazard ${j.id} needs "why" (what in the code makes this order risky)`);
    }
  }
  return errors;
}

/**
 * Deterministic merge of per-unit part files written by the setup agent. Later parts win on conflicts.
 * @param {any[]} parts @param {{warnings?:string[]}} [opts] pass an array to collect what was dropped or looks wrong
 */
export function mergeModels(parts, opts = {}) {
  const warn = (m) => { if (opts.warnings) opts.warnings.push(m); };
  const out = { version: 1, app: {}, screens: [], components: [], state: [], journeys: [], hazards: [] };
  for (const raw of parts) {
    // A unit that only renders in one layout (a mobile/ directory) says so once, at the top of its part.
    const w = layoutWord(raw.when);
    const p = !w ? raw : { ...raw,
      screens: (raw.screens || []).map((sc) => ({ ...sc, touchpoints: (sc.touchpoints || []).map((t) => (t.when ? t : { ...t, when: w })) })),
      components: (raw.components || []).map((c) => (c.when ? c : { ...c, when: w })) };
    Object.assign(out.app, p.app || {});
    // what the setup agent says it did not read, and routes it decided are not screens: kept, so the gaps are on record
    for (const k of ['notRead', 'notScreens']) if (Array.isArray(p[k]) && p[k].length) out[k] = [...(out[k] || []), ...p[k]];
    for (const key of ['screens', 'components', 'state', 'journeys', 'hazards']) {
      for (const item of p[key] || []) {
        const i = out[key].findIndex((x) => x.id === item.id);
        if (i < 0) { out[key].push({ ...item }); continue; }
        const old = out[key][i];
        if (key === 'screens' || key === 'components') {
          // several units describe the same screen: unite what they found
          const tps = [...(old.touchpoints || [])];
          for (const t of item.touchpoints || []) {
            const at = tps.findIndex((x) => loose(x.name) === loose(t.name) && (x.dialog || '') === (t.dialog || '') && (x.when || '') === (t.when || ''));
            if (at < 0) { tps.push(t); continue; }
            // The same control described twice (a second pass adds probes or options to a first reading):
            // the first description stands, the later one fills in what was missing and adds to the lists.
            const a = tps[at];
            const list = (f, key) => { const seen = new Set(); return [...(a[f] || []), ...(t[f] || [])].filter((v) => { const k = key(v); if (seen.has(k)) return false; seen.add(k); return true; }); };
            tps[at] = { ...t, ...a,
              ...(a.writes || t.writes ? { writes: list('writes', (v) => v) } : {}),
              ...(a.probes || t.probes ? { probes: list('probes', (v) => loose(v.try)) } : {}) };
          }
          const uni = (f) => { const seen = new Set(); return [...(old[f] || []), ...(item[f] || [])].filter((v) => { const k = f === 'variants' ? loose(v) : v; if (seen.has(k)) return false; seen.add(k); return true; }); };
          out[key][i] = { ...old, ...item, touchpoints: tps, reads: uni('reads'), ...(old.variants || item.variants ? { variants: uni('variants') } : {}), ...(old.roles || item.roles ? { roles: uni('roles') } : {}),
            ...(key === 'components' && old.usedBy !== 'all' && item.usedBy !== 'all' ? { usedBy: uni('usedBy') } : key === 'components' ? { usedBy: 'all' } : {}),
            source: [...new Set([...[old.source || []].flat(), ...[item.source || []].flat()])] };
        } else if (key === 'state') {
          out[key][i] = { ...old, ...item, note: [old.note, item.note].filter(Boolean).filter((x, n, a) => a.indexOf(x) === n).join(' | ') };
        } else out[key][i] = item;
      }
    }
  }
  // Parts are written hours apart by agents that cannot see each other's ids: a component may name a
  // screen nobody declared. Drop those references and report them, instead of failing the whole merge.
  const known = new Set(out.screens.map((s) => s.id));
  for (const c of out.components) {
    if (!Array.isArray(c.usedBy)) continue;
    const missing = c.usedBy.filter((id) => !known.has(id));
    if (missing.length) { warn(`component ${c.id}: usedBy names unknown screens ${missing.join(', ')} (dropped)`); c.usedBy = c.usedBy.filter((id) => known.has(id)); }
    if (!c.usedBy.length) warn(`component ${c.id}: not attached to any screen; its ${(c.touchpoints || []).length} touch points will not appear in scenarios`);
  }
  return out;
}

/**
 * Index a model for matching against runtime states.
 * An OWNER is where a touch point lives: a screen, or a shared component (counted once, wherever it appears).
 */
export function indexModel(model) {
  // `route` plus optional `routes` (aliases: the same screen under several URLs)
  const screens = (model?.screens || []).map((s) => ({ ...s, _route: normRoute(s.route), _routes: [s.route, ...(s.routes || [])].map(normRoute) }));
  const byId = new Map(screens.map((s) => [s.id, s]));
  const allIds = screens.map((s) => s.id);
  const prep = (tp) => ({ ...tp, _loose: loose(tp.name), when: layoutWord(tp.when) });
  const comps = (model?.components || []).map((c) => ({ id: c.id, name: c.name || c.id, kind: 'component', when: layoutWord(c.when), screens: c.usedBy === 'all' ? allIds : (c.usedBy || []).filter((id) => byId.has(id)), dialog: c.dialog || null, roles: [], reads: c.reads || [], tps: (c.touchpoints || []).map((t) => prep({ ...t, ...(c.dialog && !t.dialog ? { dialog: c.dialog } : {}) })) }));
  // A screen file is often a thin wrapper, and the agent that read it lists controls that really live in a
  // component read by someone else. The same name in the same dialog is the same control: the component keeps it.
  const inComp = new Map(allIds.map((id) => [id, new Set()]));
  for (const c of comps) for (const sid of c.screens) for (const t of c.tps) inComp.get(sid).add(t._loose + '\u0001' + (t.dialog || '') + '\u0001' + (t.when || c.when || ''));
  const owners = [
    ...screens.map((s) => ({ id: s.id, name: s.name || s.id, kind: 'screen', when: layoutWord(s.when), screens: [s.id], dialog: null, roles: s.roles || [], reads: s.reads || [], tps: (s.touchpoints || []).filter((t) => !t.from).map(prep).filter((t) => !inComp.get(s.id).has(t._loose + '\u0001' + (t.dialog || '') + '\u0001' + (t.when || layoutWord(s.when) || ''))) })),
    ...comps,
  ].filter((o) => o.screens.length);
  /** screen id -> every touch point a tester can meet there, with its owner */
  const onScreen = new Map(allIds.map((id) => [id, []]));
  for (const o of owners) for (const sid of o.screens) for (const tp of o.tps) onScreen.get(sid).push({ tp, owner: o });
  const readers = new Map(); // state id -> owners that show it
  for (const o of owners) for (const st of new Set(o.reads)) readers.set(st, [...(readers.get(st) || []), o]);

  const cache = new Map();
  const screensForRoute = (route) => {
    if (cache.has(route)) return cache.get(route);
    const exact = screens.filter((s) => s._routes.some((r) => sameRoute(route, r)));
    const hit = exact.length ? exact : screens.filter((s) => s._routes.some((r) => patternMatches(route, r)));
    cache.set(route, hit);
    return hit;
  };
  // Layout. One address can be two different screens (a table when wide, a list of cards when narrow).
  // The model says which with `when`, the app's breakpoint is `app.narrowBelow`, and every recorded state
  // knows its window width. Without all three, nothing is filtered.
  const narrowBelow = Number(model?.app?.narrowBelow) || 0;
  const layoutOf = (state) => (narrowBelow && state && state.vw ? (state.vw < narrowBelow ? 'narrow' : 'wide') : null);
  const fits = (owner, layout) => !layout || !owner.when || owner.when === layout;
  const whenOf = new Map(screens.map((s) => [s.id, layoutWord(s.when)]));
  /** the model screens a recorded state is, taking its layout into account */
  const screensFor = (state) => {
    const all = screensForRoute(state.route); const layout = layoutOf(state);
    if (!layout) return all;
    const ok = all.filter((s) => !whenOf.get(s.id) || whenOf.get(s.id) === layout);
    return ok.length ? ok : all;
  };
  // Dialogs. While one is open, only what is in it can be pressed. Which dialog of the model is it?
  // By its title when the model knows the title. Titles change with mode and data ("Add account" is
  // "Create Local Account" when a server is connected), so otherwise by what is in it: the dialog or
  // shared component whose controls cover the most of what is on screen, if one clearly does.
  const gkey = (x) => x.owner.id + '\u0001' + (x.tp.dialog || '');
  const dialogMemo = new Map();
  /** @returns {Set<string>|null} the owner+dialog groups a control may belong to; null when no dialog is open */
  const dialogGroups = (state) => {
    if (!state.dialog) return null;
    const labels = (state.actions || []).map((a) => loose(a.label)).filter(Boolean);
    const k = state.route + '\u0001' + state.dialog + '\u0001' + (layoutOf(state) || '') + '\u0001' + labels.join('|');
    if (dialogMemo.has(k)) return dialogMemo.get(k);
    const groups = new Map();
    for (const s of screensFor(state)) for (const x of onScreen.get(s.id) || []) {
      if (!x.tp.dialog && x.owner.kind !== 'component') continue;
      const g = groups.get(gkey(x)) || groups.set(gkey(x), { title: loose(x.tp.dialog || ''), names: new Set() }).get(gkey(x));
      g.names.add(x.tp._loose);
    }
    const title = loose(state.dialog);
    // the same title, or nearly ("Edit rule" / "Edit rule: Groceries"). "Account" is not "Create Local Account".
    let out = new Set([...groups].filter(([, g]) => g.title && g.title === title).map(([key]) => key));
    if (!out.size) out = new Set([...groups].filter(([, g]) => g.title && fit(title, g.title) >= 0.6).map(([key]) => key));
    if (!out.size && labels.length) {
      const scored = [...groups].map(([key, g]) => ({ key, n: labels.filter((l) => [...g.names].some((n) => fit(l, n) >= MIN_FIT)).length })).sort((a, b) => b.n - a.n);
      if (scored[0] && scored[0].n >= 2 && scored[0].n > (scored[1] ? scored[1].n : 0)) out = new Set([scored[0].key]);
    }
    dialogMemo.set(k, out);
    return out;
  };
  /** model touch points that a recorded action (label, from-state) performs */
  const touchedMemo = new Map();
  const touched = (label, state) => {
    // in a dialog the answer depends on what else is in it (that is how an unknown title is recognised)
    const k = label + '\u0001' + state.route + '\u0001' + (state.dialog ? state.dialog + '\u0002' + (state.actions || []).map((a) => a.label).join('\u0002') : '') + '\u0001' + (layoutOf(state) || '');
    let v = touchedMemo.get(k);
    if (!v) { v = touchedNow(label, state); touchedMemo.set(k, v); }
    return v;
  };
  const touchedNow = (label, state) => {
    const l = loose(label); const scored = [];
    const weak = [];
    const layout = layoutOf(state);
    const met = new Set(); // a shared component sits on every screen of this address: look at each control once
    const open = dialogGroups(state);
    for (const s of screensFor(state)) for (const x of onScreen.get(s.id) || []) {
      // dialog open: only that dialog's controls; none open: no control the model puts in a dialog
      if (met.has(x.tp) || (open ? !open.has(gkey(x)) : !!x.tp.dialog) || !fits(x.owner, layout) || !fits(x.tp, layout)) continue;
      met.add(x.tp);
      const f = fit(l, x.tp._loose);
      if (f >= MIN_FIT) scored.push({ x, score: f });
      else if (patternHit(label, x.tp)) { if (broadPattern(x.tp.pattern)) weak.push(x); else scored.push({ x, score: 0.99 }); }
    }
    const scoped = (list) => list;
    // one click is one control: only the best-fitting name counts ("Budget" is not "Rename budget")
    const inScope = scoped(scored.map((c) => c.x));
    const hits = best(scored.filter((c) => inScope.includes(c.x)));
    if (hits.length) return hits;
    // "any row" touch points: only when exactly one of them could be meant, otherwise it is a guess
    const w = scoped(weak);
    return new Set(w.map((x) => x.owner.id + '\u0001' + x.tp._loose)).size === 1 ? w : [];
  };
  return {
    model, screens, byId, owners, onScreen, readers, screensForRoute, screensFor, layoutOf, fits, narrowBelow, touched, dialogGroups, stepMemo: new Map(),
    on: (route, screenId) => screensForRoute(route).some((s) => s.id === screenId),
    /** is this recorded state the model screen `screenId`? (route and layout) */
    onState: (state, screenId) => screensFor(state).some((s) => s.id === screenId),
    sequences: [
      ...(model?.hazards || []).map((h) => ({ ...h, kind: 'hazard' })),
      ...(model?.journeys || []).map((j) => ({ ...j, kind: 'journey' })),
    ],
  };
}

/** model touch points a journey/hazard step {screen, touch, dialog?} refers to (by name, on that screen or a component shown there) */
export function resolveStep(idx, step) {
  const memo = idx.stepMemo.get(step);
  if (memo) return memo;
  const out = resolveStepNow(idx, step);
  idx.stepMemo.set(step, out);
  return out;
}
function resolveStepNow(idx, step) {
  const want = loose(step.touch); if (!want) return [];
  const all = best((idx.onScreen.get(step.screen) || []).filter((x) => !step.dialog || looseEq(loose(step.dialog), loose(x.tp.dialog || ''))).map((x) => ({ x, score: fit(x.tp._loose, want) })));
  // a step that names no dialog means the control on the page itself, when there is one
  const plain = step.dialog ? all : all.filter((x) => !x.tp.dialog);
  return plain.length ? plain : all;
}

/**
 * Does transition t (in graph g) perform model step {screen, touch?, dialog?, pattern?}? A step without touch means "arrive on that screen".
 * A step that names a model touch point matches exactly when the action is that touch point (so the
 * touch point's `pattern` and dialog apply). A step whose words the model does not know goes by those words.
 */
export function stepMatches(g, t, step, idx) {
  if (!idx.byId.has(step.screen)) return false;
  if (!step.touch && !step.pattern) return idx.onState(g.states[t.to], step.screen);
  const from = g.states[t.from];
  const onIt = idx.onState(from, step.screen);
  const want = resolveStep(idx, step);
  // a control in a shared component (a modal, the sidebar) is the same control on every screen that shows it
  if (want.length && idx.touched(t.label, from).some((h) => want.some((w) => w.tp === h.tp && (onIt || h.owner.kind === 'component')))) return true;
  if (!onIt) return false;
  if (step.pattern && patternHit(t.label, step) && inDialog(from, step)) return true;
  return !want.length && fit(loose(t.label), loose(step.touch)) >= MIN_FIT && inDialog(from, step);
}

/**
 * Things that are valid but will probably never match at runtime. Warnings, not errors.
 * @param {any} model a merged model @param {Set<string>} [only] limit the step checks to these journey/hazard ids
 */
export function lintModel(model, only) {
  const idx = indexModel(model); const out = [];
  for (const kind of ['journeys', 'hazards']) {
    for (const j of model?.[kind] || []) {
      if (only && !only.has(j.id)) continue;
      (j.steps || []).forEach((st, n) => {
        if (!st.touch || !idx.byId.has(st.screen) || st.pattern) return;
        if (!resolveStep(idx, st).length) out.push(`${kind} ${j.id} step ${n + 1}: "${st.touch}" is not a touch point the model has on screen ${st.screen}${st.dialog ? ` in dialog "${st.dialog}"` : ''}; it can only match a control with those exact words`);
      });
    }
  }
  if (only) return out;
  const broad = idx.owners.flatMap((o) => o.tps.filter((t) => t.pattern && broadPattern(t.pattern)).map((t) => `${o.id}: ${t.name}`));
  if (broad.length) out.push(`${broad.length} touch points have a pattern that matches any text (such as ".+"). They only match repeated rows, and only when one such touch point is on the screen. Give a narrower pattern where the text has a shape (a number, a date): ${broad.slice(0, 6).join('; ')}${broad.length > 6 ? '; ...' : ''}`);
  // the same name in several components on one screen (a wide and a narrow menu, an old and a new sidebar): one click ticks all of them
  const twins = new Map();
  for (const [sid, list] of idx.onScreen) { const seen = new Map(); for (const x of list) { const k = x.tp._loose + '\u0001' + (x.tp.dialog || '') + '\u0001' + (x.tp.when || x.owner.when || ''); seen.set(k, (seen.get(k) || new Set()).add(x.owner.id)); } for (const [k, os] of seen) if (os.size > 1) twins.set(k + [...os].sort().join(), `"${k.split('\u0001')[0]}" in ${[...os].sort().join(', ')}`); }
  if (twins.size) out.push(`${twins.size} touch-point names exist in more than one place on the same screen, so one click counts for each of them: ${[...twins.values()].slice(0, 5).join('; ')}${twins.size > 5 ? '; ...' : ''}`);
  const many = idx.screens.filter((s) => (s.variants || []).length > 8).sort((a, b) => b.variants.length - a.variants.length);
  if (many.length) out.push(`${many.length} screens list more than 8 variants (${many.slice(0, 3).map((s) => `${s.id}: ${s.variants.length}`).join(', ')}). Each one is a scenario a person ticks by hand; keep the situations in which a tester can do or see something different`);
  const byRoute = new Map();
  for (const s of idx.screens) for (const r of new Set(s._routes)) byRoute.set(r, [...(byRoute.get(r) || []), s.id]);
  const whens = (ids) => ids.map((id) => layoutWord(idx.byId.get(id).when));
  for (const [r, ids] of byRoute) if (ids.length > 1 && !(ids.length === 2 && whens(ids).includes('narrow') && whens(ids).includes('wide') && idx.narrowBelow)) out.push(`screens ${ids.join(', ')} share the route ${r}: a tester on that URL counts for all of them (if they are the wide and the narrow layout, give them "when": "wide" / "narrow" and set app.narrowBelow; otherwise make them one screen with variants)`);
  if (!idx.narrowBelow && idx.owners.some((o) => o.when || o.tps.some((t) => t.when))) out.push('some screens or components have "when": "narrow"/"wide", but app.narrowBelow (the width in px under which the narrow layout shows) is not set, so layouts cannot be told apart');
  const states = new Set((model?.state || []).map((x) => x.id));
  const used = new Set(idx.owners.flatMap((o) => [...o.reads, ...o.tps.flatMap((t) => t.writes || [])]));
  const unknown = [...used].filter((x) => !states.has(x));
  if (unknown.length) out.push(`${unknown.length} state ids are used in reads/writes but not described under "state": ${unknown.slice(0, 8).join(', ')}${unknown.length > 8 ? ', ...' : ''}`);
  return out;
}

/**
 * How many leading steps of `seq` appear, in order, in one walk (list of transition ids).
 * `typed` is the walk's record of fields typed into ({at, state, label}); they can meet a step too.
 * A step that only says "arrive on X" is met by the action that took the tester there.
 */
export function progressIn(g, steps, seq, idx, typed = []) {
  let n = 0; let ti = 0;
  const isTouch = (st) => !!(st && (st.touch || st.pattern));
  const arrive = (stateId) => { while (n < seq.steps.length && !isTouch(seq.steps[n]) && idx.onState(g.states[stateId], seq.steps[n].screen)) n++; };
  const tryTyped = (upTo) => {
    for (; ti < typed.length && typed[ti].at <= upTo; ti++) {
      if (n < seq.steps.length && isTouch(seq.steps[n]) && stepMatches(g, { from: typed[ti].state, to: typed[ti].state, label: typed[ti].label }, seq.steps[n], idx)) n++;
    }
  };
  steps.forEach((id, i) => {
    tryTyped(i);
    if (n >= seq.steps.length) return;
    const t = g.transitions[id];
    if (!stepMatches(g, t, seq.steps[n], idx)) return;
    const touch = isTouch(seq.steps[n]);
    n++;
    if (touch) arrive(t.to);
  });
  tryTyped(Infinity);
  return n;
}

const wKey = (owner, tp, st) => `${owner.id}\u0001${tp._loose}\u0001${tp.dialog || ''}\u0001${st}`;
const rKey = (st, owner) => `${st}\u0001${owner.id}`;

/**
 * All-pairs covering set: the fewest rows we can find greedily such that every value of every factor
 * appears with every value of every other factor at least once. Six on/off switches are 64 combinations
 * but about 8 rows. With one factor it is simply each value once.
 * @param {{name:string, values:string[]}[]} factors @returns {string[][]} rows, one value per factor
 */
export function allPairs(factors) {
  const n = factors.length;
  if (!n) return [];
  if (n === 1) return factors[0].values.map((v) => [v]);
  const key = (i, a, j, b) => `${i}\u0001${a}\u0001${j}\u0001${b}`;
  const open = new Set();
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (const a of factors[i].values) for (const b of factors[j].values) open.add(key(i, a, j, b));
  const rows = [];
  while (open.size) {
    const [i0, a0, j0, b0] = open.values().next().value.split('\u0001');
    const row = Array(n).fill(null); row[+i0] = a0; row[+j0] = b0;
    for (let k = 0; k < n; k++) {
      if (row[k] !== null) continue;
      let bestV = factors[k].values[0]; let bestN = -1;
      for (const v of factors[k].values) {
        let c = 0;
        for (let m = 0; m < n; m++) if (row[m] !== null) c += open.has(m < k ? key(m, row[m], k, v) : key(k, v, m, row[m])) ? 1 : 0;
        if (c > bestN) { bestN = c; bestV = v; }
      }
      row[k] = bestV;
    }
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) open.delete(key(i, row[i], j, row[j]));
    rows.push(row);
  }
  return rows;
}

/** Shortcuts, drags, swipes and hovers are used without a press the recorder could see: the tester ticks them. */
export const byHand = (tp) => /shortcut|drag|gesture|swipe|hover/i.test(tp.kind || '');
const USE_IT = 'Use it';
const useId = (o, tp) => `probe:${o.id}:${tp._loose}${tp.dialog ? '@' + loose(tp.dialog) : ''}:${loose(USE_IT)}`;
const REPEAT_PROBE = { try: 'Press it twice quickly', expect: 'It happens once. A second record, a second request or an error is the bug.' };

/**
 * Scenarios only a person can tick, generated from what the model says about single controls:
 * - probes: things worth trying on one control, written by the setup agent from the code behind it
 *   (a boundary the validation allows, a format it rejects, a second press nothing blocks);
 * - combos: for a form whose controls have `options`, an all-pairs set of value combinations.
 * Ids are stable across re-merges as long as the names stay the same.
 */
export function manualPlan(idx) {
  const probes = []; const combos = [];
  for (const o of idx.owners) {
    const groups = new Map();
    for (const tp of o.tps) {
      const list = [...(byHand(tp) ? [{ try: USE_IT, expect: tp.does || '', why: `the recorder sees presses and typing, not a ${String(tp.kind).toLowerCase()}: tick it when you have used it` }] : []), ...(tp.probes || []), ...(tp.repeat ? [{ ...REPEAT_PROBE, why: typeof tp.repeat === 'string' ? tp.repeat : 'the code does not block a second press while the first is still running' }] : [])];
      const seen = new Set();
      for (const pr of list) {
        const id = `probe:${o.id}:${tp._loose}${tp.dialog ? '@' + loose(tp.dialog) : ''}:${loose(pr.try).slice(0, 60)}`;
        if (seen.has(id)) continue; seen.add(id);
        probes.push({ id, owner: o, tp, try: pr.try, expect: pr.expect || '', why: pr.why || '' });
      }
      if (Array.isArray(tp.options) && tp.options.length >= 2) {
        // What belongs to one form? The controls of one dialog, of one shared component, or the ones the
        // model ties together with `form`. Loose switches on a page (a settings screen) are not a form:
        // pairing fourteen unrelated settings gives a table nobody can use, so each gets its values once.
        const form = tp.form ? 'form:' + loose(tp.form) : tp.dialog ? 'dialog:' + tp.dialog : o.kind === 'component' ? 'component' : 'solo:' + tp._loose;
        groups.set(form, [...(groups.get(form) || []), tp]);
      }
    }
    for (const [form, tps] of groups) {
      const factors = tps.map((t) => ({ name: t.name, values: t.options }));
      const dialog = tps[0].dialog || null;
      const title = tps[0].form || dialog || (form.startsWith('solo:') ? null : o.name);
      allPairs(factors).forEach((row) => {
        const values = row.map((v, i) => ({ name: factors[i].name, value: v }));
        combos.push({ id: `combo:${o.id}:${loose(dialog || '')}:${values.map((x) => loose(x.name) + '=' + loose(x.value)).join('&')}`, owner: o, dialog, form: title, values, factors: factors.length });
      });
    }
  }
  return { probes, combos };
}

/**
 * The cause→effect plan: for each piece of state, who changes it and who shows it.
 *   causes  : one per (touch point, state it writes) that has a reader elsewhere
 *   effects : one per (state, owner that shows it) that has a writer elsewhere
 */
export function effectPlan(idx) {
  const causes = []; const effects = []; let pairs = 0;
  const writersOf = new Map();
  for (const o of idx.owners) for (const tp of o.tps) for (const st of new Set(tp.writes || [])) writersOf.set(st, [...(writersOf.get(st) || []), { owner: o, tp }]);
  for (const [st, ws] of writersOf) {
    const rs = idx.readers.get(st) || [];
    for (const w of ws) {
      const others = rs.filter((r) => r.id !== w.owner.id);
      if (!others.length) continue;
      pairs += others.length;
      causes.push({ key: wKey(w.owner, w.tp, st), state: st, owner: w.owner, tp: w.tp, readers: others });
    }
    for (const r of rs) if (ws.some((w) => w.owner.id !== r.id)) effects.push({ key: rKey(st, r), state: st, owner: r });
  }
  return { causes, effects, pairs };
}

/** A flat, readable list of the cause scenarios (handy for small models and tests). */
export function effectScenarios(model) {
  const idx = indexModel(model);
  return effectPlan(idx).causes.map((c) => ({
    id: `effect:${c.owner.id}:${c.tp._loose}>${c.state}`, kind: 'effect', states: [c.state],
    name: `${c.tp.name} on ${c.owner.name}, then check ${c.readers.map((r) => r.name).slice(0, 3).join(' or ')}`,
    why: `“${c.tp.name}” changes ${c.state}, which ${c.readers.map((r) => r.name).slice(0, 3).join(', ')}${c.readers.length > 3 ? ` and ${c.readers.length - 3} more` : ''} show${c.readers.length === 1 ? 's' : ''}`,
  }));
}

/** Screens and shared components (by name) that show state this touch point changes: "pressing this may also change…" */
export function affectedBy(idx, ownerId, tp) {
  const out = [];
  for (const st of tp.writes || []) for (const r of idx.readers.get(st) || []) if (r.id !== ownerId && !out.includes(r.name)) out.push(r.name);
  return out;
}

/**
 * Walk recorded sessions once and work out which cause and effect scenarios they completed.
 * A cause is ARMED when a tester performs a touch point that writes state; it is completed when the
 * session then lands where another owner shows that state (which also completes that effect).
 * @param {{g:any, steps:string[]}[]} walks
 * @returns {{doneCause:Set<string>, doneEffect:Set<string>, open:any[]}} open = causes still armed at the end of the last walk
 */
export function effectCoverage(walks, idx, plan = effectPlan(idx)) {
  const causeByKey = new Map(plan.causes.map((c) => [c.key, c]));
  const doneCause = new Set(); const doneEffect = new Set();
  let open = /** @type {any[]} */ ([]);
  for (const { g, steps } of walks) {
    const armed = new Map(); // state id -> Map<cause key, cause>
    for (const id of steps) {
      const t = g.transitions[id]; const from = g.states[t.from]; const to = g.states[t.to];
      for (const { tp, owner } of idx.touched(t.label, from)) {
        for (const st of new Set(tp.writes || [])) {
          const c = causeByKey.get(wKey(owner, tp, st));
          if (c) { if (!armed.has(st)) armed.set(st, new Map()); armed.get(st).set(c.key, c); }
        }
      }
      if (!armed.size) continue;
      const here = new Set(idx.screensFor(to).map((s) => s.id));
      for (const [st, causes] of armed) {
        for (const r of idx.readers.get(st) || []) {
          if (!r.screens.some((sid) => here.has(sid)) || (r.dialog && !inDialog(to, { dialog: r.dialog }))) continue;
          for (const [k, c] of causes) if (c.owner.id !== r.id) { doneCause.add(k); doneEffect.add(rKey(st, r)); causes.delete(k); }
        }
        if (!causes.size) armed.delete(st);
      }
    }
    open = [...armed.values()].flatMap((m) => [...m.values()]);
  }
  return { doneCause, doneEffect, open };
}

/**
 * Compare what the code says exists with what was observed.
 * @param {any[]} graphs one or more graphs (team map, live session)
 * @param {any} model
 * @param {{testedBy?:string[]}} [opts]
 */
export function compareExpected(graphs, model, opts = {}) {
  const by = opts.testedBy || ['manual', 'playwright'];
  const idx = opts.idx || indexModel(model);
  // Code that changed in this build (from `tapgraph changed`): its controls are owed a fresh test,
  // whatever was tested before. "Fresh" = in a session that started after the change list was made.
  const ch = opts.changed && Array.isArray(opts.changed.owners) ? opts.changed : null;
  const chOwners = new Set(ch ? ch.owners : []); const chHazards = new Set(ch ? ch.hazards || [] : []);
  const isFresh = (w) => !!ch && (!ch.at || (!!w.at && w.at >= ch.at));
  const freshDone = new Set();
  const walks = graphs.flatMap((g) => g.walks.filter((w) => by.includes(w.source)).map((w) => ({ g, w, steps: w.steps })));
  const roleHit = (role, w) => role === '' || (w.role || '').toLowerCase() === role.toLowerCase();

  // What was observed: which model screens were reached, which touch points were on screen, which were used (and as whom).
  const seenScreens = new Set(); const testedScreens = new Set();
  const acts = new Set(); const done = new Map(); // owner+tp key -> Set<role>
  const tk = (owner, tp) => `${owner.id}\u0001${tp._loose}\u0001${tp.dialog || ''}\u0001${tp.when || ''}`;
  for (const g of graphs) {
    for (const st of Object.values(g.states)) {
      const on = idx.screensFor(st);
      for (const s of on) { seenScreens.add(s.id); if (by.some((src) => st.sources[src] > 0)) testedScreens.add(s.id); }
      if (on.length) for (const a of st.actions) for (const { tp, owner } of idx.touched(a.label, st)) acts.add(tk(owner, tp));
    }
  }
  for (const { g, w } of walks) {
    for (const id of w.steps) {
      const t = g.transitions[id];
      for (const { tp, owner } of idx.touched(t.label, g.states[t.from])) { const k = tk(owner, tp); if (!done.has(k)) done.set(k, new Set()); done.get(k).add((w.role || '').toLowerCase()); if (isFresh(w)) freshDone.add(k); }
    }
    // fields the tester typed into (typing is not a transition, but the field was used)
    for (const x of w.typed || []) for (const { tp, owner } of idx.touched(x.label, g.states[x.state])) { const k = tk(owner, tp); if (!done.has(k)) done.set(k, new Set()); done.get(k).add((w.role || '').toLowerCase()); if (isFresh(w)) freshDone.add(k); }
  }
  const rolesFor = (owner) => (owner.kind === 'screen' && owner.roles.length ? owner.roles : ['']);
  const tickedIds = new Set(graphs.flatMap((g) => (g.checks || []).filter((c) => by.includes(c.source)).map((c) => c.id)));
  const describe = (owner) => owner.tps.map((tp) => {
    const k = tk(owner, tp); const roles = rolesFor(owner);
    // a shortcut or a drag counts once the tester has ticked "Use it"
    const d = done.get(k) || (byHand(tp) && tickedIds.has(useId(owner, tp)) ? new Set(roles.map((r) => r.toLowerCase())) : undefined);
    return { name: tp.name, pattern: tp.pattern, dialog: tp.dialog, when: tp.when || owner.when || null, ...(chOwners.has(owner.id) ? { changed: true, retested: freshDone.has(k) } : {}), does: tp.does, seen: acts.has(k) || !!d, tested: !!d, roles, doneRoles: roles.filter((r) => d && (r === '' || d.has(r.toLowerCase()))) };
  });
  const screens = idx.owners.filter((o) => o.kind === 'screen').map((o) => ({ id: o.id, name: o.name, route: idx.byId.get(o.id)._route, seen: seenScreens.has(o.id), tested: testedScreens.has(o.id), touchpoints: describe(o) }));
  const components = idx.owners.filter((o) => o.kind === 'component').map((o) => ({ id: o.id, name: o.name, dialog: o.dialog, usedOn: o.screens.length, touchpoints: describe(o) }));

  const unexpected = [];
  for (const g of graphs) {
    for (const st of Object.values(g.states)) {
      if (!idx.screensForRoute(st.route).length && !unexpected.some((u) => u.route === st.route)) unexpected.push({ route: st.route, label: st.label });
    }
  }

  const rolesOfScreen = (screenId) => { const r = idx.byId.get(screenId)?.roles; return r && r.length ? r : ['']; };
  const sequences = idx.sequences.map((seq) => {
    let best = 0;
    for (const { g, w } of walks) best = Math.max(best, progressIn(g, w.steps, seq, idx, w.typed));
    const roles = rolesOfScreen(seq.steps[0].screen);
    const doneRoles = roles.filter((r) => walks.some(({ g, w }) => roleHit(r, w) && progressIn(g, w.steps, seq, idx, w.typed) >= seq.steps.length));
    return { roles, doneRoles, ...(chHazards.has(seq.id) ? { changed: true, retested: walks.some(({ g, w }) => isFresh(w) && progressIn(g, w.steps, seq, idx, w.typed) >= seq.steps.length) } : {}), id: seq.id, kind: seq.kind, name: seq.name || seq.id, priority: seq.priority || seq.risk || 'normal', why: seq.why, watch: seq.watch, needs: seq.needs, total: seq.steps.length, done: best, status: best >= seq.steps.length ? 'done' : best ? 'partial' : 'untouched' };
  });

  // Variants (empty / error / with data ...) cannot be recognised automatically; the tester ticks them in the side panel.
  const variants = idx.screens.flatMap((s) => (s.variants || []).map((v) => ({ screen: s.id, screenName: s.name || s.id, variant: v, seen: graphs.some((g) => (g.variantsSeen || []).some((x) => x.screen === s.id && x.variant === v && by.includes(x.source))) })));

  // Probes and combinations are ticked by the tester too (`check` events in the trace).
  const ticked = new Set(graphs.flatMap((g) => (g.checks || []).filter((c) => by.includes(c.source)).map((c) => c.id)));
  const manual = manualPlan(idx);
  const probes = manual.probes.map((p) => ({ id: p.id, owner: p.owner.id, on: p.owner.name, touch: p.tp.name, dialog: p.tp.dialog || null, try: p.try, expect: p.expect, why: p.why, seen: ticked.has(p.id) }));
  const combos = manual.combos.map((c) => ({ id: c.id, owner: c.owner.id, on: c.owner.name, dialog: c.dialog, form: c.form, values: c.values, seen: ticked.has(c.id) }));

  const plan = effectPlan(idx);
  const cov = effectCoverage(walks, idx, plan);
  const causes = plan.causes.map((c) => ({ touch: c.tp.name, on: c.owner.name, state: c.state, readers: c.readers.map((r) => r.name), done: cov.doneCause.has(c.key) }));
  const effects = plan.effects.map((e) => ({ state: e.state, on: e.owner.name, done: cov.doneEffect.has(e.key) }));

  const tps = [...screens, ...components].flatMap((s) => s.touchpoints);
  const count = (list, f) => ({ total: list.length, done: list.filter(f).length });
  const seqDone = sequences.filter((s) => s.status === 'done').length;
  const each = { total: causes.length + effects.length, done: causes.filter((c) => c.done).length + effects.filter((e) => e.done).length };
  const handDone = probes.filter((p) => p.seen).length + combos.filter((c) => c.seen).length;
  return {
    screens, components, unexpected, sequences, variants, causes, effects, probes, combos,
    summary: {
      screens: count(screens, (s) => s.tested), screensSeen: count(screens, (s) => s.seen),
      touchpoints: count(tps, (t) => t.tested),
      journeys: count(sequences.filter((s) => s.kind === 'journey'), (s) => s.status === 'done'),
      hazards: count(sequences.filter((s) => s.kind === 'hazard'), (s) => s.status === 'done'),
      // cause→effect, "each choice": every state-changing action checked somewhere, every place that shows state checked after some change
      effects: each, causes: count(causes, (c) => c.done), effectPlaces: count(effects, (e) => e.done),
      effectPairs: plan.pairs, // every action × every place that shows what it changes: a size, not a to-do list
      variants: count(variants, (v) => v.seen),
      probes: count(probes, (v) => v.seen), combos: count(combos, (v) => v.seen),
      // changed in this build and tested again since (touch points and risky sequences whose code changed)
      ...(ch ? { changed: count([...tps, ...sequences].filter((x) => x.changed), (x) => x.retested), changedSince: ch.since || null } : {}),
      scenarios: { total: tps.length + sequences.length + variants.length + each.total + probes.length + combos.length, done: tps.filter((t) => t.tested).length + seqDone + variants.filter((v) => v.seen).length + each.done + handDone },
      // the same list, with touch points and sequences owed once per role that can reach them
      matrix: { total: [...tps, ...sequences].reduce((a, x) => a + x.roles.length, 0) + variants.length + each.total + probes.length + combos.length, done: [...tps, ...sequences].reduce((a, x) => a + x.doneRoles.length, 0) + variants.filter((v) => v.seen).length + each.done + handDone },
      roles: [...new Set(idx.screens.flatMap((s) => s.roles || []))],
    },
  };
}

export function gapsMarkdown(cmp, limit = 60) {
  const s = cmp.summary;
  const cut = (items, f) => [...items.slice(0, limit).map(f), ...(items.length > limit ? [`- … and ${items.length - limit} more`] : [])];
  const L = ['# What the code says exists vs what testers have covered', '',
    `- **Scenarios covered: ${s.scenarios.done}/${s.scenarios.total}** (touch points + cause→effect checks + screen variants + things to try + combinations + journeys + risky sequences)`,
    `- Screens tested: **${s.screens.done}/${s.screens.total}** (seen at runtime by anyone, crawler included: ${s.screensSeen.done})`,
    `- Touch points tested: **${s.touchpoints.done}/${s.touchpoints.total}** (a shared component's control counts once)`,
    `- Journeys completed: **${s.journeys.done}/${s.journeys.total}**`,
    `- Risky sequences (hazards) tried: **${s.hazards.done}/${s.hazards.total}**`,
    `- Cause → effect checks done: **${s.effects.done}/${s.effects.total}** (${s.causes.done}/${s.causes.total} state-changing actions followed by a look at something that shows the change; ${s.effectPlaces.done}/${s.effectPlaces.total} places that show state looked at after a change). All action × place combinations: ${s.effectPairs.toLocaleString('en')}.`,
    `- Screen variants seen: **${s.variants.done}/${s.variants.total}**`,
    ...(s.probes.total ? [`- Things to try on single controls, from the code behind them: **${s.probes.done}/${s.probes.total}**`] : []),
    ...(s.combos.total ? [`- Value combinations (all pairs per form): **${s.combos.done}/${s.combos.total}**`] : []),
    ...(s.roles.length ? [`- Counted per role (${s.roles.join(', ')}): **${s.matrix.done}/${s.matrix.total}**`] : []), ''];
  const open = cmp.sequences.filter((q) => q.status !== 'done');
  if (open.length) L.push('## Sequences still to walk', '', ...cut(open, (q) => `- [${q.kind}${q.priority ? ', ' + q.priority : ''}] **${q.name}** — ${q.done}/${q.total} steps${q.why ? `. Why: ${q.why}` : ''}${q.needs ? ` Needs: ${q.needs}.` : ''}`), '');
  const oc = cmp.causes.filter((c) => !c.done);
  if (oc.length) L.push('## Actions that change something nobody has then looked at', '', ...cut(oc, (c) => `- ${c.touch} on ${c.on} changes \`${c.state}\`; then look at ${c.readers.slice(0, 3).join(' or ')}${c.readers.length > 3 ? ` (or ${c.readers.length - 3} others)` : ''}`), '');
  const perRole = [...[...cmp.screens, ...cmp.components].flatMap((x) => x.touchpoints.map((t) => ({ name: `${t.name} on ${x.name}`, roles: t.roles, doneRoles: t.doneRoles }))), ...cmp.sequences.map((q) => ({ name: q.name, roles: q.roles, doneRoles: q.doneRoles }))]
    .filter((x) => x.roles[0] !== '' && x.doneRoles.length && x.doneRoles.length < x.roles.length);
  if (perRole.length) L.push('## Done for some roles but not all', '', ...cut(perRole, (x) => `- ${x.name}: still to do as **${x.roles.filter((r) => !x.doneRoles.includes(r)).join(', ')}**`), '');
  if (s.changed) {
    L.splice(3, 0, `- **Changed${s.changedSince ? ' since ' + s.changedSince : ''} and tested again: ${s.changed.done}/${s.changed.total}** (controls and risky sequences whose code changed)`);
    const owed = [...cmp.screens, ...cmp.components].flatMap((o) => o.touchpoints.filter((t) => t.changed && !t.retested).map((t) => `- **${t.name}** on ${o.name}${t.dialog ? ` (${t.dialog})` : ''}${t.tested ? ' (tested before this change)' : ''}`));
    const owedSeq = cmp.sequences.filter((q) => q.changed && !q.retested).map((q) => `- [${q.kind}] **${q.name}**`);
    if (owed.length || owedSeq.length) L.push('## Changed in this build and not tested since', '', ...cut([...owedSeq, ...owed], (x) => x), '');
  }
  const openP = cmp.probes.filter((p) => !p.seen);
  if (openP.length) L.push('## Things to try that nobody has ticked', '', ...cut(openP, (p) => `- **${p.touch}** on ${p.on}${p.dialog ? ` (${p.dialog})` : ''}: ${p.try}${p.expect ? `. Expect: ${p.expect}` : ''}${p.why ? ` _(${p.why})_` : ''}`), '');
  const openC = cmp.combos.filter((c) => !c.seen);
  if (openC.length) L.push('## Combinations nobody has ticked', '', ...cut(openC, (c) => `- ${c.dialog || c.on}: ${c.values.map((v) => `${v.name} = ${v.value}`).join(', ')}`), '');
  const unseenV = cmp.variants.filter((v) => !v.seen);
  if (unseenV.length) L.push('## Screen variants nobody has ticked', '', ...cut(unseenV, (v) => `- ${v.screenName}: ${v.variant}`), '');
  const never = cmp.screens.filter((x) => !x.seen);
  if (never.length) L.push('## Screens in the code that nobody has reached', '', ...cut(never, (x) => `- ${x.name} (${x.route})`), '');
  const untested = [...cmp.screens.filter((x) => x.seen), ...cmp.components].flatMap((x) => x.touchpoints.filter((t) => !t.tested).map((t) => `- ${t.name}${t.dialog ? ` (in “${t.dialog}”)` : ''} on ${x.name}${t.does ? ` — ${t.does}` : ''}`));
  if (untested.length) L.push('## Touch points in the code that no tester has used', '', ...cut(untested, (x) => x), '');
  if (cmp.unexpected.length) L.push('## Seen at runtime but missing from the code model (update the model)', '', ...cut(cmp.unexpected, (u) => `- ${u.label} (${u.route})`), '');
  return L.join('\n');
}
