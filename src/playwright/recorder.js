// @ts-check
/**
 * Record what an existing Playwright test actually walks, in TapGraph's trace
 * format, so automated coverage shows up on the same map as manual coverage.
 *
 *   import { attachRecorder } from 'tapgraph/playwright';
 *   const rec = await attachRecorder(context, { baseUrl });   // before the first goto
 *   ... run the test ...
 *   await rec.save('traces/checkout.spec.json', page);
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { AGENT_PATH } from '../crawler/explore.js';

/**
 * @param {import('playwright-core').BrowserContext} context
 * @param {{baseUrl?:string, source?:string, meta?:any, id?:string}} [opts]
 */
export async function attachRecorder(context, opts = {}) {
  const trace = {
    version: 1, id: opts.id || 'pw-' + Date.now().toString(36), source: opts.source || 'playwright',
    startedAt: new Date().toISOString(), baseUrl: opts.baseUrl || '', meta: opts.meta || {}, events: /** @type {any[]} */ ([]),
  };
  await context.exposeBinding('__tapgraphEmit', (_source, ev) => { trace.events.push(ev); });
  await context.addInitScript(() => { window['__tapgraphAutoStart'] = true; });
  await context.addInitScript({ path: AGENT_PATH });
  return {
    trace,
    /** @param {string} file @param {import('playwright-core').Page} [page] pass the page so the last action can settle */
    async save(file, page) {
      if (page) { await page.evaluate(() => window['__tapgraph']?.settle()).catch(() => {}); await page.waitForTimeout(500); }
      if (!trace.baseUrl && page) trace.baseUrl = new URL(page.url()).origin + '/';
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(trace));
      return trace;
    },
  };
}
