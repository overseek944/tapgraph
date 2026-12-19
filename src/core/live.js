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
import { placeName } from './guide.js';

/** Precompute what does not change during a session. */
/** @param {any} map @param {any} model @param {{changed?: any}} [opts] changed: output of `tapgraph changed` */
export function prepare(map, model, opts = {}) {
  const a = map ? analyze(map) : null;
  const idx = indexModel(model || { version: 1, screens: [] });
  return {
    plan: effectPlan(idx),
    manual: manualPlan(idx),
    changed: opts.changed && Array.isArray(opts.changed.owners) ? opts.changed : null,
    changedOwners: new Set(opts.changed?.owners || []),
    map: map || null,
    cfg: { ...DEFAULT_CONFIG, ...(map?.config || {}) },
    tested: new Set(a?.testedTransitions || []),
    uncoveredPairs: new Set(a?.uncoveredPairs || []),
    risky: new Set((a?.findings || []).flatMap((f) => f.transitions)),
    // bugs testers reported, by the action they came after: the next tester on that control is told
    bugAfter: new Map((map?.bugs || []).filter((b) => b.after).map((b) => [b.after, b.title])),
    idx,
    hasModel: !!(model && (model.screens || []).length),
    model: model || null,
  };
}


/** "X usually leads to A, this time it led to B": only when a tester would call A and B different places */
function surpriseOf(map, idx, sg, last, lastT) {
  if (!map || map.transitions[last]) return undefined;
  const usual = [...new Set(Object.values(map.transitions).filter((t) => t.from === lastT.from && t.key === lastT.key).map((t) => placeName(map, idx, map.states[t.to])))];
  const now = placeName(map, idx, sg.states[lastT.to]);
  if (!usual.length || usual.includes(now)) return undefined;
  return `“${lastT.label}” usually leads to ${usual.join(' or ')}, this time it led to ${now}`;
}

/** forms in front of the tester whose controls have options: the all-pairs rows, grouped by form */
function combosHere(ctx, modelScreens, st, ticked) {
  const ids = new Set(modelScreens.map((s) => s.id));
  const groups = new Map();
  for (const c of ctx.manual.combos) {
    if (!c.owner.screens.some((id) => ids.has(id))) continue;
    const open = ctx.idx.dialogGroups(st);
    // a form belongs to the dialog it is in: shown while that dialog is open, and only then
    if (open ? !open.has(c.owner.id + '\u0001' + (c.dialog || '')) : !!c.dialog) continue;
    const names = c.values.map((v) => v.name);
    const k = c.owner.id + '\u0001' + (c.dialog || '') + '\u0001' + names.join('\u0001');
    const g = groups.get(k) || groups.set(k, { form: c.form || c.dialog || c.owner.name, factors: names, rows: [] }).get(k);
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
      warn: known.some((t) => ctx.bugAfter.has(t.id)) ? 'bug reported here: ' + ctx.bugAfter.get(known.find((t) => ctx.bugAfter.has(t.id)).id) : known.some((t) => ctx.risky.has(t.id)) ? 'has misbehaved before' : undefined,
      // its code changed in this build and this session has not pressed it yet
      changed: !!hit && ctx.changedOwners.has(hit.owner.id) && status !== 'done',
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
      changed: !!ctx.changed && (ctx.changed.hazards || []).includes(seq.id),
      total: seq.steps.length, done, status: done >= seq.steps.length ? 'done' : done ? 'in-progress' : 'open',
      next: next ? { screen: nextScreen?.name || next.screen, touch: next.touch || null, here } : null,
      // every step, so a tester can read the whole scenario before starting it, not only the next press
      steps: seq.steps.map((s, i) => ({
        screen: idx.byId.get(s.screen)?.name || s.screen, touch: s.touch || null, dialog: s.dialog || null, done: i < done,
        // button, field, link, tab… so the step can say "fill in" or "open" rather than "press" for everything
        kind: (s.touch && (idx.onScreen.get(s.screen) || []).find((x) => x.tp.name === s.touch)?.tp.kind) || null,
      })),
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
  const recent = walk.slice(-8).map((id) => ({ label: sg.transitions[id].label, to: placeName(map, idx, sg.states[sg.transitions[id].to]), requests: Object.keys(sg.transitions[id].requests) }));
  const lastT = last ? sg.transitions[last] : null;

  return {
    ready: true,
    screen: {
      id: st.id, label: placeName(map, idx, map?.states[st.id] || sg.states[st.id] || st), route: st.route, url: snap.url,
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
      changedHere: touchpoints.filter((t) => t.changed).length,
      seqHere: touchpoints.filter((t) => t.seq).length,
    },
    sequences,
    session: { actions: walk.length, screens: Object.keys(sg.states).length, newActions, newPairs, recent },
    lastAction: lastT ? {
      label: lastT.label, to: placeName(map, idx, sg.states[lastT.to]), requests: Object.keys(lastT.requests),
      // The map knows where this action usually goes from here; a new destination is worth a second look.
      surprise: surpriseOf(map, idx, sg, last, lastT),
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
  const where = (snap) => { const st = stateOf(snap, ctx.cfg); return { id: st.id, full: st.fullId, label: placeName(ctx.map, ctx.idx, st), url: snap.url, route: st.route, dialog: st.dialog || null }; };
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
    else if (e.t === 'bug') steps.push({ note: true, label: 'Bug reported: ' + e.title, ts: e.ts });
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

/**
 * A bug report a tester can paste into a tracker, built from what was recorded: the steps (no retyping),
 * the requests and errors around the moment, and what the code model says about the place.
 * Pure: the panel supplies the words the tester typed and, separately, a screenshot file.
 * @param {ReturnType<typeof prepare>} ctx @param {any} trace
 * @param {{title: string, actual?: string, expected?: string, screenshot?: string, traceFile?: string}} words
 */
export function bugReport(ctx, trace, words) {
  const tl = timeline(ctx, trace);
  const a = /** @type {any} */ (advise(ctx, trace));
  const steps = tl.steps.filter((s) => !s.note);
  const last = steps[steps.length - 1] || null;
  const meta = trace.meta || {};
  const L = [`# ${words.title || 'Bug'}`, ''];
  L.push('## Where', '', `- Screen: **${a.ready ? a.screen.label : '?'}**${a.ready && a.screen.inModel.length ? ` (in the code: ${a.screen.inModel.join(', ')})` : ''}`, `- Address: ${a.ready ? a.screen.url : tl.startUrl}`);
  if (a.ready && a.screen.vw) L.push(`- Window width: ${a.screen.vw} px${a.screen.layout ? ` (${a.screen.layout} layout)` : ''}`);
  const who = [meta.tester && `tester ${meta.tester}`, meta.role && `signed in as ${meta.role}`, meta.build && `build ${meta.build}`].filter(Boolean);
  if (who.length) L.push(`- ${who.join(', ')}`);
  if (meta.userAgent) L.push(`- Browser: ${meta.userAgent}`);
  L.push(`- When: ${new Date(trace.events?.length ? trace.events[trace.events.length - 1].ts || Date.now() : Date.now()).toISOString()}`, '');
  L.push('## Steps to reproduce', '', '```', stepsText(tl), '```', '');
  if (words.actual) L.push('## What happened', '', words.actual, '');
  if (words.expected) L.push('## What was expected', '', words.expected, '');
  if (last) {
    L.push('## Around the last step', '', `- Last action: ${stepText(last)}${last.to ? ` → ${last.to.label}` : ''}`);
    if (last.requests.length) L.push(`- Requests it sent: ${last.requests.join(', ')}`);
    if (last.failed.length) L.push(`- **Failed requests: ${last.failed.join(', ')}**`);
    if (last.errors.length) L.push(`- **JavaScript errors: ${last.errors.join(' | ')}**`);
    L.push('');
  }
  // what the code model knows about the control that was just used, and any sequence this may be part of
  if (ctx.hasModel && a.ready) {
    const sg = buildGraph([trace], ctx.cfg);
    const walk = sg.walks.flatMap((w) => w.steps);
    const t = walk.length ? sg.transitions[walk[walk.length - 1]] : null;
    const hit = t ? ctx.idx.touched(t.label, sg.states[t.from])[0] : null;
    // a sequence the tester has just finished, or is well into; one that merely started with "Sign in" says nothing about this bug
    const seqs = a.sequences.filter((q) => (q.kind === 'hazard' || q.kind === 'journey') && (q.status === 'done' || (q.status === 'in-progress' && q.done >= 2)));
    if (hit || seqs.length) {
      L.push('## What the code says', '');
      if (hit) L.push(`- “${hit.tp.name}” (${hit.owner.name}): ${hit.tp.does || 'no description'}${hit.tp.writes?.length ? `. Changes: ${hit.tp.writes.join(', ')}` : ''}`);
      for (const q of seqs.slice(0, 4)) L.push(`- ${q.kind === 'hazard' ? 'Risky sequence' : 'Journey'} ${q.status === 'done' ? 'just completed' : `in progress (${q.done}/${q.total})`}: **${q.name}**${q.why ? `. ${q.why}` : ''}`);
      L.push('');
    }
  }
  const files = [words.screenshot && `- Screenshot: \`${words.screenshot}\``, words.traceFile && `- Recorded session (open it in the TapGraph side panel and press Return here to replay the steps): \`${words.traceFile}\``].filter(Boolean);
  if (files.length) L.push('## Attached', '', ...files, '');
  L.push('_Steps, requests and errors were recorded by TapGraph. Text typed into fields is never recorded; add it by hand where it matters._');
  return L.join('\n');
}

export { stepMatches };
