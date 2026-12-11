// Browser tests against the demo app. Need Chrome/Chromium; skipped when none can launch.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { startDemo } from '../examples/demo-app/server.js';
import { happyPath } from '../examples/demo-app/run-demo.js';
import { explore, launchBrowser } from '../src/crawler/explore.js';
import { buildGraph } from '../src/core/graph.js';
import { analyze } from '../src/core/coverage.js';

let canLaunch = true;
try { await (await launchBrowser()).close(); } catch { canLaunch = false; }
const opts = { skip: !canLaunch && 'no browser available', timeout: 180000 };
const tmp = mkdtempSync(join(tmpdir(), 'tapgraph-'));

test('playwright recorder: a scripted test becomes a walk through the graph', opts, async () => {
  const { server, url } = await startDemo(0);
  try {
    const trace = await happyPath(url, join(tmp, 'happy.json'));
    const g = buildGraph([trace]);
    const labels = g.walks[0].steps.map((id) => g.transitions[id].label);
    assert.deepEqual(labels.filter((l) => !l.startsWith('Type in')), ['Enamel mug (any of 6)', 'Add to cart', 'Cart (#)', 'Checkout', 'Sign in', 'Place order', 'View orders']);
    const order = Object.values(g.transitions).find((t) => t.label === 'Place order');
    assert.deepEqual(Object.keys(order.requests), ['POST /api/orders']);
    assert.equal(g.states[order.to].route, '#/confirmation');
  } finally { server.close(); }
});

test('crawler: explores the demo shop and reaches screens behind actions', opts, async () => {
  const { server, url } = await startDemo(0);
  try {
    const trace = await explore({ url, maxActions: 60, inputs: { coupon: 'SAVE10' } });
    const g = buildGraph([trace]);
    const routes = new Set(Object.values(g.states).map((s) => s.route));
    for (const r of ['/', '#/product/:id', '#/cart', '#/orders', '#/signin']) assert.ok(routes.has(r), 'missing ' + r);
    assert.equal(analyze(g).summary.transitions.tested, 0, 'crawling alone never counts as tested');
  } finally { server.close(); }
});

test('chrome extension: records a manual session end to end', opts, async (t) => {
  const ext = fileURLToPath(new URL('../extension', import.meta.url));
  let context;
  try {
    context = await chromium.launchPersistentContext(join(tmp, 'profile'), {
      headless: false, executablePath: process.env.TAPGRAPH_CHROME || '/usr/bin/google-chrome',
      args: ['--headless=new', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--no-sandbox'],
    });
  } catch (e) { return t.skip('cannot launch Chrome with an extension: ' + String(e.message).split('\n')[0]); }
  const { server, url } = await startDemo(0);
  try {
    const sw = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker', { timeout: 10000 }).catch(() => null);
    if (!sw) return t.skip('this Chrome build does not load unpacked extensions from the command line');
    const page = await context.newPage();
    await page.goto(url);
    await page.getByRole('link', { name: 'Enamel mug' }).waitFor();
    await sw.evaluate(async (u) => { const [tab] = await chrome.tabs.query({ url: u + '*' }); await self.startRecording(tab.id, { tester: 'e2e' }); }, url);
    await page.waitForTimeout(800);
    await page.getByRole('link', { name: 'Enamel mug' }).click();
    await page.waitForTimeout(700);
    await page.getByRole('button', { name: 'Add to cart' }).click();
    await page.waitForTimeout(700);
    await page.getByRole('link', { name: /Cart/ }).click();
    await page.waitForTimeout(900);
    const trace = await sw.evaluate(() => self.exportTrace());
    assert.equal(trace.source, 'manual');
    const g = buildGraph([trace]);
    assert.deepEqual(g.walks[0].steps.map((id) => g.transitions[id].label), ['Enamel mug (any of 6)', 'Add to cart', 'Cart (#)']);
    assert.equal(analyze(g).summary.transitions.tested, 3);
  } finally { server.close(); await context.close(); }
});

test('co-pilot side panel: live advice from the team map and the code model, with on-page marks', opts, async (t) => {
  const { readFileSync } = await import('node:fs');
  const ext = fileURLToPath(new URL('../extension', import.meta.url));
  const model = JSON.parse(readFileSync(new URL('../examples/demo-app/expected-model.json', import.meta.url), 'utf8'));
  const { server, url } = await startDemo(0);
  let context;
  try {
    const map = buildGraph([await happyPath(url, join(tmp, 'happy-map.json'))]);
    try {
      context = await chromium.launchPersistentContext(join(tmp, 'profile-panel'), {
        headless: false, executablePath: process.env.TAPGRAPH_CHROME || '/usr/bin/google-chrome',
        args: ['--headless=new', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--no-sandbox'],
      });
    } catch (e) { return t.skip('cannot launch Chrome with an extension'); }
    const sw = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker', { timeout: 10000 }).catch(() => null);
    if (!sw) return t.skip('this Chrome build does not load unpacked extensions from the command line');
    await sw.evaluate((data) => chrome.storage.local.set(data), { map, model });
    const page = await context.newPage();
    await page.goto(url);
    await page.getByRole('link', { name: 'Enamel mug' }).waitFor();
    await sw.evaluate(async (u) => { const [tab] = await chrome.tabs.query({ url: u + '*' }); await self.startRecording(tab.id, { tester: 'e2e' }); }, url);
    await page.waitForTimeout(700);
    const step = async (fn) => { await fn(); await page.waitForTimeout(650); };
    await step(() => page.getByRole('button', { name: 'Add to cart' }).first().click());
    await step(() => page.getByRole('link', { name: /Cart/ }).click());
    await step(() => page.getByPlaceholder('Coupon code').fill('SAVE10'));
    await step(() => page.getByRole('button', { name: 'Apply coupon' }).click());
    await step(() => page.getByRole('button', { name: 'Remove', exact: true }).click());

    const panel = await context.newPage();
    await panel.goto(`chrome-extension://${new URL(sw.url()).host}/panel.html`);
    await panel.getByText('You are on').waitFor({ timeout: 8000 });
    const text = await panel.locator('#main').innerText();
    assert.match(text, /YOU ARE IN THE MIDDLE OF[\s\S]*Coupon outlives the item it was applied to/i);
    assert.match(text, /press Continue shopping on Cart/);
    assert.match(text, /NEVER TESTED\s*Continue shopping/);          // nobody on the team has pressed it from the empty cart
    assert.match(text, /WHOLE APP, FROM THE CODE[\s\S]*\/4 risky sequences/i);
    await page.waitForTimeout(400);
    assert.ok(await page.locator('[data-tapgraph-overlay] > div').count() >= 1, 'untested touch points are outlined on the page');
    // finishing the risky sequence trips the planted bug, and the panel says so with steps
    await page.bringToFront();
    await step(() => page.getByRole('link', { name: 'Continue shopping' }).click());
    await step(() => page.getByRole('button', { name: 'Add to cart' }).first().click());
    await step(() => page.getByRole('link', { name: /Cart/ }).click());
    await panel.getByText('Something went wrong').waitFor({ timeout: 8000 });
    const after = await panel.locator('#main').innerText();
    assert.match(after, /Cannot read properties of undefined/);
    assert.match(after, /Copy bug report/);

    // The journal has every step. "Return here" starts over and presses the tester's own steps again,
    // stopping for the one thing it cannot do: typing.
    assert.match(after, /YOUR PATH · 8 steps/i);
    await panel.locator('[data-return]').nth(3).click();              // step 4: Click "Apply coupon"
    await panel.getByText('Your turn:').waitFor({ timeout: 15000 });
    assert.match(await panel.locator('#main').innerText(), /fill in “Coupon code”/);
    assert.equal(await page.locator('table tr').count(), 1, 'steps 1 and 2 were pressed again: the cart has the item');
    await page.getByPlaceholder('Coupon code').fill('SAVE10');
    await panel.locator('#replay-go').click();
    await page.getByText('Coupon SAVE10 applied').waitFor({ timeout: 8000 });
    await panel.getByText('Returning to an earlier point').waitFor({ state: 'detached', timeout: 8000 });
    assert.match(await panel.locator('#main').innerText(), /Remove[^\n]*\n[^\n]*\n?May also change: [^\n]*Checkout/);   // Remove changes cart.lines, which Checkout reads
  } finally { server.close(); if (context) await context.close(); }
});
