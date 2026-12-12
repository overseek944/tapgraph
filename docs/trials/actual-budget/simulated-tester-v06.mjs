// A simulated manual tester on the real product WITH its sync server (sign-in needed), TapGraph v0.6 side panel, shared hub with a token.
import { chromium } from '<tapgraph>/node_modules/playwright-core/index.mjs';
import { writeFileSync } from 'node:fs';
const ext = '<tapgraph>/extension'; const url = 'http://127.0.0.1:5007/'; const HUB = 'http://127.0.0.1:7717'; const TOKEN = 'trial-token';
const PW = 'tapgraph-trial-pw'; // throwaway password of a throwaway local server
const context = await chromium.launchPersistentContext('<run-dir>/prof' + Date.now(), { headless: false, executablePath: '/usr/bin/google-chrome', viewport: { width: 1400, height: 900 }, acceptDownloads: true, args: ['--headless=new', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--no-sandbox'] });
const sw = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
const page = await context.newPage(); await page.goto(url); await page.locator('input[type=password]').first().waitFor({ timeout: 30000 });
const panel = await context.newPage(); await panel.setViewportSize({ width: 460, height: 1500 });
await panel.goto(`chrome-extension://${new URL(sw.url()).host}/panel.html`);
await panel.locator('#setup > summary').click(); await panel.locator('#server').fill(HUB); await panel.locator('#token').fill(TOKEN);
await panel.locator('#connect').click(); await panel.waitForTimeout(2500);
console.log('LOADED:', (await panel.locator('#loaded').innerText()).slice(0, 260));
await sw.evaluate(async (u) => { const [tab] = await chrome.tabs.query({ url: u + '*' }); await self.startRecording(tab.id, { tester: 'Asha (scripted)', build: '26.12.0', role: 'file-owner' }); }, url);
await page.bringToFront(); await page.waitForTimeout(800);
const step = async (name, fn, wait = 1200) => { try { await fn(); } catch (e) { console.log('STEP FAILED', name, e.message.split('\n')[0].slice(0, 120)); } await page.waitForTimeout(wait); };
const text = async () => (await panel.locator('#main').innerText()).replace(/\n{2,}/g, '\n');
const say = async (tag, re) => { await panel.waitForTimeout(900); const t = await text(); const m = re ? (t.match(re) || ['(no match)'])[0] : t; console.log(`--- ${tag}\n${m.slice(0, 1500)}`); };

// 1. The tester signs in. What they type is never recorded.
await step('type password', () => page.locator('input[type=password]').first().fill(PW));
await step('sign in', () => page.getByRole('button', { name: 'Sign in' }).click(), 4000);
await step('new file', () => page.getByRole('button', { name: /Create new file|Start budgeting/ }).first().click(), 8000);
await step('close tour', () => page.getByRole('button', { name: 'Close' }).click({ timeout: 3000 }), 600);
await say('1. after sign-in', /YOU ARE ON[\s\S]{0,300}/);
await say('2. where next', /WHERE NEXT[\s\S]{0,1300}/);

// 2. A dialog with things to try, written from its code
await step('add account', () => page.getByRole('button', { name: 'Add account' }).click());
if (await page.getByRole('button', { name: /Create a local account/i }).count()) await step('local', () => page.getByRole('button', { name: /Create a local account/i }).click());
await say('3. in the Add account dialog', /ON THIS SCREEN[\s\S]{0,1800}/);
await panel.evaluate(() => window.scrollTo(0, 0)); await panel.screenshot({ path: 'v06-panel-dialog.png', fullPage: true });
await step('name', () => page.getByLabel('Name:').fill('Sci'));
await step('balance (the probe: 1e3)', () => page.getByLabel('Balance:').fill('1e3'));
await step('create', () => page.getByRole('button', { name: 'Create', exact: true }).click(), 3000);
console.log('SIDEBAR AFTER 1e3:', await page.getByRole('link', { name: /^Sci/ }).first().innerText().catch(() => '?'));
// the tester ticks what they tried (the dialog has closed, so tick from the whole-app list is not possible: do the probe again with the dialog open)
await step('add account again', () => page.getByRole('button', { name: 'Add account' }).click());
if (await page.getByRole('button', { name: /Create a local account/i }).count()) await step('local', () => page.getByRole('button', { name: /Create a local account/i }).click());
const probe = panel.locator('.probe', { hasText: '1e3' }).first();
console.log('PROBE VISIBLE:', await probe.count(), (await probe.innerText().catch(() => '')).slice(0, 300));
if (await probe.count()) { await probe.locator('button').click(); await panel.waitForTimeout(900); console.log('PROBE TICKED:', await panel.locator('.probe.seen', { hasText: '1e3' }).count()); }
await say('4. combinations in this dialog', /(COMBINATIONS TO TRY|VALUES TO TRY)[\s\S]{0,500}/);
await step('escape', () => page.keyboard.press('Escape'));

// 3. Report a bug: one line from the tester
await panel.locator('#bugbox > summary').click();
await panel.locator('#bug-title').fill('Starting balance 1e3 is saved as 13.00');
await panel.locator('#bug-expected').fill('Rejected, or 1000.00');
await panel.locator('#bug-download').click();
await panel.getByText(/Saved bug-/).waitFor({ timeout: 15000 }).catch(() => console.log('bug report not saved'));
const md = await panel.evaluate(() => window.__lastBug);
writeFileSync('v06-bug-report.md', md || '');
console.log('--- 5. bug report\n' + (md || '').slice(0, 1600));

// 4. Guide me to the nearest untested place
await page.bringToFront();
await say('6. where next now', /WHERE NEXT[\s\S]{0,900}/);
const g = panel.locator('[data-guide="place"]').first();
if (await g.count()) {
  await g.click(); await panel.waitForTimeout(800);
  await say('7. guiding', /GUIDING YOU TO[\s\S]{0,600}/);
  const first = await panel.locator('ol.route li strong').first().innerText().catch(() => null);
  console.log('FIRST LEG:', first);
  if (first) await step('follow the route', async () => { await page.keyboard.press('Escape'); const nm = first.replace(/ #.*$/, '').replace(/\s[\d#.,-]+$/, ''); const link = page.getByRole('link', { name: nm }).first(); if (await link.count()) await link.click({ timeout: 5000 }); else await page.getByText(nm, { exact: false }).first().click({ timeout: 5000 }); }, 2500);
  await say('8. after following', /(GUIDING YOU TO|WHERE NEXT|YOU ARE ON)[\s\S]{0,500}/);
}
await say('9. whole app', /WHOLE APP, FROM THE CODE[\s\S]{0,700}/);
await panel.evaluate(() => window.scrollTo(0, 0)); await panel.screenshot({ path: 'v06-panel-end.png', fullPage: true }); await page.screenshot({ path: 'v06-page-end.png' });
writeFileSync('<run-dir>/traces2/tester2.trace.json', JSON.stringify(await sw.evaluate(() => self.exportTrace())));
console.log('DONE'); await context.close();
