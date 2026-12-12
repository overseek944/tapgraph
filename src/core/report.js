// @ts-check
/** Human-readable output for testers: coverage summary, findings, charters. */

const pct = (a) => (a.total ? Math.round((a.tested / a.total) * 100) : 0);

const verb = (t) => (t.type === 'click' ? `Click “${t.label}”` : t.type === 'back' ? 'Press browser Back' : t.label);

export function chartersMarkdown(g, charters) {
  const L = ['# Test charters', '', 'Walk each charter from a fresh session. **NEW** = this action has never been tested from this screen. **SEQ** = the action is tested, but never right after the previous step.', ''];
  for (const c of charters) {
    L.push(`## Charter ${c.id} — ${c.newTransitions} untested actions, ${c.newSequences} untested sequences`, '', `Start at: **${g.states[c.entry].label}** (${g.states[c.entry].url})`, '');
    c.steps.forEach((s, i) => {
      const t = g.transitions[s.transition];
      const calls = Object.keys(t.requests);
      const tag = s.mark === 'new' ? ' `NEW`' : s.mark === 'seq' ? ' `SEQ`' : '';
      const warn = t.errors.length ? ` ⚠ seen error: ${t.errors[0]}` : Object.keys(t.httpErrors).length ? ` ⚠ seen ${Object.keys(t.httpErrors)[0]}` : '';
      L.push(`${i + 1}. ${verb({ ...t, label: s.label || t.label })} → expect **${g.states[t.to].label}**${calls.length ? ` (calls ${calls.join(', ')})` : ''}${tag}${warn}`);
    });
    L.push('');
  }
  if (!charters.length) L.push('Nothing left to suggest: every known transition and sequence is covered.');
  return L.join('\n');
}

export function summaryText(g, a) {
  const s = a.summary;
  const L = [
    `TapGraph — ${g.baseUrl}`,
    `  screens      ${s.states.tested}/${s.states.total} tested (${pct(s.states)}%)`,
    `  actions      ${s.transitions.tested}/${s.transitions.total} tested (${pct(s.transitions)}%)`,
    `  sequences    ${s.sequences.tested}/${s.sequences.total} tested (${pct(s.sequences)}%)`,
    `  never tried  ${s.untriedActions} touch points seen on screen but never used by anyone`,
    `  by source    ${Object.entries(s.transitionsBySource).map(([k, v]) => `${k}:${v}`).join('  ')}   (tested = ${a.testedBy.join(' + ')})`,
    // what the builder decided is not part of a screen's identity; wrong guesses are fixed in tapgraph.config.json
    ...((g.config?.chromeSigs || []).length ? [`  site menu    ${g.config.chromeSigs.length} controls seen on most addresses are kept as context, not as part of each screen`] : []),
    ...((g.config?.floatSigs || []).length ? [`  come and go  ${g.config.floatSigs.map((k) => k.split('|').slice(1).join('|') || k).slice(0, 8).join(', ')}${g.config.floatSigs.length > 8 ? `, +${g.config.floatSigs.length - 8}` : ''} (same address with and without them: context too)`] : []),
    ...((g.config?.dataDialogs || []).length ? [`  dialogs      ${g.config.dataDialogs.length} kind${g.config.dataDialogs.length === 1 ? '' : 's'} of dialog titled with data (same controls under three or more titles) ${g.config.dataDialogs.length === 1 ? 'is' : 'are each'} one dialog`] : []),
    '',
    `Findings (${a.findings.length})`,
    ...a.findings.map((f) => `  [${f.severity}] ${f.title}\n      ${f.detail}` +
      (f.minimal ? `\n      shortest way to see it (${f.minimal.steps.length} steps, replayed twice; the crawler needed ${f.minimal.from}): ${f.minimal.steps.join(' → ')}` : '') +
      (!f.repro || f.minimal ? '' : f.repro.length > 12 ? `\n      shortest recorded path: ${f.repro.length} steps (listed in the HTML report)`
        : `\n      shortest recorded path: ${f.repro.map((id) => verb(g.transitions[id])).join(' → ')}`)),
  ];
  return L.join('\n');
}

/**
 * Sign-off sheet for one build: is what matters tested, by the rules the team set?
 * Not a verdict on quality. It answers three questions a QA lead is asked before a release:
 * was everything that changed tested again, were the flows the business depends on walked,
 * and what did the testers find.
 * @param {any} g team graph @param {any} cmp compareExpected(graphs, model, {changed}) @param {any} a analyze(g)
 * @param {{changed?: number, critical?: number, high?: number, scenarios?: number, since?: string}} [rules] minimum percentages; `since` (ISO time) limits "who tested" to this build's sessions
 */
export function signoff(g, cmp, a, rules = {}) {
  const need = { changed: 100, critical: 100, high: 0, scenarios: 0, ...rules };
  const pct = (c) => (c && c.total ? Math.round((c.done / c.total) * 100) : 100);
  const s = cmp.summary;
  const crit = cmp.sequences.filter((q) => q.kind === 'journey' && q.priority === 'critical');
  const high = cmp.sequences.filter((q) => q.kind === 'hazard' && q.priority === 'high');
  const count = (list) => ({ total: list.length, done: list.filter((q) => q.status === 'done').length });
  const checks = [
    ...(s.changed ? [{ name: `Changed in this build${s.changedSince ? ` (since ${s.changedSince})` : ''} and tested again`, got: s.changed, min: need.changed }] : []),
    { name: 'Critical journeys walked', got: count(crit), min: need.critical },
    { name: 'High-risk sequences walked', got: count(high), min: need.high },
    { name: 'All scenarios', got: s.scenarios, min: need.scenarios },
  ].map((c) => ({ ...c, pct: pct(c.got), ok: pct(c.got) >= c.min }));
  const ready = checks.every((c) => c.ok);

  const fresh = (w) => !need.since || (w.at && w.at >= need.since);
  const people = new Map();
  for (const w of g.walks || []) {
    if (!['manual', 'playwright'].includes(w.source) || !fresh(w)) continue;
    const k = w.source === 'playwright' ? 'automated tests' : (w.tester || 'unnamed tester') + (w.role ? ` (as ${w.role})` : '');
    const p = people.get(k) || people.set(k, { sessions: new Set(), actions: 0 }).get(k);
    p.sessions.add(w.trace); p.actions += w.steps.length;
  }
  const reported = (a.findings || []).filter((f) => f.kind === 'reported');
  const errors = (a.findings || []).filter((f) => f.kind === 'js-error' || f.kind === 'http-error');

  const L = [`# Test sign-off${g.baseUrl ? ': ' + g.baseUrl : ''}`, '', `**${ready ? 'READY by the rules below' : 'NOT READY by the rules below'}**`, '',
    '| Check | Done | Required | |', '| --- | --- | --- | --- |',
    ...checks.map((c) => `| ${c.name} | ${c.got.done}/${c.got.total} (${c.pct}%) | ${c.min}% | ${c.ok ? 'ok' : '**short**'} |`), ''];
  const owedCh = s.changed ? [...cmp.screens, ...cmp.components].flatMap((o) => o.touchpoints.filter((t) => t.changed && !t.retested).map((t) => `- ${t.name} on ${o.name}${t.dialog ? ` (${t.dialog})` : ''}`)) : [];
  const owedSeq = cmp.sequences.filter((q) => q.changed && !q.retested).map((q) => `- [${q.kind}] ${q.name}`);
  if (owedCh.length || owedSeq.length) L.push('## Changed and not tested since', '', ...[...owedSeq, ...owedCh].slice(0, 80), ...(owedCh.length + owedSeq.length > 80 ? [`- … and ${owedCh.length + owedSeq.length - 80} more`] : []), '');
  const openCrit = crit.filter((q) => q.status !== 'done');
  if (openCrit.length) L.push('## Critical journeys not walked', '', ...openCrit.map((q) => `- ${q.name} (${q.done}/${q.total} steps)${q.needs ? `. Needs: ${q.needs}` : ''}`), '');
  const openHigh = high.filter((q) => q.status !== 'done');
  if (openHigh.length) L.push('## High-risk sequences not walked', '', ...openHigh.map((q) => `- ${q.name}${q.needs ? `. Needs: ${q.needs}` : ''}`), '');
  L.push('## What testers reported', '', ...(reported.length ? reported.map((f) => `- ${f.title.replace(/^Reported by a tester: /, '')}. ${f.detail}`) : ['Nothing was reported from the side panel.']), '');
  if (errors.length) L.push('## Errors the tool saw (nobody may have noticed)', '', ...errors.slice(0, 30).map((f) => `- ${f.title}. ${f.detail}`), '');
  L.push('## Who tested', '', ...(people.size ? [...people].map(([k, p]) => `- ${k}: ${p.sessions.size} session${p.sessions.size > 1 ? 's' : ''}, ${p.actions} actions`) : ['No tester or test sessions in this map.']), '');
  L.push('_Counts come from recorded sessions and from the scenario list built from the code. A scenario done is a scenario exercised, not a guarantee that its result was checked._');
  return { ready, checks, markdown: L.join('\n') };
}
