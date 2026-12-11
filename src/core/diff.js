// @ts-check
/**
 * Diff two graphs (e.g. last release vs this build) to list flow changes:
 * screens that appeared/disappeared/changed and actions whose destination or
 * behind-the-scenes requests changed. State ids are hashes of the full element
 * set, so states are matched by route+dialog and element overlap, not by id.
 */

const jaccard = (a, b) => {
  const A = new Set(a); const B = new Set(b);
  let i = 0;
  for (const x of A) if (B.has(x)) i++;
  return i / (A.size + B.size - i || 1);
};

/** @param {any} base @param {any} head */
export function diffGraphs(base, head) {
  const bs = Object.values(base.states); const hs = Object.values(head.states);
  /** base state id -> head state id */
  const map = new Map();
  const takenHead = new Set();
  for (const s of bs) if (head.states[s.id]) { map.set(s.id, s.id); takenHead.add(s.id); }
  const changedStates = [];
  for (const s of bs) {
    if (map.has(s.id)) continue;
    let best = null;
    for (const h of hs) {
      if (takenHead.has(h.id) || h.route !== s.route || (h.dialog || '') !== (s.dialog || '')) continue;
      const j = jaccard(s.keys, h.keys);
      if (j >= 0.5 && (!best || j > best.j)) best = { h, j };
    }
    if (best) {
      map.set(s.id, best.h.id); takenHead.add(best.h.id);
      changedStates.push({
        base: s.id, head: best.h.id, label: best.h.label,
        added: best.h.keys.filter((k) => !s.keys.includes(k)), removed: s.keys.filter((k) => !best.h.keys.includes(k)),
      });
    }
  }
  const removedStates = bs.filter((s) => !map.has(s.id)).map((s) => ({ id: s.id, label: s.label, route: s.route }));
  const addedStates = hs.filter((h) => !takenHead.has(h.id)).map((s) => ({ id: s.id, label: s.label, route: s.route }));

  const group = (g, mapId) => {
    const m = new Map();
    for (const t of Object.values(g.transitions)) {
      const k = mapId(t.from) + '|' + t.key;
      if (!m.has(k)) m.set(k, { from: t.from, key: t.key, label: t.label, to: new Set(), requests: new Set(), errors: new Set() });
      const e = m.get(k);
      e.to.add(mapId(t.to));
      Object.keys(t.requests).forEach((r) => e.requests.add(r));
      t.errors.forEach((r) => e.errors.add(r));
      Object.keys(t.httpErrors).forEach((r) => e.errors.add(r));
    }
    return m;
  };
  const B = group(base, (id) => map.get(id) || 'gone:' + id);
  const H = group(head, (id) => id);
  const name = (g, id) => g.states[id]?.label || id;
  const setDiff = (a, b) => [...a].filter((x) => !b.has(x));

  const changedActions = []; const removedActions = []; const addedActions = [];
  for (const [k, b] of B) {
    const h = H.get(k);
    const from = name(base, b.from);
    if (!h) { removedActions.push({ from, label: b.label }); continue; }
    const toGone = setDiff(b.to, h.to); const toNew = setDiff(h.to, b.to);
    const reqGone = setDiff(b.requests, h.requests); const reqNew = setDiff(h.requests, b.requests);
    const errNew = setDiff(h.errors, b.errors);
    if (toGone.length || toNew.length || reqGone.length || reqNew.length || errNew.length) {
      changedActions.push({
        from, label: b.label,
        destinationWas: toGone.map((id) => name(head, id.replace('gone:', '')) || name(base, id.replace('gone:', ''))),
        destinationNow: toNew.map((id) => name(head, id)),
        requestsRemoved: reqGone, requestsAdded: reqNew, newErrors: errNew,
      });
    }
  }
  for (const [k, h] of H) if (!B.has(k)) addedActions.push({ from: name(head, h.from), label: h.label });

  return { addedStates, removedStates, changedStates, addedActions, removedActions, changedActions };
}

export function diffMarkdown(d) {
  const L = ['# Flow diff', ''];
  const sec = (title, items, fmt) => { if (items.length) { L.push(`## ${title} (${items.length})`, '', ...items.map(fmt), ''); } };
  sec('Actions that behave differently', d.changedActions, (a) => {
    const bits = [];
    if (a.destinationWas.length || a.destinationNow.length) bits.push(`destination: ${a.destinationWas.join(', ') || '—'} → ${a.destinationNow.join(', ') || '—'}`);
    if (a.requestsAdded.length) bits.push(`now calls ${a.requestsAdded.join(', ')}`);
    if (a.requestsRemoved.length) bits.push(`no longer calls ${a.requestsRemoved.join(', ')}`);
    if (a.newErrors.length) bits.push(`NEW ERRORS: ${a.newErrors.join(' · ')}`);
    return `- **${a.label}** on *${a.from}* — ${bits.join('; ')}`;
  });
  sec('New screens', d.addedStates, (s) => `- ${s.label} (${s.route})`);
  sec('Removed screens', d.removedStates, (s) => `- ${s.label} (${s.route})`);
  sec('Changed screens', d.changedStates, (s) => `- ${s.label}: +[${s.added.join(', ')}] −[${s.removed.join(', ')}]`);
  sec('New actions', d.addedActions, (a) => `- ${a.label} on *${a.from}*`);
  sec('Removed actions', d.removedActions, (a) => `- ${a.label} on *${a.from}*`);
  if (L.length === 2) L.push('No flow changes detected.');
  return L.join('\n');
}
