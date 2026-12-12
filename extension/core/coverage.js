// @ts-check
/**
 * Coverage + findings over a graph.
 *
 * Coverage levels (classic model-based testing "N-switch" coverage):
 *   states       every screen seen by a tester
 *   transitions  every single action walked            (0-switch)
 *   sequences    every pair of consecutive actions     (1-switch)
 * Flow bugs live in the third level: each action works alone, the
 * combination does not. Code coverage and transition coverage cannot see it.
 */

const isTested = (sources, by) => by.some((s) => sources[s] > 0);

/** @param {any} g @param {{testedBy?:string[]}} [opts] */
export function analyze(g, opts = {}) {
  const by = opts.testedBy || g.config?.testedBy || ['manual', 'playwright'];
  const ts = Object.values(g.transitions);
  const out = new Map();
  for (const t of ts) out.set(t.from, [...(out.get(t.from) || []), t]);

  const testedT = new Set(ts.filter((t) => isTested(t.sources, by)).map((t) => t.id));
  const testedS = new Set();
  const coveredPairs = new Set();
  for (const w of g.walks) {
    if (!by.includes(w.source)) continue;
    testedS.add(w.entry);
    w.steps.forEach((id, i) => {
      testedS.add(g.transitions[id].to);
      if (i > 0) coveredPairs.add(w.steps[i - 1] + '>' + id);
    });
  }
  const allPairs = [];
  for (const t1 of ts) for (const t2 of out.get(t1.to) || []) allPairs.push(t1.id + '>' + t2.id);

  // ---- findings ----
  const findings = [];
  const recipe = (r) => (r && g.walks[r.walk] ? g.walks[r.walk].steps.slice(0, r.steps) : undefined);
  const shortest = (list, field) => recipe(list.map((t) => t[field]).filter(Boolean).sort((a, b) => a.steps - b.steps)[0]);
  const byMessage = new Map();
  for (const t of ts) for (const m of t.errors) byMessage.set(m, [...(byMessage.get(m) || []), t]);
  for (const [m, group] of byMessage) {
    findings.push({
      kind: 'js-error', severity: 'high', transitions: group.map((t) => t.id), title: `JS error: ${m}`,
      detail: `Thrown after ${group.length === 1 ? 'one action' : group.length + ' different actions'}: ` +
        group.slice(0, 4).map((t) => `“${t.label}” on ${g.states[t.from].label}`).join(' · ') + (group.length > 4 ? ' · …' : ''),
      repro: shortest(group, 'errorRepro'),
    });
  }
  // What testers reported from the side panel. A person saw it: it outranks anything the tool noticed by itself.
  for (const b of g.bugs || []) {
    const t = b.after ? g.transitions[b.after] : null;
    findings.push({
      kind: 'reported', severity: 'high', transitions: t ? [t.id] : [], state: b.state,
      title: `Reported by a tester: ${b.title}`,
      detail: t ? `After “${t.label}” on ${g.states[t.from].label}${b.role ? `, signed in as ${b.role}` : ''}.` : `On ${g.states[b.state]?.label || 'an unknown screen'}.`,
      repro: t ? shortest([t], 'repro') : undefined,
    });
  }
  for (const t of ts) {
    const he = Object.keys(t.httpErrors);
    if (he.length) findings.push({ kind: 'http-error', severity: 'high', transitions: [t.id], title: `Request failed after “${t.label}” on ${g.states[t.from].label}`, detail: he.join(' · '), repro: shortest([t], 'errorRepro') });
  }
  // An address that shows the site menu and nothing else: the page never finished loading, or there is nothing on it.
  // Only meaningful once a site menu has been learned, and only when other addresses do have content.
  const withMain = (st) => (st.actions || []).some((a) => a.region !== 'chrome');
  const all = Object.values(g.states);
  if ((g.config?.chromeSigs || []).length >= 3 && all.filter(withMain).length >= 3) {
    for (const st of all) {
      if (st.dialog || withMain(st) || !(st.actions || []).length) continue;
      findings.push({ kind: 'blank-screen', severity: 'medium', transitions: [], state: st.id,
        title: `Nothing but the site menu at ${st.route || st.label}`,
        detail: `Every control on this address belongs to the site menu. Either the page did not finish loading (a spinner that never ends, an error nobody shows) or the address has no content. Open ${st.url || st.route || 'it'} and look.` });
    }
  }
  const merged = new Map(); // one finding per screen+action, whatever the context
  for (const v of g.variations || []) {
    const k = v.state + '|' + v.key;
    const m = merged.get(k) || merged.set(k, { ...v, targets: [], transitions: [] }).get(k);
    for (const x of v.targets) if (!m.targets.includes(x)) m.targets.push(x);
    for (const x of v.transitions) if (!m.transitions.includes(x)) m.transitions.push(x);
  }
  for (const v of merged.values()) {
    const from = g.states[v.state];
    findings.push({
      kind: 'varying-outcome', severity: 'medium', transitions: v.transitions, state: v.state,
      title: `“${v.label}” on ${from.label} does not always lead to the same place`,
      detail: 'Same screen, same visible context, same action, different result: ' + v.targets.map((id) => g.states[id].label).join('  |  ') +
        '. Something the user cannot see (earlier steps, stored data) decides the outcome. Check that each result is intended.',
      repro: shortest([v.transitions.map((id) => g.transitions[id]).sort((a, b) => a.count - b.count)[0]], 'repro'), // the rarest outcome
    });
  }
  // recipes shortened by `tapgraph minimise` (stored in the graph, keyed by what the finding is)
  if (g.minimal) for (const f of findings) {
    const id = f.kind === 'js-error' ? 'js-error|' + f.title : `${f.kind}|${g.transitions[f.transitions[0]]?.key}|${f.detail}`;
    if (g.minimal[id] && !g.minimal[id].flaky) f.minimal = g.minimal[id];
  }
  const observed = new Set(ts.map((t) => t.from + '|' + t.key));
  const untried = [];
  for (const s of Object.values(g.states)) {
    for (const a of s.actions) {
      if (a.external || a.role === 'textbox' || a.role === 'combobox') continue;
      if (!observed.has(s.id + '|' + a.key)) untried.push({ state: s.id, key: a.key, label: a.label });
    }
  }

  const bySource = {};
  for (const t of ts) for (const s of Object.keys(t.sources)) bySource[s] = (bySource[s] || 0) + 1;

  return {
    testedBy: by,
    summary: {
      states: { total: Object.keys(g.states).length, tested: testedS.size },
      transitions: { total: ts.length, tested: testedT.size },
      sequences: { total: allPairs.length, tested: allPairs.filter((p) => coveredPairs.has(p)).length },
      untriedActions: untried.length,
      transitionsBySource: bySource,
    },
    findings,
    untried,
    testedTransitions: [...testedT],
    testedStates: [...testedS],
    uncoveredPairs: allPairs.filter((p) => !coveredPairs.has(p)),
  };
}
