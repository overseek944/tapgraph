// Record of the 2026-12-11 trial. Replace <tapgraph>, <run-dir> and <actual-repo> with real paths before running.
// A simulated manual tester on the real product, with the TapGraph extension loaded and the hub connected.
import { chromium } from '<tapgraph>/node_modules/playwright-core/index.mjs';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
const ext = '<tapgraph>/extension'; const url = 'http://localhost:5006/';
const context = await chromium.launchPersistentContext('<run-dir>/prof' + Date.now(), { headless: false, executablePath: '/usr/bin/google-chrome', viewport: { width: 1400, height: 900 }, args: ['--headless=new', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--no-sandbox'] });
const sw = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
const page = await context.newPage(); await page.goto(url); await page.getByRole('button', { name: 'Start budgeting' }).waitFor();
const panel = await context.newPage(); await panel.setViewportSize({ width: 420, height: 1300 });
await panel.goto(`chrome-extension://${new URL(sw.url()).host}/panel.html`);
await panel.locator('#setup summary').click(); await panel.locator('#server').fill('http://127.0.0.1:7717'); await panel.locator('#tester').fill('trial tester'); await panel.locator('#build').fill('26.12.0');
await panel.locator('#connect').click(); await panel.waitForTimeout(1500);
console.log('LOADED:', (await panel.locator('#loaded').innerText()).slice(0, 200));
await sw.evaluate(async (u) => { const [tab] = await chrome.tabs.query({ url: u + '*' }); await self.startRecording(tab.id, { tester: 'trial tester', build: '26.12.0' }); }, url);
await page.bringToFront(); await page.waitForTimeout(800);
const step = async (name, fn, wait = 1100) => { try { await fn(); } catch (e) { console.log('STEP FAILED', name, e.message.split('\n')[0].slice(0, 100)); } await page.waitForTimeout(wait); };
const say = async (tag, re) => { await panel.waitForTimeout(700); const t = await panel.locator('#main').innerText(); const m = re ? (t.match(re) || ['(no match)'])[0] : t; console.log(`--- ${tag}\n${m.replace(/\n{2,}/g, '\n').slice(0, 1400)}`); };
const hold = async (name) => { const f = '/tmp/tg-go-' + name; rmSync(f, { force: true }); writeFileSync('/tmp/tg-at', name); console.log('HOLD', name); for (let i = 0; i < 600 && !existsSync(f); i++) await page.waitForTimeout(500); };

await step('start', () => page.getByRole('button', { name: 'Start budgeting' }).click(), 4000);
await say('on budget', /YOU ARE ON[\s\S]{0,260}/);
await step('add account', () => page.getByRole('button', { name: 'Add account' }).click());
await say('in dialog', /YOU ARE ON[\s\S]{0,200}[\s\S]*?ON THIS SCREEN[\s\S]{0,500}/);
await step('name', () => page.getByLabel('Name:').fill('Checking'));
await step('balance', () => page.getByLabel('Balance:').fill('1000'));
await step('create', () => page.getByRole('button', { name: 'Create', exact: true }).click(), 2500);
await say('after create', /YOU ARE IN THE MIDDLE OF[\s\S]{0,900}/);
await panel.screenshot({ path: 'trial-panel-1.png' }); await page.screenshot({ path: 'trial-page-1.png' });
await hold('agent');                                   // the agent reads the session over MCP and sends a hint
await say('agent hint', /AGENT\n[\s\S]{0,500}/i);
await step('budget', () => page.getByRole('link', { name: 'Budget', exact: true }).click(), 2000);
await step('reports', () => page.getByRole('link', { name: 'Reports', exact: true }).click(), 2500);
await step('back to account', () => page.getByRole('link', { name: /Checking/ }).click(), 2000);
await step('reconcile', () => page.getByRole('button', { name: 'Reconcile', exact: true }).click(), 1500);
await step('type balance', async () => { await page.keyboard.type('1000'); }, 600);
await step('close popover', () => page.keyboard.press('Escape'), 600);
await step('all accounts', () => page.getByRole('link', { name: /All accounts/ }).click({ timeout: 5000 }), 2000);
await step('account again', () => page.getByRole('link', { name: /Checking/ }).click({ timeout: 5000 }), 2000);
await say('middle of', /YOU ARE IN THE MIDDLE OF[\s\S]{0,1200}/);
await say('whole app', /WHOLE APP, FROM THE CODE[\s\S]{0,400}/);
await say('path', /YOUR PATH[\s\S]{0,700}/);
await panel.evaluate(() => window.scrollTo(0, 0)); await panel.screenshot({ path: 'trial-panel-2.png' }); await page.screenshot({ path: 'trial-page-2.png' });
// return to the moment the account was created: the tool presses the steps again and hands over for typing
const rows = await panel.locator('[data-return]').count(); console.log('journal rows with Return here:', rows);
writeFileSync('<run-dir>/traces/tester.trace.json', JSON.stringify(await sw.evaluate(() => self.exportTrace())));
// Return here on a real product whose data survives a reload: what happens?
await panel.locator('#all-steps').click().catch(() => {});
await panel.locator('li', { hasText: 'Type into “Name:”' }).locator('[data-return]').first().click();
for (let i = 0; i < 60; i++) { await panel.waitForTimeout(500); const t = await panel.locator('#main').innerText(); if (/Your turn:|\nClose\n/i.test(t) || !/Returning to an earlier point/i.test(t)) break; }
await say('return here', /Returning to an earlier point[\s\S]{0,400}/i);
if (/Your turn/i.test(await panel.locator('#main').innerText())) { await page.getByLabel('Name:').fill('Savings'); await panel.locator('#replay-go').click(); await panel.waitForTimeout(2500); await say('return here, after typing', /(Returning to an earlier point|YOU ARE ON)[\s\S]{0,300}/i); }
console.log('PAGE URL AFTER RETURN', page.url(), '| dialogs:', await page.locator('[role=dialog]').count());
await panel.evaluate(() => window.scrollTo(0, 0)); await panel.screenshot({ path: 'trial-panel-3.png' }); await page.screenshot({ path: 'trial-page-3.png' });
writeFileSync('<run-dir>/traces/tester.trace.json', JSON.stringify(await sw.evaluate(() => self.exportTrace())));
await context.close(); console.log('DONE');
