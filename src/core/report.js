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
    '',
    `Findings (${a.findings.length})`,
    ...a.findings.map((f) => `  [${f.severity}] ${f.title}\n      ${f.detail}` +
      (!f.repro ? '' : f.repro.length > 12 ? `\n      shortest recorded path: ${f.repro.length} steps (listed in the HTML report)`
        : `\n      shortest recorded path: ${f.repro.map((id) => verb(g.transitions[id])).join(' → ')}`)),
  ];
  return L.join('\n');
}
