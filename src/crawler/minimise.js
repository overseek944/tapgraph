// @ts-check
/**
 * Shorten the recipes of errors the crawler found.
 *
 * A crawler reaches an error after dozens of unrelated presses; a tester needs the handful that matter.
 * Delta debugging: replay the recipe from a fresh session with pieces left out, and keep every
 * shortening after which the last press still produces the same error. The last press always stays.
 * A candidate in which some step is no longer on screen simply fails.
 */
import { buildGraph } from '../core/graph.js';
import { analyze } from '../core/coverage.js';
import { explore, launchBrowser } from './explore.js';

/**
 * Delta debugging (ddmin): the smallest sub-list this can find for which `holds` is still true.
 * Tries dropping chunks, halves the chunk size down to single items, stops when `more()` says the budget is spent.
 * @template T
 * @param {T[]} items @param {(rest: T[]) => Promise<boolean>} holds @param {() => boolean} [more]
 * @returns {Promise<T[]>}
 */
export async function ddmin(items, holds, more = () => true) {
  let keep = items.slice();
  let n = 2;
  while (keep.length >= 1 && more()) {
    const size = Math.ceil(keep.length / n);
    let cut = false;
    for (let start = 0; start < keep.length && more(); start += size) {
      const rest = [...keep.slice(0, start), ...keep.slice(start + size)];
      if (await holds(rest)) { keep = rest; n = Math.max(n - 1, 2); cut = true; break; }
    }
    if (!cut) { if (size <= 1) break; n = Math.min(n * 2, keep.length); }
  }
  return keep;
}

const keyOf = (t) => (t.type === 'back' ? 'nav|back' : t.type === 'fill' ? 'nav|fill' : t.key);
/** a stable name for a finding across graph rebuilds */
export const findingId = (f, g) => (f.kind === 'js-error' ? 'js-error|' + f.title : `${f.kind}|${g.transitions[f.transitions[0]]?.key}|${f.detail}`);

/**
 * @param {{url: string, graph: any, maxReplays?: number, headless?: boolean, log?: (s: string) => void, session?: any}} opts
 *   session: crawler options to start every replay the same way the crawl did (storageState, setup, resetUrl, inputs, deny)
 * @returns {Promise<Record<string, {keys: string[], steps: string[], from: number, verifiedRuns: number, flaky?: boolean}>>}
 */
export async function minimise(opts) {
  const { url, graph: g, maxReplays = 150, log = () => {} } = opts;
  const findings = analyze(g).findings.filter((f) => (f.kind === 'js-error' || f.kind === 'http-error') && f.repro && f.repro.length > 1);
  const browser = await launchBrowser({ headless: opts.headless !== false });
  const out = {};
  let replays = 0;
  try {
    for (const f of findings) {
      const steps = f.repro.map((id) => g.transitions[id]);
      const keys = steps.map(keyOf);
      const want = f.kind === 'js-error' ? { msg: f.title.replace(/^JS error: /, '') } : { failed: Object.keys(steps[steps.length - 1].httpErrors) };
      /** does pressing these keys (indexes into the recipe) end in the same error? */
      const test = async (idx) => {
        if (replays >= maxReplays) return false;
        replays++;
        const cand = idx.map((i) => keys[i]);
        const trace = await explore({ ...(opts.session || {}), url, replay: cand, browser, pairs: false, maxActions: cand.length + 2 }).catch(() => null);
        if (!trace || trace.meta.replayed !== cand.length) return false;
        const rg = buildGraph([trace], g.config);
        const walk = rg.walks[rg.walks.length - 1];
        const last = walk && walk.steps.length ? rg.transitions[walk.steps[walk.steps.length - 1]] : null;
        if (!last) return false;
        return want.msg ? last.errors.includes(want.msg) : want.failed.every((x) => x in last.httpErrors);
      };
      const all = keys.map((_, i) => i);
      const id = findingId(f, g);
      if (!(await test(all))) { out[id] = { keys, steps: steps.map((t) => t.label), from: keys.length, verifiedRuns: 0, flaky: true }; log(`  ${f.title}: the recorded ${keys.length}-step recipe did not reproduce; left as it is`); continue; }
      // everything but the last press may go
      const tail = all[all.length - 1];
      const keep = await ddmin(all.slice(0, -1), (rest) => test([...rest, tail]), () => replays < maxReplays);
      const final = [...keep, tail];
      let ok = 0; for (let i = 0; i < 2; i++) if (await test(final)) ok++;
      const res = ok === 2 ? final : all;
      out[id] = { keys: res.map((i) => keys[i]), steps: res.map((i) => steps[i].label), from: keys.length, verifiedRuns: ok, ...(ok === 2 ? {} : { flaky: true }) };
      log(`  ${f.title}: ${keys.length} steps -> ${out[id].steps.length}${ok === 2 ? '' : ' (not stable when shortened; kept the long one)'}  [${replays} replays so far]`);
    }
  } finally { await browser.close(); }
  return out;
}
