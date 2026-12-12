// Harness for hazards that need the sync server (http://127.0.0.1:5007, started separately).
import { launchBrowser, AGENT_PATH } from '<tapgraph>/src/crawler/explore.js';
export const SERVER = 'http://127.0.0.1:5007';
export const PW = 'tapgraph-trial-pw';   // throwaway password for a throwaway local server
export async function openServer({ width = 1400, height = 900, log = false } = {}) {
  const b = await launchBrowser();
  const c = await b.newContext({ viewport: { width, height } });
  await c.addInitScript({ path: AGENT_PATH });
  const p = await c.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  const dialogs = []; p.on('dialog', async (d) => { dialogs.push(d.message()); await d.accept(); });
  const reqs = []; c.on('request', (r) => { if (/127\.0\.0\.1:50\d\d\/(account|sync|admin)/.test(r.url())) reqs.push(`${r.method()} ${new URL(r.url()).host}${new URL(r.url()).pathname}`); });
  await p.goto(SERVER);
  await p.waitForTimeout(5000);
  if (log) console.log('at', p.url());
  if (/bootstrap/.test(p.url())) {
    const pw = p.locator('input[type=password]');
    await pw.nth(0).fill(PW); await pw.nth(1).fill(PW);
    await p.getByRole('button', { name: 'OK' }).click(); await p.waitForTimeout(3000);
  }
  if (/login/.test(p.url())) {
    await p.locator('input[type=password]').first().fill(PW);
    await p.getByRole('button', { name: 'Sign in' }).click(); await p.waitForTimeout(3000);
  }
  await p.getByRole('button', { name: /Create new file|Start budgeting/ }).first().waitFor({ timeout: 30000 }).catch(() => {});
  if (log) console.log('after auth', p.url());
  return { p, c, b, errs, dialogs, reqs, close: () => b.close() };
}
export const els = async (p, filter) => (await p.evaluate(() => window.__tapgraph.snapshot())).elements.filter((e) => !filter || filter.test(`${e.role}|${e.name}`)).map((e) => `${e.role}|${e.name}${e.covered ? '|covered' : ''}`);
export const text = async (p, sel = 'body') => (await p.locator(sel).first().innerText()).replace(/\n{2,}/g, '\n');
