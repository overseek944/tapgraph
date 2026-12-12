// Harness for trying hazards on the locally served Actual UI.
import { start } from '../serve.mjs';
import { launchBrowser, AGENT_PATH } from '<tapgraph>/src/crawler/explore.js';
export async function open({ demo = true, width = 1400, height = 900 } = {}) {
  const { s, url } = await start();
  const b = await launchBrowser();
  const c = await b.newContext({ viewport: { width, height } });
  await c.addInitScript({ path: AGENT_PATH });
  const p = await c.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  const dialogs = []; p.on('dialog', async (d) => { dialogs.push(d.message()); await d.accept(); });
  await p.goto(url);
  await p.getByRole('button', { name: demo ? 'Try the demo' : 'Start budgeting' }).click({ timeout: 60000 });
  await p.waitForURL(/budget/, { timeout: 60000 });
  await p.waitForTimeout(demo ? 6000 : 2500);
  const close = async () => { await b.close(); s.close(); };
  return { p, c, b, url, errs, dialogs, close };
}
/** what a tester could press right now */
export const els = async (p, filter) => (await p.evaluate(() => window.__tapgraph.snapshot())).elements.filter((e) => !filter || filter.test(`${e.role}|${e.name}`)).map((e) => `${e.role}|${e.name}|${e.region}${e.covered ? '|covered' : ''}`);
export const text = async (p, sel = 'body') => (await p.locator(sel).first().innerText()).replace(/\n{2,}/g, '\n');
