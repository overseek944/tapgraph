// @ts-check
/**
 * Live advice: given the team map, the code model and the session a tester is
 * recording RIGHT NOW, say what a co-pilot would say:
 *   - where you are, and whether anyone has been here
 *   - each touch point on this screen: done by you / tested before / crawler only / never
 *   - which actions are worth doing NEXT because of what you just did (sequences)
 *   - journeys and hazards from the code model that you are in the middle of
 *   - anything that just went wrong
 *
 * Pure function, no browser or Node APIs: it runs in the extension side panel,
 * in `tapgraph serve`, and in tests.
 */
import { stateOf, DEFAULT_CONFIG } from './fingerprint.js';
import { buildGraph } from './graph.js';
import { analyze } from './coverage.js';
import { indexModel, progressIn, sameTouch, stepMatches } from './expected.js';

/** Precompute what does not change during a session. */
export function prepare(map, model) {
  const a = map ? analyze(map) : null;
  return {
    map: map || null,
    cfg: { ...DEFAULT_CONFIG, ...(map?.config || {}) },
    tested: new Set(a?.testedTransitions || []),
    uncoveredPairs: new Set(a?.uncoveredPairs || []),
    risky: new Set((a?.findings || []).flatMap((f) => f.transitions)),
    idx: indexModel(model || { version: 1, screens: [] }),
    hasModel: !!(model && (model.screens || []).length),
  };
}

function lastSnapshot(trace) {
  for (let i = trace.events.length - 1; i >= 0; i--) {
    const e = trace.events[i];
    if (e.t === 'snapshot') return e.snap;
    if (e.t === 'action' && e.before) return e.before;
  }
  return null;
}

/** @param {ReturnType<typeof prepare>} ctx @param {any} trace the live session so far */
export function advise(ctx, trace) {
  const snap = lastSnapshot(trace);
  if (!snap) return { ready: false };
  const { map, cfg, idx } = ctx;
  const sg = buildGraph([trace], cfg);
  const walk = sg.walks.flatMap((w) => w.steps);
  const mine = new Set(walk);
  const st = stateOf(snap, cfg);
  const last = walk[walk.length - 1] || null;
  const mapOut = map ? Object.values(map.transitions).filter((t) => t.from === st.id) : [];
  const modelScreens = idx.screensForRoute(st.route);
  const minePairs = new Set(walk.slice(1).map((id, i) => walk[i] + '>' + id));

  const touchpoints = st.actions.filter((a) => !a.external).map((a) => {
    const known = mapOut.filter((t) => t.key === a.key);
    const doneNow = Object.values(sg.transitions).some((t) => t.from === st.id && t.key === a.key);
    const status = doneNow ? 'done' : known.some((t) => ctx.tested.has(t.id)) ? 'tested' : known.length ? 'crawled' : 'new';
    // tested somewhere, but never right after what you just did
    const seq = !!last && status === 'tested' && known.some((t) => ctx.uncoveredPairs.has(last + '>' + t.id) && !minePairs.has(last + '>' + t.id));
    const code = modelScreens.flatMap((s) => s.touchpoints || []).find((tp) => sameTouch(a.label, tp));
    return {
      key: a.key, label: a.label, role: a.role, region: a.region, status, seq,
      warn: known.some((t) => ctx.risky.has(t.id)) ? 'has misbehaved before' : undefined,
      does: code?.does, writes: code?.writes,
      match: { any: a.key.includes('|*'), role: a.role, name: snap.elements.find((e) => e.i === a.elIndex)?.name || '', struct: snap.elements.find((e) => e.i === a.elIndex)?.struct || '' },
    };
  });

  // Journeys and hazards from the code model, relative to this session.
  const sequences = idx.sequences.map((seq) => {
    const done = progressIn(sg, walk, seq, idx);
    const next = seq.steps[done];
    const nextScreen = next ? idx.byId.get(next.screen) : null;
    const here = !!next && modelScreens.some((s) => s.id === next.screen);
    return {
      id: seq.id, kind: seq.kind, name: seq.name || seq.id, priority: seq.priority || seq.risk || 'normal', why: seq.why, watch: seq.watch,
      total: seq.steps.length, done, status: done >= seq.steps.length ? 'done' : done ? 'in-progress' : 'open',
      next: next ? { screen: nextScreen?.name || next.screen, touch: next.touch || null, here } : null,
    };
  });
  const rank = (q) => (q.status === 'in-progress' ? 0 : q.status === 'open' && q.next?.here ? 2 : q.status === 'open' ? 4 : 9) + (q.kind === 'hazard' ? 0 : 1);
  sequences.sort((a, b) => rank(a) - rank(b));

  // What this session added on top of the team map.
  const newActions = [...mine].filter((id) => !ctx.tested.has(id)).length;
  const newPairs = [...minePairs].filter((p) => ctx.uncoveredPairs.has(p) || !map).length;
  const sa = analyze(sg, { testedBy: [trace.source || 'manual'] });
  const recent = walk.slice(-8).map((id) => ({ label: sg.transitions[id].label, to: sg.states[sg.transitions[id].to].label, requests: Object.keys(sg.transitions[id].requests) }));
  const lastT = last ? sg.transitions[last] : null;

  return {
    ready: true,
    screen: {
      id: st.id, label: (map?.states[st.id] || sg.states[st.id])?.label || st.label, route: st.route, url: snap.url,
      known: !!map?.states[st.id], testedBefore: !!(map?.states[st.id] && ['manual', 'playwright'].some((s) => map.states[st.id].sources[s])),
      inModel: modelScreens.map((s) => s.name || s.id), modelLoaded: ctx.hasModel,
    },
    touchpoints,
    counts: {
      here: touchpoints.length,
      untestedHere: touchpoints.filter((t) => t.status === 'new' || t.status === 'crawled').length,
      seqHere: touchpoints.filter((t) => t.seq).length,
    },
    sequences,
    session: { actions: walk.length, screens: Object.keys(sg.states).length, newActions, newPairs, recent },
    lastAction: lastT ? {
      label: lastT.label, to: sg.states[lastT.to].label, requests: Object.keys(lastT.requests),
      // The map knows where this action usually goes from here; a new destination is worth a second look.
      surprise: map && !map.transitions[last] && Object.values(map.transitions).some((t) => t.from === lastT.from && t.key === lastT.key)
        ? `“${lastT.label}” usually leads to ${[...new Set(Object.values(map.transitions).filter((t) => t.from === lastT.from && t.key === lastT.key).map((t) => map.states[t.to].label))].join(' or ')}, this time it led to ${sg.states[lastT.to].label}`
        : undefined,
    } : null,
    findings: sa.findings.filter((f) => f.kind !== 'varying-outcome').map((f) => ({ kind: f.kind, title: f.title, detail: f.detail, steps: (f.repro || []).map((id) => sg.transitions[id].label) })),
  };
}

export { stepMatches };
