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
import { stateOf, requestSig, DEFAULT_CONFIG } from './fingerprint.js';
import { buildGraph } from './graph.js';
import { analyze } from './coverage.js';
import { indexModel, progressIn, stepMatches, affectedBy, effectPlan, effectCoverage, manualPlan, inDialog } from './expected.js';

/** Precompute what does not change during a session. */
export function prepare(map, model) {
  const a = map ? analyze(map) : null;
  const idx = indexModel(model || { version: 1, screens: [] });
  return {
    plan: effectPlan(idx),
    manual: manualPlan(idx),
    map: map || null,
    cfg: { ...DEFAULT_CONFIG, ...(map?.config || {}) },
    tested: new Set(a?.testedTransitions || []),
    uncoveredPairs: new Set(a?.uncoveredPairs || []),
    risky: new Set((a?.findings || []).flatMap((f) => f.transitions)),
    idx,
    hasModel: !!(model && (model.screens || []).length),
    model: model || null,
  };
}

/** a screen the page gives no name to is shown as a URL; when the code model knows exactly one screen there, its name reads better */
const nice = (label, modelScreens) => (/^[/#]/.test(label) && modelScreens.length === 1 && modelScreens[0].name ? label.replace(/^\S+/, modelScreens[0].name) : label);

/** forms in front of the tester whose controls have options: the all-pairs rows, grouped by form */
function combosHere(ctx, modelScreens, st, ticked) {
  const ids = new Set(modelScreens.map((s) => s.id));
  const groups = new Map();
  for (const c of ctx.manual.combos) {
    if (!c.owner.screens.some((id) => ids.has(id))) continue;
    if (c.dialog ? !inDialog(st, { dialog: c.dialog }) : !!st.dialog) continue;
    const k = c.owner.id + '\u0001' + (c.dialog || '');
    const g = groups.get(k) || groups.set(k, { form: c.dialog || c.owner.name, factors: c.values.map((v) => v.name), rows: [] }).get(k);
    g.rows.push({ id: c.id, values: c.values.map((v) => v.value), seen: ticked.has(c.id) });
  }
  return [...groups.values()];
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
  const typed = []; { let off = 0; for (const w of sg.walks) { for (const x of w.typed || []) typed.push({ ...x, at: x.at + off }); off += w.steps.length; } }
  const mine = new Set(walk);
  const st = stateOf(snap, cfg);
  const last = walk[walk.length - 1] || null;
  const mapOut = map ? Object.values(map.transitions).filter((t) => t.from === st.id) : [];
  const modelScreens = idx.screensFor(st);
  const minePairs = new Set(walk.slice(1).map((id, i) => walk[i] + '>' + id));

  // probes and combinations the tester (or a teammate, in the map) already ticked
  const ticked = new Set([...(trace.events || []).filter((e) => e.t === 'check').map((e) => e.id), ...(map?.checks || []).filter((c) => c.source !== 'crawler').map((c) => c.id)]);
  const touchpoints = st.actions.filter((a) => !a.external).map((a) => {
    const known = mapOut.filter((t) => t.key === a.key);
    const doneNow = Object.values(sg.transitions).some((t) => t.from === st.id && t.key === a.key);
    const status = doneNow ? 'done' : known.some((t) => ctx.tested.has(t.id)) ? 'tested' : known.length ? 'crawled' : 'new';
    // tested somewhere, but never right after what you just did
    const seq = !!last && status === 'tested' && known.some((t) => ctx.uncoveredPairs.has(last + '>' + t.id) && !minePairs.has(last + '>' + t.id));
    const hit = idx.touched(a.label, st)[0]; // what the code model says this control is
    const code = hit?.tp;
    return {
      key: a.key, label: a.label, role: a.role, region: a.region, status, seq,
      warn: known.some((t) => ctx.risky.has(t.id)) ? 'has misbehaved before' : undefined,
      does: code?.does, writes: code?.writes,
      // what else this may change: other screens that show the state it writes
      affects: hit ? affectedBy(idx, hit.owner.id, code) : [],
      // things worth trying on this one control, from the code behind it; the tester ticks them
      probes: hit ? ctx.manual.probes.filter((p) => p.tp === code).map((p) => ({ id: p.id, try: p.try, expect: p.expect, why: p.why, seen: ticked.has(p.id) })) : [],
      match: { any: a.key.includes('|*'), role: a.role, name: snap.elements.find((e) => e.i === a.elIndex)?.name || '', struct: snap.elements.find((e) => e.i === a.elIndex)?.struct || '' },
    };
  });

  // Journeys and hazards from the code model, relative to this session.
  const sequences = idx.sequences.map((seq) => {
    let done = progressIn(sg, walk, seq, idx, typed);
    // merely standing on a screen does not start a sequence: something has to have been pressed
    if (done < seq.steps.length && !seq.steps.slice(0, done).some((s) => s.touch || s.pattern)) done = 0;
    const next = seq.steps[done];
    const nextScreen = next ? idx.byId.get(next.screen) : null;
    const here = !!next && modelScreens.some((s) => s.id === next.screen);
    return {
      id: seq.id, kind: seq.kind, name: seq.name || seq.id, priority: seq.priority || seq.risk || 'normal', why: seq.why, watch: seq.watch, needs: seq.needs,
      total: seq.steps.length, done, status: done >= seq.steps.length ? 'done' : done ? 'in-progress' : 'open',
      next: next ? { screen: nextScreen?.name || next.screen, touch: next.touch || null, here } : null,
    };
  });
  // Cause → effect: actions in this session that changed something the tester has not yet looked at elsewhere.
  const armed = new Map();
  for (const c of effectCoverage([{ g: sg, steps: walk }], idx, ctx.plan).open) {
    const k = c.owner.id + '|' + c.tp._loose;
    const e = armed.get(k) || armed.set(k, { touch: c.tp.name, on: c.owner.name, states: [], readers: [] }).get(k);
    if (!e.states.includes(c.state)) e.states.push(c.state);
    for (const r of c.readers) if (!e.readers.includes(r.name)) e.readers.push(r.name);
  }
  for (const [k, e] of armed) {
    sequences.push({
      id: 'effect:' + k, kind: 'effect', name: `${e.touch} on ${e.on}: check the effect`, priority: 'normal', total: 2, done: 1, status: 'in-progress',
      why: `it changes ${e.states.join(', ')}`, watch: undefined,
      next: { screen: e.readers.slice(0, 4).join(' or ') + (e.readers.length > 4 ? ` (or ${e.readers.length - 4} more)` : ''), touch: null, here: false },
    });
  }
  const kindRank = { hazard: 0, journey: 1, effect: 2 };
  const prio = { critical: 0, high: 0, medium: 1, normal: 1, low: 2 };
  const rank = (q) => (q.status === 'in-progress' ? 0 : q.status === 'open' && q.next?.here ? 10 : q.status === 'open' ? 20 : 90) + kindRank[q.kind] + (prio[q.priority] ?? 1) / 10 - (q.status === 'in-progress' && q.next?.here ? 0.5 : 0);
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
      id: st.id, label: nice((map?.states[st.id] || sg.states[st.id])?.label || st.label, modelScreens), route: st.route, url: snap.url,
      known: !!map?.states[st.id], testedBefore: !!(map?.states[st.id] && ['manual', 'playwright'].some((s) => map.states[st.id].sources[s])),
      dialog: st.dialog || null, vw: st.vw || null, layout: idx.layoutOf(st),
      inModel: modelScreens.map((s) => s.name || s.id), modelLoaded: ctx.hasModel,
      blocker: snap.blocker || null,
      // variants of this screen from the code model; the tester ticks the one in front of them
      variants: modelScreens.flatMap((s) => (s.variants || []).map((v) => ({ screen: s.id, variant: v, seen: (trace.events || []).some((e) => e.t === 'variant' && e.screen === s.id && e.variant === v) || !!(map?.variantsSeen || []).some((x) => x.screen === s.id && x.variant === v && x.source !== 'crawl') }))),
      roles: [...new Set(modelScreens.flatMap((s) => s.roles || []))],
      // value combinations (all pairs) for the forms on this screen or in this dialog
      combos: combosHere(ctx, modelScreens, st, ticked),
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

/**
 * The tester's journal: every step of the session in order, with where it led and what it
 * triggered. Used to copy exact steps and to return to any earlier point by replaying them.
 * Unlike the graph, it keeps typing steps and notes, because a replay needs them.
 */
export function timeline(ctx, trace) {
  const where = (snap) => { const st = stateOf(snap, ctx.cfg); return { id: st.id, full: st.fullId, label: ctx.map?.states[st.id]?.label || st.label, url: snap.url, route: st.route, dialog: st.dialog || null }; };
  const steps = []; let pend = null; let start = null; let lastSnap = null;
  for (const e of trace.events || []) {
    if (e.t === 'snapshot') lastSnap = e.snap;
    if (e.t === 'action') {
      if (e.before) lastSnap = e.before;
      const from = lastSnap ? where(lastSnap) : null;
      if (!start && from) start = from;
      if (pend && from) pend.to = from;
      pend = { n: steps.filter((s) => !s.note).length + 1, type: e.type, label: e.label || e.el?.name || e.el?.role || e.type, el: e.el ? { role: e.el.role, name: e.el.name, struct: e.el.struct, selector: e.el.selector } : null, from, to: null, ts: e.ts, requests: [], failed: [], errors: [] };
      steps.push(pend);
    } else if (e.t === 'snapshot') {
      const w = where(e.snap);
      if (!start) start = w;
      if (pend) pend.to = w;
    } else if (e.t === 'request' && pend) {
      const sig = requestSig(e.method, e.url, trace.baseUrl);
      pend.requests.push(sig);
      if (e.status === 0 || e.status >= 400) pend.failed.push(`${sig} → ${e.status || 'failed'}`);
    } else if (e.t === 'error' && pend) pend.errors.push(e.message);
    else if (e.t === 'mark') steps.push({ note: true, label: e.label, ts: e.ts });
    else if (e.t === 'reset') { steps.push({ note: true, label: 'Started over from the first page', ts: e.ts }); pend = null; lastSnap = null; }
  }
  for (const s of steps) if (!s.note && !s.to) s.to = s.from;
  return { startUrl: start?.url || trace.baseUrl, startLabel: start?.label || '', steps };
}

export const stepText = (s) => (s.note ? `Note: ${s.label}` : s.type === 'click' ? `Click “${s.label}”` : s.type === 'input' ? `Type into “${s.label}”` : s.type === 'change' ? `Change “${s.label}”` : s.type === 'back' ? 'Press browser Back' : s.label);

/** Plain-text steps up to and including step index `upTo` (default: all). */
export function stepsText(tl, upTo = tl.steps.length - 1) {
  const lines = tl.steps.slice(0, upTo + 1).map((s) => (s.note ? `   (${s.label})` : `${s.n}. ${stepText(s)}${s.to ? ` → ${s.to.label}` : ''}${s.failed.length ? `  [failed: ${s.failed.join(', ')}]` : ''}${s.errors.length ? `  [error: ${s.errors[0]}]` : ''}`));
  return `Start at ${tl.startUrl}\n${lines.join('\n')}`;
}

export { stepMatches };
