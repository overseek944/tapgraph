// @ts-check
/**
 * Test charters: short walks a manual tester can follow that cover the most
 * untested actions and untested action sequences.
 *
 * WHAT counts as covered is decided on the screen-level graph (g.transitions).
 * WHERE a tester can actually go is decided on the fine graph (g.fine: screen +
 * visible context), because every fine edge was really observed from exactly
 * that visible situation. A charter is a chain of observed edges, so it is
 * plausible, not guaranteed: hidden state can still change an outcome, and
 * when it does, that is a finding.
 *
 * Search: greedy. From wherever the charter is, breadth-first to the nearest
 * step that gains something, take it, repeat until the step budget is used.
 */

/** @param {any} g @param {any} analysis @param {{max?:number, maxSteps?:number, entry?:string}} [opts] */
export function suggest(g, analysis, opts = {}) {
  const max = opts.max ?? 8;
  const maxSteps = opts.maxSteps ?? 12;
  const entry = opts.entry || g.fine?.entries[0];
  if (!entry) return [];
  const T = g.transitions;
  const out = new Map();
  // Where one visible situation + one action has led to several places, hidden state is involved.
  // A charter only relies on the usual outcome; the rare ones are reported as findings with a recipe.
  const usual = new Map();
  for (const e of Object.values(g.fine.edges)) {
    const k = e.from + '|' + T[e.t].key;
    usual.set(k, Math.max(usual.get(k) || 0, e.count || 1));
  }
  for (const [key, e] of Object.entries(g.fine.edges)) {
    if (T[e.t].type !== 'back' && (e.count || 1) < usual.get(e.from + '|' + T[e.t].key)) continue;
    out.set(e.from, [...(out.get(e.from) || []), { ...e, key }]);
  }

  const tested = new Set(analysis.testedTransitions);
  const remT = new Set(Object.keys(T).filter((id) => !tested.has(id)));
  const remP = new Set(analysis.uncoveredPairs);
  const hot = new Set();
  for (const f of analysis.findings) for (const id of f.transitions) hot.add(id);

  const gain = (prevT, t) => {
    const fresh = remT.has(t); const seq = !!prevT && remP.has(prevT + '>' + t);
    return (fresh ? 3 : 0) + (seq ? 1 : 0) + (hot.has(t) && (fresh || seq) ? 3 : 0);
  };
  // Browser Back only makes sense right after a forward step, and returns to where that step began.
  const allowed = (node, e) => T[e.t].type !== 'back' || (node.prev && T[node.prev.t].type !== 'back' && node.prev.from === e.to && node.prev.from !== node.state);

  const nextLeg = (state, prev, budget) => {
    let frontier = [{ state, prev, path: /** @type {any[]} */ ([]) }];
    const seen = new Set();
    for (let depth = 0; depth < budget && frontier.length; depth++) {
      const next = [];
      let best = null;
      for (const node of frontier) {
        for (const e of out.get(node.state) || []) {
          if (!allowed(node, e)) continue;
          const g1 = gain(node.prev?.t, e.t);
          if (g1 > 0 && (!best || g1 > best.g)) best = { g: g1, path: [...node.path, e] };
          if (seen.has(e.key)) continue;
          seen.add(e.key);
          next.push({ state: e.to, prev: e, path: [...node.path, e] });
        }
      }
      if (best) return best.path;
      frontier = next;
    }
    return null;
  };

  const charters = [];
  for (let c = 0; c < max; c++) {
    let state = entry; let prev = null;
    const steps = [];
    let newT = 0; let newP = 0;
    while (steps.length < maxSteps) {
      const leg = nextLeg(state, prev, maxSteps - steps.length);
      if (!leg) break;
      for (const e of leg) {
        const fresh = remT.delete(e.t);
        const seq = !!prev && remP.delete(prev.t + '>' + e.t);
        if (fresh) newT++;
        if (seq) newP++;
        steps.push({ transition: e.t, label: e.label, mark: fresh ? 'new' : seq ? 'seq' : '' });
        prev = e; state = e.to;
      }
    }
    if (!newT && !newP) break;
    charters.push({ id: c + 1, entry: g.fine.screenOf[entry], steps, newTransitions: newT, newSequences: newP });
  }
  return charters;
}
