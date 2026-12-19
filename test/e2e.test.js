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
import { summaryText } from '../src/core/report.js';

let canLaunch = true;
try { await (await launchBrowser()).close(); } catch { canLaunch = false; }
const opts = { skip: !canLaunch && 'no browser available', timeout: 180000 };
const tmp = mkdtempSync(join(tmpdir(), 'tapgraph-'));
// Chrome that can load an unpacked extension: an explicit path, Chrome for Testing where present, else Playwright's own Chromium.
const { existsSync } = await import('node:fs');
const chromePath = process.env.TAPGRAPH_CHROME || (existsSync('/usr/bin/google-chrome') && !process.env.CI ? '/usr/bin/google-chrome' : '');
const EXT_BROWSER = chromePath ? { executablePath: chromePath } : { channel: 'chromium' };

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
    // addresses the code model knows are opened directly, even when the click budget is far too small to get there
    const tiny = await explore({ url, maxActions: 2, pairs: false, deepLinks: ['#/confirmation', '#/orders'] });
    const seen = new Set(Object.values(buildGraph([tiny]).states).map((s) => s.route));
    assert.ok(seen.has('#/confirmation') && seen.has('#/orders'), 'deep links were opened: ' + [...seen].join(', '));
    // a narrow window is recorded as such, so layouts can be told apart
    const phone = await explore({ url, maxActions: 2, pairs: false, width: 390 });
    assert.ok(phone.events.filter((e) => e.t === 'snapshot').every((e) => e.snap.vw === 390), 'snapshots carry the window width');
    // and with a real budget they are not left for the end: each address gets a share of the presses
    const shared = await explore({ url, maxActions: 40, pairs: false, deepLinks: ['#/orders', '#/cart'] });
    const sg = buildGraph([shared]);
    const firstFrom = (route) => sg.walks.findIndex((w) => sg.states[w.entry]?.route === route && w.steps.length > 0);
    assert.ok(firstFrom('#/orders') > 0 && firstFrom('#/cart') > 0, 'the crawler pressed things starting from each opened address: ' + sg.walks.map((w) => sg.states[w.entry]?.route + ':' + w.steps.length).join(' '));
  } finally { server.close(); }
});

test('minimise: a 40-step crawler recipe for an error becomes the few presses that matter', { ...opts, timeout: 420000 }, async () => {
  const { ddmin, minimise, shortcut } = await import('../src/crawler/minimise.js');
  // the map's own shortest route: a 3-step wander from a to d is one recorded press away, and browser back is never used
  const tr = (from, key, to, extra = {}) => ({ from, key, to, type: 'click', count: 1, ...extra });
  const small = { transitions: { 1: tr('a', 'x', 'b'), 2: tr('b', 'y', 'c'), 3: tr('c', 'z', 'd'), 4: tr('a', 'q', 'd'), 5: tr('d', 'nav|back', 'e', { type: 'back' }) } };
  assert.deepEqual(shortcut(small, 'a', 'd').map((t) => t.key), ['q']);
  assert.deepEqual(shortcut(small, 'b', 'd').map((t) => t.key), ['y', 'z']);
  assert.equal(shortcut(small, 'a', 'e'), null, 'only reachable by browser back');
  assert.deepEqual(shortcut(small, 'c', 'c'), []);
  // the search itself, without a browser: only 3 and 7 matter, in that order
  let asked = 0;
  const kept = await ddmin([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], async (r) => { asked++; return r.includes(3) && r.includes(7); });
  assert.deepEqual(kept, [3, 7]);
  assert.ok(asked < 40, `ddmin asked ${asked} times`);
  assert.deepEqual(await ddmin([1, 2, 3, 4], async () => true, () => false), [1, 2, 3, 4], 'no budget, nothing removed');

  const { server, url } = await startDemo(0);
  try {
    const trace = await explore({ url, maxActions: 200, inputs: { coupon: 'SAVE10' } });
    const g = buildGraph([trace]);
    const before = analyze(g).findings.find((f) => f.kind === 'js-error');
    assert.ok(before && before.repro.length > 20, 'the crawler found the planted error the long way round');
    g.minimal = await minimise({ url, graph: g, maxReplays: 120, session: { inputs: { coupon: 'SAVE10' } } });
    const f = analyze(g).findings.find((x) => x.kind === 'js-error');
    assert.ok(f.minimal, 'the finding carries its short recipe');
    assert.equal(f.minimal.verifiedRuns, 2);
    assert.ok(f.minimal.steps.length <= 12 && f.minimal.steps.length < before.repro.length / 2, `${before.repro.length} -> ${f.minimal.steps.length}`);
    assert.equal(f.minimal.steps[f.minimal.steps.length - 1], g.transitions[before.repro[before.repro.length - 1]].label, 'the last press is kept');
    assert.match(summaryText(g, analyze(g)), /shortest way to see it \(\d+ steps, replayed twice/);
  } finally { server.close(); }
});

test('crawler session setup: saved login, login hook, backend reset per session, role label', opts, async () => {
  const { saveLogin } = await import('../src/crawler/login.js');
  const { server, url } = await startDemo(0);
  const signedIn = (trace) => trace.events.find((e) => e.t === 'snapshot').snap.elements.some((e) => e.name === 'Sign out');
  try {
    // 1. a person signs in once (scripted here), the login is saved, the crawl starts signed in
    const state = join(tmp, 'state.json');
    await saveLogin({ url, out: state, headless: true, until: async (page) => {
      await page.getByRole('button', { name: 'Sign in' }).click();
      await page.getByLabel('Email').fill('qa@example.com'); await page.getByLabel('Password').fill('x');
      await page.locator('#signin').getByRole('button', { name: 'Sign in' }).click();
      await page.getByRole('button', { name: 'Sign out' }).waitFor();
    } });
    const a = await explore({ url, maxActions: 6, storageState: state, resetUrl: url + 'api/reset', role: 'customer' });
    assert.ok(signedIn(a), 'crawl with a saved login starts signed in');
    assert.equal(a.meta.role, 'customer');
    assert.equal((await (await fetch(url + 'api/resets')).json()).resets, 1, 'the backend was reset once for the one session');
    // 2. or a login hook that runs in every fresh session; what it does is not part of the walk
    const b = await explore({ url, maxActions: 6, setup: fileURLToPath(new URL('../examples/demo-app/crawl-setup.mjs', import.meta.url)) });
    assert.ok(signedIn(b), 'crawl with a setup hook starts signed in');
    const g = buildGraph([b]);
    assert.ok(!Object.values(g.transitions).some((t) => t.label === 'Sign in'), 'the hook\'s own clicks are not recorded as crawler actions');
  } finally { server.close(); }
});

test('chrome extension: records a manual session end to end', opts, async (t) => {
  const ext = fileURLToPath(new URL('../extension', import.meta.url));
  let context;
  try {
    context = await chromium.launchPersistentContext(join(tmp, 'profile'), {
      headless: false, ...EXT_BROWSER,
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
        headless: false, ...EXT_BROWSER,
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
    assert.match(text, /SCENARIOS IN PROGRESS[\s\S]*Coupon outlives the item it was applied to/i);
    // every step of the scenario, done ones ticked and the next one marked, not only the next press
    assert.match(text, /✓\s*Press Apply coupon on Cart[\s\S]*✓\s*Press Remove[\s\S]*➜\s*Open Continue shopping[\s\S]*Press Add to cart on Products/);
    assert.match(text, /WHAT TO CHECK[\s\S]*A blank or stale page is the bug/i);
    assert.match(text, /NOT TESTED\s*Continue shopping/);          // nobody on the team has pressed it from the empty cart
    assert.match(text, /WHOLE APP, FROM THE CODE[\s\S]*Risky scenarios\s*\d+\/4/i);
    // the tester ticks the situation in front of them: the empty cart is one of the cart's three variants
    assert.match(text, /Page states\s*0\/5/);
    await panel.locator('button.chip', { hasText: 'empty' }).click();
    await panel.locator('button.chip.on', { hasText: 'empty' }).waitFor({ timeout: 5000 });
    assert.match(await panel.locator('#main').innerText(), /Page states\s*1\/5/);
    // "Where next": the nearest places with something untested, and how to get there from the empty cart
    assert.match(text, /WHERE NEXT[\s\S]*steps? away/i);
    await panel.locator('[data-guide]').first().click();
    await panel.getByText('Guiding you to').waitFor({ timeout: 5000 });
    assert.match(await panel.locator('#main').innerText(), /GUIDING YOU TO[\s\S]*press /i);
    await panel.locator('#guide-stop').click();
    await panel.getByRole('heading', { name: 'Where next' }).waitFor({ timeout: 5000 });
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
    assert.match(after, /YOUR STEPS · 8/i);
    await panel.locator('[data-return]').nth(3).click();              // step 4: Click "Apply coupon"
    await panel.getByText('Your turn:').waitFor({ timeout: 15000 });
    assert.match(await panel.locator('#main').innerText(), /fill in “Coupon code”/);
    assert.equal(await page.locator('table tr').count(), 1, 'steps 1 and 2 were pressed again: the cart has the item');
    await page.getByPlaceholder('Coupon code').fill('SAVE10');
    await panel.locator('#replay-go').click();
    await page.getByText('Coupon SAVE10 applied').waitFor({ timeout: 8000 });
    await panel.getByText('Returning to an earlier point').waitFor({ state: 'detached', timeout: 8000 });
    const back = await panel.locator('#main').innerText();
    assert.match(back, /Add one[^\n]*\n[^\n]*\n?May also change: [^\n]*Checkout/);   // Add one changes cart.lines, which Checkout reads
    assert.match(back, /Started over from the first page/);                         // the restart is part of the record, not blamed on the last click

    // A teammate's exported trace can be opened and returned to: the bug report IS the reproduction.
    const exported = join(tmp, 'teammate.trace.json');
    (await import('node:fs')).writeFileSync(exported, JSON.stringify(await sw.evaluate(() => self.exportTrace())));
    await panel.locator('#file-path').setInputFiles(exported);
    await panel.getByText('Saved path · teammate').waitFor({ timeout: 5000 });
    await panel.locator('[data-return-saved]').nth(1).click();          // step 2 of their path: Add to cart, then Cart
    await page.getByRole('button', { name: 'Apply coupon' }).waitFor({ timeout: 15000 });
    assert.equal(await page.locator('table tr').count(), 1);

    // Things to try on one control, written from the code behind it. Only the tester can tick them.
    await panel.getByText('Type save10 in lower case').waitFor({ timeout: 10000 });
    assert.match(await panel.locator('#main').innerText(), /Inputs to try\s*0\/3/);
    await panel.locator('.probe', { hasText: 'Type save10 in lower case' }).locator('button').click();
    await panel.locator('.probe.seen', { hasText: 'Type save10 in lower case' }).waitFor({ timeout: 5000 });
    assert.match(await panel.locator('#main').innerText(), /Inputs to try\s*1\/3/);
    // A form whose controls have options: every pair of values, in the fewest rows (3 x 2 = 6 here).
    await page.bringToFront();
    await page.getByRole('button', { name: 'Checkout' }).click();
    await page.waitForTimeout(600);
    if (await page.getByLabel('Email').count()) { await page.getByLabel('Email').fill('qa@example.com'); await page.getByLabel('Password').fill('x'); await page.locator('#signin button').click(); }
    await page.getByRole('button', { name: 'Place order' }).waitFor({ timeout: 8000 });
    await panel.getByText(/Combinations to try · Order · 6 of 6 left/i).waitFor({ timeout: 10000 });
    const co = await panel.locator('#main').innerText();
    assert.match(co, /Press it twice quickly/);                        // Place order has no in-flight guard, says the model
    assert.match(co, /Standard\s+off|Standard\s+on/);
    await panel.locator('table.combo button').first().click();
    await panel.getByText(/Combinations to try · Order · 5 of 6 left/i).waitFor({ timeout: 5000 });

    // Report a bug: one line from the tester; steps, requests, errors, a picture and the replayable session come with it.
    await panel.locator('#bugbox > summary').click();
    await panel.locator('#bug-title').fill('Checkout shows no total');
    await panel.locator('#bug-download').click();
    await panel.getByText(/Saved bug-[^ ]+\.md, \.png and \.trace\.json/).waitFor({ timeout: 10000 });
    const md = await panel.evaluate(() => window.__lastBug);
    assert.match(md, /^# Checkout shows no total/);
    assert.match(md, /## Steps to reproduce[\s\S]*Click “Checkout”/);
    assert.match(md, /Screenshot: `bug-/);
    await panel.getByText('Bug reported: Checkout shows no total').waitFor({ timeout: 8000 });   // it is part of the session now

    // A shared hub: the panel connects with the team token, and shows a teammate who is testing at the same time.
    const { startServer } = await import('../src/server/serve.js');
    const hub = await startServer({ port: 0, token: 'sesame', map, model, tracesDir: join(tmp, 'hub') });
    try {
      await panel.locator('#setup > summary').click();
      await panel.locator('#server').fill(hub.url);
      await panel.locator('#connect').click();
      await panel.getByText(/needs the team token/).waitFor({ timeout: 5000 });          // no token, no entry
      await panel.locator('#token').fill('sesame');
      await panel.locator('#connect').click();
      await panel.getByText(/^Connected\./).waitFor({ timeout: 8000 });
      await page.getByLabel('Gift wrap').check();                                           // my next action reaches the hub
      await page.waitForTimeout(900);
      const mate = { url: url + '#/orders', title: 'Tiny Shop', headings: ['Orders'], hasH1: true, elements: [{ i: 0, role: 'link', name: 'Continue shopping', struct: 'a', region: 'main' }] };
      const res = await fetch(hub.url + '/events', { method: 'POST', headers: { 'content-type': 'application/json', 'x-tapgraph-token': 'sesame' }, body: JSON.stringify({ session: { id: 'mate-1', baseUrl: url, meta: { tester: 'Ravi', role: 'customer' } }, events: [{ t: 'snapshot', snap: mate, ts: Date.now() }] }) });
      assert.equal(res.status, 200);
      await panel.getByText(/Testing right now · 2 people/i).waitFor({ timeout: 10000 });
      assert.match(await panel.locator('#main').innerText(), /Ravi as customer is on Orders/);
      const tm = await (await fetch(hub.url + '/team', { headers: { 'x-tapgraph-token': 'sesame' } })).json();
      assert.equal(tm.testers.length, 2, 'the hub has my session and the teammate');
    } finally { hub.close(); }

    // Only the site recording started on is recorded: the same tab on another site adds nothing, and the panel says so.
    await page.bringToFront();
    await page.goto(url.replace('localhost', '127.0.0.1'));          // same app, but another origin to the browser
    await page.getByRole('link', { name: 'Enamel mug' }).waitFor();
    await page.waitForTimeout(800);
    const before = (await sw.evaluate(() => self.exportTrace())).events.length;
    await page.getByRole('link', { name: 'Enamel mug' }).click();
    await page.waitForTimeout(900);
    assert.equal((await sw.evaluate(() => self.exportTrace())).events.length, before, 'nothing is recorded off the site');
    await panel.getByText('Not recording this page.').waitFor({ timeout: 8000 });
  } finally { server.close(); if (context) await context.close(); }
});

test('page agent on awkward markup: covered controls, page blockers, icon-only buttons', opts, async () => {
  const { AGENT_PATH } = await import('../src/crawler/explore.js');
  const { stateOf } = await import('../src/core/fingerprint.js');
  const browser = await launchBrowser();
  try {
    const context = await browser.newContext({ viewport: { width: 800, height: 600 } });
    await context.addInitScript({ path: AGENT_PATH });
    const page = await context.newPage();
    const { server, url } = await startDemo(0);
    try {
      await page.goto(url);                                   // any real document, so the agent is installed
      await page.evaluate(() => {
        document.body.innerHTML = `
          <button id="menu"><i class="fas fa-bars"></i></button>
          <button id="x" data-widget="remove"></button>
          <p style="margin-top:120px"><a href="#a">Reports</a> <a href="#b">Invoices</a> <button>Save</button></p>
          <div id="wall" style="position:fixed;left:0;top:40px;right:0;bottom:0;background:#fff">Accept cookies to continue</div>`;
      });
      let snap = await page.evaluate(() => window.__tapgraph.snapshot());
      const by = (name) => snap.elements.find((e) => e.name === name);
      assert.equal(by('bars icon').role, 'button');           // named by its icon, not just "button"
      assert.ok(by('remove'));                                // named by its wiring
      assert.equal(by('Save').covered, true);
      assert.equal(by('bars icon').covered, undefined);       // above the wall
      assert.equal(snap.blocker, 'div#wall');
      assert.deepEqual(stateOf(snap).actions.map((a) => a.label), ['bars icon', 'remove'], 'covered controls are not offered as touch points');
      await page.evaluate(() => document.getElementById('wall').remove());
      snap = await page.evaluate(() => window.__tapgraph.snapshot());
      assert.equal(snap.blocker, null);
      assert.equal(stateOf(snap).actions.length, 5);
    } finally { server.close(); }
  } finally { await browser.close(); }
});
