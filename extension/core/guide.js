// @ts-check
/**
 * Where next? Given everything still open in the scenario list and where the tester is right now,
 * rank the places and sequences worth going to and say how to get there.
 *
 * Two sources of routes, in this order:
 *  1. the team map: actions somebody (a tester, a test, the crawler) really took, shortest first;
 *  2. the code model: `goesTo` on touch points, for places nobody has reached yet. Marked `fromCode`,
 *     because nobody has seen that route work.
 *
 * Pure and synchronous: the side panel, the hub and tests call the same function.
 */

/** @typedef {{press: string, to: string, fromCode?: boolean}} Leg */

/**
 * The name a tester reads for a recorded state. The map tells look-alike states apart with "#31" or
 * "(after “Close”)"; a person wants the screen's name. Where the page has no name of its own (the
 * label is an address) and the code model knows exactly one screen there, the model's name is used.
 * @param {any} map @param {any} idx @param {any} s a state of the map, of the session graph, or from stateOf()
 */
export function placeName(map, idx, s) {
  if (!s) return '';
  const m = map?.states[s.id] || s;
  const label = m.weak && m.base ? m.base : m.label || s.label || '';
  const screens = idx ? idx.screensFor(s) : [];
  if (screens.length !== 1 || !screens[0].name) return label;
  if (/^[/#]/.test(label)) return label.replace(/^\S+/, screens[0].name);
  // a page without a heading takes its name from the dialog on top of it: "Add account › Add account"
  const [first, second] = label.split(' › ');
  return second && first === second.replace(/ \[.*$/, '') ? screens[0].name + ' › ' + second : label;
}

/**
 * Shortest known action paths from the tester's position to every state of the map.
 * @param {any} map team graph @param {{id?: string, route: string}} here
 * @returns {Map<string, {d: number, via: any, prev: string|null}>}
 */
export function distances(map, here) {
  const out = new Map();
  if (!map) return out;
  const start = map.states[here.id || ''] ? [here.id] : Object.values(map.states).filter((s) => s.route === here.route).map((s) => s.id);
  if (!start.length) return out;
  const next = new Map();
  for (const t of Object.values(map.transitions)) {
    if (t.from === t.to) continue;
    if (!next.has(t.from)) next.set(t.from, []);
    next.get(t.from).push(t);
  }
  const queue = [];
  for (const id of start) { out.set(id, { d: 0, via: null, prev: null }); queue.push(id); }
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i]; const d = out.get(id).d;
    for (const t of next.get(id) || []) {
      if (out.has(t.to)) continue;
      out.set(t.to, { d: d + 1, via: t, prev: id });
      queue.push(t.to);
    }
  }
  return out;
}

/** the legs of the path that `distances` found to one state */
export function legsTo(map, dist, stateId, idx = null) {
  /** @type {Leg[]} */ const legs = [];
  for (let id = stateId; id && dist.get(id)?.via; id = dist.get(id).prev) legs.unshift({ press: dist.get(id).via.label, to: placeName(map, idx, map.states[id]) });
  return legs;
}

/**
 * Shortest paths over the code model's own navigation (touch points with `goesTo`), from the model
 * screens the tester is on. @returns {Map<string, Leg[]>} screen id → legs
 */
function modelRoutes(idx, fromScreenIds) {
  const edges = new Map();
  for (const o of idx.owners) for (const tp of o.tps) {
    if (!tp.goesTo || !idx.byId.has(tp.goesTo)) continue;
    for (const sid of o.screens) { if (!edges.has(sid)) edges.set(sid, []); edges.get(sid).push({ tp, to: tp.goesTo }); }
  }
  const out = new Map(); const queue = [];
  for (const id of fromScreenIds) { out.set(id, []); queue.push(id); }
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    for (const e of edges.get(id) || []) {
      if (out.has(e.to)) continue;
      out.set(e.to, [...out.get(id), { press: e.tp.name, to: idx.byId.get(e.to).name || e.to, fromCode: true }]);
      queue.push(e.to);
    }
  }
  return out;
}

/**
 * @param {{map: any, idx: any, manual: any}} ctx from live.prepare()
 * @param {any} cmp compareExpected() over the team map plus this session
 * @param {{id?: string, route: string, dialog?: string|null, vw?: number|null}} here the tester's current state
 * @param {{limit?: number}} [opts]
 */
export function nextUp(ctx, cmp, here, opts = {}) {
  const limit = opts.limit ?? 5;
  const { map, idx } = ctx;
  const dist = distances(map, here);
  const hereScreens = idx.screensFor(here).map((s) => s.id);
  // Things that only exist in the other layout (a phone-width menu, say) are not "nearby": they need the window resized.
  const layout = idx.layoutOf(here);
  const other = layout === 'narrow' ? 'wide' : layout === 'wide' ? 'narrow' : null;
  const whenOf = new Map(idx.owners.map((o) => [o.id, o.when]));
  const elsewhereLayout = { layout: other, narrowBelow: idx.narrowBelow, touchpoints: 0, probes: 0, combos: 0, sequences: 0 };
  const viaCode = modelRoutes(idx, hereScreens);

  // nearest recorded state of each model screen
  const nearest = new Map();
  if (map) {
    for (const [id, x] of dist) {
      for (const s of idx.screensFor(map.states[id])) {
        const cur = nearest.get(s.id);
        // a state without a dialog on top is the better place to arrive at
        if (!cur || x.d < cur.d || (x.d === cur.d && cur.dialog && !map.states[id].dialog)) nearest.set(s.id, { d: x.d, id, dialog: !!map.states[id].dialog });
      }
    }
  }
  /** how to get to a model screen: a recorded route, else the code's, else nothing */
  const reach = (sid) => {
    const sc = idx.byId.get(sid);
    const address = sc && !/[:*]/.test(sc._route) ? sc._route : null;
    if (hereScreens.includes(sid)) return { distance: 0, steps: [], fromCode: false, address };
    const n = nearest.get(sid);
    if (n) return { distance: n.d, steps: legsTo(map, dist, n.id, idx), fromCode: false, address };
    const m = viaCode.get(sid);
    if (m) return { distance: m.length, steps: m, fromCode: true, address };
    return { distance: null, steps: [], fromCode: false, address };
  };
  const best = (sids) => {
    let pick = null; let r = null;
    for (const sid of sids) {
      const x = reach(sid);
      const better = !r || (x.distance !== null && (r.distance === null || x.distance < r.distance || (x.distance === r.distance && r.fromCode && !x.fromCode)));
      if (better) { pick = sid; r = x; }
    }
    return pick ? { sid: pick, ...r } : null;
  };

  // ---- open work, gathered per place ----
  const places = new Map();
  const at = (sid) => {
    if (!places.has(sid)) places.set(sid, { screen: sid, name: idx.byId.get(sid)?.name || sid, route: idx.byId.get(sid)?._route, open: { touchpoints: 0, probes: 0, combos: 0, variants: 0, changed: 0 }, examples: [] });
    return places.get(sid);
  };
  const note = (p, kind, example) => { p.open[kind]++; if (example && p.examples.length < 3 && !p.examples.includes(example)) p.examples.push(example); };
  const ownerScreens = new Map(idx.owners.map((o) => [o.id, o.screens]));
  // A dialog or menu that opens from most screens is not "at" any of them. Counting its controls under
  // whichever screen happens to be nearest made every place look like it had 200 things open.
  const everywhere = (ownerId) => (ownerScreens.get(ownerId) || []).length > 5;
  const shared = { open: { touchpoints: 0, probes: 0, combos: 0, variants: 0, changed: 0 }, examples: [] };
  const away = (ownerId) => !!other && whenOf.get(ownerId) === other;
  // a control whose code changed in this build is open again until someone presses it in a fresh session
  const owed = (t) => !t.tested || (t.changed && !t.retested);
  const kindOf = (t) => (t.changed && !t.retested ? 'changed' : 'touchpoints');
  for (const s of cmp.screens) for (const t of s.touchpoints) if (owed(t)) { if (away(s.id) || (other && t.when === other)) elsewhereLayout.touchpoints++; else note(at(s.id), kindOf(t), t.name); }
  for (const c of cmp.components) {
    const open = c.touchpoints.filter(owed);
    if (!open.length) continue;
    if (away(c.id)) { elsewhereLayout.touchpoints += open.length; continue; }
    if (everywhere(c.id)) { for (const t of open) note(shared, kindOf(t), t.dialog ? `${t.name} (in ${t.dialog})` : t.name); continue; }
    const b = best(ownerScreens.get(c.id) || []);
    if (b) for (const t of open) note(at(b.sid), kindOf(t), t.dialog ? `${t.name} (in ${t.dialog})` : t.name);
  }
  for (const [kind, list] of [['probes', cmp.probes || []], ['combos', cmp.combos || []]]) {
    for (const x of list) {
      if (x.seen) continue;
      if (away(x.owner)) { elsewhereLayout[kind]++; continue; }
      if (everywhere(x.owner)) { note(shared, /** @type {any} */ (kind), kind === 'probes' ? `${x.touch}: ${x.try}` : null); continue; }
      const b = best(ownerScreens.get(x.owner) || []);
      if (b) note(at(b.sid), /** @type {any} */ (kind), kind === 'probes' ? `${x.touch}: ${x.try}` : null);
    }
  }
  for (const v of cmp.variants || []) if (!v.seen && idx.byId.has(v.screen) && !away(v.screen)) note(at(v.screen), 'variants', null);

  const rank = (x) => (x.distance === null ? 1e6 : x.distance * 10 + (x.fromCode ? 5 : 0));
  const placeList = [...places.values()].map((p) => ({ ...p, total: p.open.touchpoints + p.open.probes + p.open.combos + p.open.variants + p.open.changed, here: hereScreens.includes(p.screen), ...reach(p.screen) }));
  // what changed in this build comes first, wherever it is; then nearest
  const elsewhere = placeList.filter((p) => !p.here).sort((a, b) => (b.open.changed ? 1 : 0) - (a.open.changed ? 1 : 0) || rank(a) - rank(b) || b.total - a.total);

  // ---- sequences nobody has finished: where each one starts ----
  const prio = { critical: 0, high: 1, medium: 2, normal: 2, low: 3 };
  const byId = new Map(idx.sequences.map((q) => [q.id, q]));
  const sequences = cmp.sequences.filter((q) => (q.status !== 'done' || (q.changed && !q.retested)) && byId.has(q.id)).filter((q) => {
    // a sequence with a step on a screen of the other layout cannot be walked in this window
    if (!byId.get(q.id).steps.some((st) => away(st.screen))) return true;
    elsewhereLayout.sequences++; return false;
  }).map((q) => {
    const first = byId.get(q.id).steps[0];
    const r = reach(first.screen);
    return { id: q.id, kind: q.kind, name: q.name, priority: q.priority, needs: q.needs, changed: !!(q.changed && !q.retested), total: q.total, start: { screen: idx.byId.get(first.screen)?.name || first.screen, touch: first.touch || null }, ...r };
  }).sort((a, b) => (b.changed ? 1 : 0) - (a.changed ? 1 : 0) || (prio[a.priority] ?? 2) - (prio[b.priority] ?? 2) || rank(a) - rank(b));

  return {
    here: placeList.find((p) => p.here) || null,
    places: elsewhere.slice(0, limit),
    placesTotal: elsewhere.length,
    unreachable: elsewhere.filter((p) => p.distance === null).length,
    sequences: sequences.slice(0, limit),
    sequencesTotal: sequences.length,
    // open work in dialogs and menus reachable from most screens
    shared: shared.open.touchpoints + shared.open.probes + shared.open.combos + shared.open.changed ? shared : null,
    // what is waiting in the other layout, if the model and the window width let us tell
    otherLayout: other && (elsewhereLayout.touchpoints || elsewhereLayout.probes || elsewhereLayout.combos || elsewhereLayout.sequences) ? elsewhereLayout : null,
  };
}
