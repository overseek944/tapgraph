// @ts-check
/**
 * Which parts of the code model does a set of changed files touch?
 *
 * The setup pass read the codebase unit by unit and wrote one part file per unit, so the chain is
 *   changed file → unit that contains it → the screens and components that unit's part describes,
 * plus anything in the model whose `source` cites a changed file (hazards carry file:line).
 * The result is a list a tester's panel can act on: "these controls changed in this build".
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));

/** files changed between a git ref and the working tree, relative to the repository root */
export function gitChangedFiles(dir, since) {
  const out = execFileSync('git', ['-C', dir, 'diff', '--name-only', since], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return out.split('\n').map((l) => l.trim()).filter(Boolean);
}

/**
 * @param {{files: string[], units: Array<{id: string, files: string[]}>, parts: Record<string, any>, model: any, since?: string, at?: string}} input
 *   units: unit id → its files (from the setup inventory); parts: unit id → that unit's part file
 */
export function changedFrom({ files, units, parts, model, since, at }) {
  const changed = new Set(files);
  const unitOf = new Map();
  for (const u of units) for (const f of u.files || []) unitOf.set(f, u.id);
  const hitUnits = new Set(); const outside = [];
  for (const f of files) { const u = unitOf.get(f); if (u) hitUnits.add(u); else outside.push(f); }

  // anything whose `source` cites a changed file ("src/cart.ts:22" → "src/cart.ts")
  const fileOf = (s) => String(s).replace(/:\d+(-\d+)?(,.*)?$/, '').trim();
  const cites = (src) => [src || []].flat().some((s) => changed.has(fileOf(s)));
  const owners = new Set(); let coarse = 0;
  for (const id of hitUnits) {
    const p = parts[id];
    for (const o of [...(p?.screens || []), ...(p?.components || [])]) {
      if (!o.id) continue;
      const src = [o.source || [], ...(o.touchpoints || []).map((t) => t.source || [])].flat();
      // A screen or component that names its files is in only if one of them changed. One that names
      // none is in whenever its unit changed: too many, never too few.
      if (!src.length) { owners.add(o.id); coarse++; } else if (cites(src)) owners.add(o.id);
    }
  }
  const known = new Set([...(model?.screens || []), ...(model?.components || [])].map((o) => o.id));
  for (const o of [...(model?.screens || []), ...(model?.components || [])]) if (cites(o.source) || (o.touchpoints || []).some((t) => cites(t.source))) owners.add(o.id);
  const hazards = (model?.hazards || []).filter((h) => cites(h.source)).map((h) => h.id);
  return {
    since: since || null,
    // sessions that started before this moment do not count as a re-test
    at: at || new Date().toISOString(),
    files: files.length,
    units: [...hitUnits],
    owners: [...owners].filter((id) => !model || known.has(id)),
    hazards,
    // how many of the owners are in only because their whole unit changed (they name no source files)
    coarse,
    // changed files no unit covers: tests, data, assets, or code the scan never saw
    outsideModel: outside,
  };
}

/** read the setup folder of a repository and build the change list for `files` */
export function changedForRepo(dir, files, { model = null, since, at } = {}) {
  const setup = join(dir, '.tapgraph', 'setup');
  if (!existsSync(join(setup, 'inventory.json'))) throw new Error(`no ${setup}/inventory.json: run "tapgraph code-scan ${dir}" and the setup first`);
  const inv = readJson(join(setup, 'inventory.json'));
  const queue = existsSync(join(setup, 'queue.json')) ? readJson(join(setup, 'queue.json')) : { units: [] };
  const ids = (queue.units || queue).map((u) => u.id);
  // the inventory lists units in the same order as the queue
  const units = (inv.units || []).map((u, i) => ({ id: u.id || ids[i], files: u.files || [] })).filter((u) => u.id);
  const parts = {};
  for (const u of units) { const f = join(setup, 'parts', u.id + '.json'); if (existsSync(f)) parts[u.id] = readJson(f); }
  return changedFrom({ files, units, parts, model, since, at });
}
