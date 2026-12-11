// @ts-check
/**
 * The expected model: what an agent that read the CODEBASE says should exist
 * (screens, touch points, journeys, hazards). See docs/EXPECTED-MODEL.md.
 *
 * It is a prior, never proof. It gives the map a denominator ("140 screens
 * exist, testers have seen 37") and tells testers which SEQUENCES matter,
 * because the code shows which actions write state that other screens read.
 * Only what was observed in a running browser counts as seen or tested.
 */
import { normName } from './fingerprint.js';

const PARAM = /^(:[\w-]+|\[[^\]]+\]|\{[^}]+\}|\*|<[^>]+>|\$[\w-]+)$/;

/** "/orders/[orderId]" | "/orders/{id}" | "#/orders/:id" -> same shape fingerprint.js produces */
export function normRoute(route) {
  const r = String(route || '/').trim();
  const hashIdx = r.indexOf('#');
  const norm = (p) => p.split('?')[0].split('/').map((s) => (PARAM.test(s) || /^\d+$/.test(s) ? ':id' : s)).join('/').replace(/(.)\/$/, '$1') || '/';
  if (hashIdx < 0) return norm(r);
  const path = norm(r.slice(0, hashIdx) || '/'); const hash = norm(r.slice(hashIdx + 1).replace(/^!/, ''));
  return hash === '/' ? path : (path === '/' ? '' : path) + '#' + hash;
}

const loose = (s) => normName(String(s || '').replace(/\(any of \d+\)/i, '')).toLowerCase().replace(/[^a-z0-9#]+/g, ' ').trim();
/**
 * Does a recorded label match a touch point from the code model?
 * `tp` is a name, or an object {name|touch, pattern?}. Use `pattern` (a regex on the recorded label)
 * for data-driven controls whose text the code cannot know, e.g. a product link: "any of \\d+".
 */
export const sameTouch = (label, tp) => {
  const name = typeof tp === 'string' ? tp : tp?.name || tp?.touch;
  if (tp && typeof tp === 'object' && tp.pattern) { try { if (new RegExp(tp.pattern, 'i').test(label)) return true; } catch { /* bad regex in model */ } }
  const a = loose(label); const b = loose(name);
  return !!a && !!b && (a === b || a.includes(b) || b.includes(a));
};

const routeMatches = (stateRoute, modelRoute) => stateRoute === modelRoute || stateRoute.replace(/^#/, '') === modelRoute.replace(/^#/, '');

/** @param {any} m @param {{partial?:boolean}} [opts] partial: a per-unit part file, which may refer to screens defined in other parts */
export function validateModel(m, opts = {}) {
  const errors = [];
  if (!m || m.version !== 1) errors.push('version must be 1');
  const ids = new Set();
  for (const s of m?.screens || []) {
    if (!s.id || !s.route) errors.push(`screen needs id and route: ${JSON.stringify(s).slice(0, 80)}`);
    if (ids.has(s.id)) errors.push(`duplicate screen id ${s.id}`);
    ids.add(s.id);
    for (const t of s.touchpoints || []) if (!t.name) errors.push(`touch point without name on screen ${s.id}`);
  }
  for (const c of m?.components || []) {
    if (!c.id || !(c.usedBy === 'all' || Array.isArray(c.usedBy))) errors.push(`component needs id and usedBy (list of screen ids, or "all"): ${c.id || '?'}`);
    if (!opts.partial && Array.isArray(c.usedBy)) for (const sid of c.usedBy) if (!ids.has(sid)) errors.push(`component ${c.id}: unknown screen "${sid}"`);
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

/** Deterministic merge of per-module part files written by the setup agent. Later parts win on conflicts. */
export function mergeModels(parts) {
  const out = { version: 1, app: {}, screens: [], components: [], state: [], journeys: [], hazards: [] };
  for (const p of parts) {
    Object.assign(out.app, p.app || {});
    for (const key of ['screens', 'components', 'state', 'journeys', 'hazards']) {
      for (const item of p[key] || []) {
        const i = out[key].findIndex((x) => x.id === item.id);
        if (i < 0) out[key].push(item);
        else if (key === 'screens') {
          const tps = [...(out[key][i].touchpoints || [])];
          for (const t of item.touchpoints || []) if (!tps.some((x) => loose(x.name) === loose(t.name))) tps.push(t);
          out[key][i] = { ...out[key][i], ...item, touchpoints: tps };
        } else out[key][i] = item;
      }
    }
  }
  // Shared components (header, a dialog used on twenty screens) are described once and
  // spread onto every screen that uses them.
  for (const c of out.components) {
    const targets = c.usedBy === 'all' ? out.screens : out.screens.filter((s) => (c.usedBy || []).includes(s.id));
    for (const s of targets) {
      s.touchpoints = s.touchpoints || [];
      for (const t of c.touchpoints || []) if (!s.touchpoints.some((x) => loose(x.name) === loose(t.name))) s.touchpoints.push({ ...t, from: c.id });
      for (const r of c.reads || []) { s.reads = s.reads || []; if (!s.reads.includes(r)) s.reads.push(r); }
    }
  }
  return out;
}

/**
 * Cause → effect checks, generated mechanically from the model: for every touch point that
 * WRITES a piece of state and every OTHER screen that READS it, one scenario
 * "do the action, then open that screen and check it shows the change".
 * Together with touch points, journeys and hazards this is the finite, explicit list of
 * scenarios for the app: it can reach 100%, and every entry says why it exists.
 */
export function effectScenarios(model) {
  const out = new Map();
  const screens = model?.screens || [];
  for (const s of screens) {
    for (const tp of s.touchpoints || []) {
      for (const st of tp.writes || []) {
        for (const r of screens) {
          if (r.id === s.id || !(r.reads || []).includes(st)) continue;
          const id = `effect:${s.id}:${loose(tp.name)}>${r.id}`;
          const e = out.get(id);
          if (e) { if (!e.states.includes(st)) e.states.push(st); continue; }
          out.set(id, {
            id, kind: 'effect', name: `${tp.name} on ${s.name || s.id}, then check ${r.name || r.id}`, states: [st],
            steps: [{ screen: s.id, touch: tp.name, pattern: tp.pattern }, { screen: r.id }],
          });
        }
      }
    }
  }
  return [...out.values()].map((e) => {
    const [a, b] = e.steps.map((x) => screens.find((s) => s.id === x.screen));
    return { ...e, why: `“${e.steps[0].touch}” changes ${e.states.join(', ')}, which ${b.name || b.id} shows`, watch: `${b.name || b.id} reflects what you just did on ${a.name || a.id}` };
  });
}

/** Screens (by name) that show state this touch point changes: "pressing this may also affect…" */
export function affectedBy(model, screenIds, tp) {
  const out = [];
  for (const r of model?.screens || []) {
    if (screenIds.includes(r.id)) continue;
    if ((tp.writes || []).some((st) => (r.reads || []).includes(st))) out.push(r.name || r.id);
  }
  return out;
}

/** Index a model for matching against runtime states. */
export function indexModel(model) {
  const screens = (model?.screens || []).map((s) => ({ ...s, _route: normRoute(s.route) }));
  const byId = new Map(screens.map((s) => [s.id, s]));
  return {
    screens, byId,
    screensForRoute: (route) => screens.filter((s) => routeMatches(route, s._route)),
    sequences: [
      ...(model?.hazards || []).map((h) => ({ ...h, kind: 'hazard' })),
      ...(model?.journeys || []).map((j) => ({ ...j, kind: 'journey' })),
      ...effectScenarios(model),
    ],
  };
}

/** Does transition t (in graph g) perform model step {screen, touch?}? A step without touch means "arrive on that screen". */
export function stepMatches(g, t, step, idx) {
  const screen = idx.byId.get(step.screen);
  if (!screen) return false;
  if (!step.touch && !step.pattern) return routeMatches(g.states[t.to].route, screen._route);
  return routeMatches(g.states[t.from].route, screen._route) && sameTouch(t.label, step);
}

/** How many leading steps of `seq` appear, in order, in one walk (list of transition ids). */
export function progressIn(g, steps, seq, idx) {
  let n = 0;
  for (const id of steps) {
    if (n >= seq.steps.length) break;
    if (stepMatches(g, g.transitions[id], seq.steps[n], idx)) n++;
  }
  return n;
}

/**
 * Compare what the code says exists with what was observed.
 * @param {any[]} graphs one or more graphs (team map, live session)
 * @param {any} model
 * @param {{testedBy?:string[]}} [opts]
 */
export function compareExpected(graphs, model, opts = {}) {
  const by = opts.testedBy || ['manual', 'playwright'];
  const idx = indexModel(model);
  const tested = (sources) => by.some((s) => sources[s] > 0);

  const screens = idx.screens.map((s) => {
    let seen = false; let wasTested = false;
    const tps = (s.touchpoints || []).map((tp) => ({ name: tp.name, pattern: tp.pattern, does: tp.does, seen: false, tested: false }));
    for (const g of graphs) {
      const states = Object.values(g.states).filter((st) => routeMatches(st.route, s._route));
      if (!states.length) continue;
      seen = true;
      const ids = new Set(states.map((st) => st.id));
      if (states.some((st) => by.some((src) => st.sources[src] > 0))) wasTested = true;
      for (const tp of tps) {
        if (states.some((st) => st.actions.some((a) => sameTouch(a.label, tp)))) tp.seen = true;
        if (Object.values(g.transitions).some((t) => ids.has(t.from) && tested(t.sources) && sameTouch(t.label, tp))) { tp.seen = true; tp.tested = true; }
      }
    }
    return { id: s.id, name: s.name || s.id, route: s._route, seen, tested: wasTested, touchpoints: tps };
  });

  const unexpected = [];
  for (const g of graphs) {
    for (const st of Object.values(g.states)) {
      if (!idx.screensForRoute(st.route).length && !unexpected.some((u) => u.route === st.route)) unexpected.push({ route: st.route, label: st.label });
    }
  }

  // Roles: a scenario on a screen that lists roles must be done once per role. Screens without roles count once.
  const rolesOf = (screenId) => { const r = idx.byId.get(screenId)?.roles; return r && r.length ? r : ['']; };
  const walks = graphs.flatMap((g) => g.walks.filter((w) => by.includes(w.source)).map((w) => ({ g, w })));
  const roleHit = (role, w) => role === '' || (w.role || '').toLowerCase() === role.toLowerCase();

  const sequences = idx.sequences.map((seq) => {
    let best = 0;
    for (const { g, w } of walks) best = Math.max(best, progressIn(g, w.steps, seq, idx));
    const roles = rolesOf(seq.steps[0].screen);
    const doneRoles = roles.filter((r) => walks.some(({ g, w }) => roleHit(r, w) && progressIn(g, w.steps, seq, idx) >= seq.steps.length));
    return { roles, doneRoles, id: seq.id, kind: seq.kind, name: seq.name || seq.id, priority: seq.priority || seq.risk || 'normal', why: seq.why, watch: seq.watch, total: seq.steps.length, done: best, status: best >= seq.steps.length ? 'done' : best ? 'partial' : 'untouched' };
  });

  for (const s of screens) {
    const roles = rolesOf(s.id);
    for (const tp of s.touchpoints) {
      tp.roles = roles;
      tp.doneRoles = roles.filter((r) => walks.some(({ g, w }) => roleHit(r, w) && w.steps.some((id) => { const t = g.transitions[id]; return routeMatches(g.states[t.from].route, s.route) && sameTouch(t.label, tp); })));
    }
  }
  // Variants (empty / error / with data ...) cannot be recognised automatically; the tester ticks them in the side panel.
  const variants = idx.screens.flatMap((s) => (s.variants || []).map((v) => ({ screen: s.id, screenName: s.name || s.id, variant: v, seen: graphs.some((g) => (g.variantsSeen || []).some((x) => x.screen === s.id && x.variant === v && by.includes(x.source))) })));
  const tps = screens.flatMap((s) => s.touchpoints);
  const count = (list, f) => ({ total: list.length, done: list.filter(f).length });
  const seqDone = sequences.filter((s) => s.status === 'done').length;
  return {
    screens, unexpected, sequences, variants,
    summary: {
      screens: count(screens, (s) => s.tested), screensSeen: count(screens, (s) => s.seen),
      touchpoints: count(tps, (t) => t.tested),
      journeys: count(sequences.filter((s) => s.kind === 'journey'), (s) => s.status === 'done'),
      hazards: count(sequences.filter((s) => s.kind === 'hazard'), (s) => s.status === 'done'),
      effects: count(sequences.filter((s) => s.kind === 'effect'), (s) => s.status === 'done'),
      // every touch point + every cause→effect check + every journey + every risky sequence
      variants: count(variants, (v) => v.seen),
      scenarios: { total: tps.length + sequences.length + variants.length, done: tps.filter((t) => t.tested).length + seqDone + variants.filter((v) => v.seen).length },
      // the same list, counted once per role that can reach each scenario
      matrix: { total: [...tps, ...sequences].reduce((a, x) => a + x.roles.length, 0) + variants.length, done: [...tps, ...sequences].reduce((a, x) => a + x.doneRoles.length, 0) + variants.filter((v) => v.seen).length },
      roles: [...new Set(idx.screens.flatMap((s) => s.roles || []))],
    },
  };
}

export function gapsMarkdown(cmp) {
  const s = cmp.summary;
  const L = ['# What the code says exists vs what testers have covered', '',
    `- **Scenarios covered: ${s.scenarios.done}/${s.scenarios.total}** (touch points + cause→effect checks + journeys + risky sequences)`,
    `- Screens tested: **${s.screens.done}/${s.screens.total}** (seen at runtime by anyone, crawler included: ${s.screensSeen.done})`,
    `- Touch points tested: **${s.touchpoints.done}/${s.touchpoints.total}**`,
    `- Journeys completed: **${s.journeys.done}/${s.journeys.total}**`,
    `- Risky sequences (hazards) tried: **${s.hazards.done}/${s.hazards.total}**`,
    `- Cause → effect checks done: **${s.effects.done}/${s.effects.total}**`,
    `- Screen variants seen: **${s.variants.done}/${s.variants.total}**`,
    ...(s.roles.length ? [`- Counted per role (${s.roles.join(', ')}): **${s.matrix.done}/${s.matrix.total}**`] : []), ''];
  const open = cmp.sequences.filter((q) => q.status !== 'done' && q.kind !== 'effect');
  const effects = cmp.sequences.filter((q) => q.status !== 'done' && q.kind === 'effect');
  if (open.length) L.push('## Sequences still to walk', '', ...open.map((q) => `- [${q.kind}${q.priority ? ', ' + q.priority : ''}] **${q.name}** — ${q.done}/${q.total} steps${q.why ? `. Why: ${q.why}` : ''}`), '');
  if (effects.length) L.push('## Cause → effect checks still open', '', ...effects.map((q) => `- ${q.name}. ${q.why}`), '');
  const perRole = [...cmp.screens.flatMap((x) => x.touchpoints.map((t) => ({ name: `${t.name} on ${x.name}`, roles: t.roles, doneRoles: t.doneRoles }))), ...cmp.sequences.map((q) => ({ name: q.name, roles: q.roles, doneRoles: q.doneRoles }))]
    .filter((x) => x.roles[0] !== '' && x.doneRoles.length && x.doneRoles.length < x.roles.length);
  if (perRole.length) L.push('## Done for some roles but not all', '', ...perRole.map((x) => `- ${x.name}: still to do as **${x.roles.filter((r) => !x.doneRoles.includes(r)).join(', ')}**`), '');
  const unseenV = cmp.variants.filter((v) => !v.seen);
  if (unseenV.length) L.push('## Screen variants nobody has ticked', '', ...unseenV.map((v) => `- ${v.screenName}: ${v.variant}`), '');
  const never = cmp.screens.filter((x) => !x.seen);
  if (never.length) L.push('## Screens in the code that nobody has reached', '', ...never.map((x) => `- ${x.name} (${x.route})`), '');
  const untested = cmp.screens.filter((x) => x.seen).flatMap((x) => x.touchpoints.filter((t) => !t.tested).map((t) => `- ${t.name} on ${x.name}${t.does ? ` — ${t.does}` : ''}`));
  if (untested.length) L.push('## Touch points in the code that no tester has used', '', ...untested, '');
  if (cmp.unexpected.length) L.push('## Seen at runtime but missing from the code model (update the model)', '', ...cmp.unexpected.map((u) => `- ${u.label} (${u.route})`), '');
  return L.join('\n');
}
