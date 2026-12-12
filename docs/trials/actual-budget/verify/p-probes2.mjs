import { open, els, text } from './lib.mjs';
const { p, close, errs } = await open({ demo: false });
await p.getByRole('button', { name: 'Close' }).click().catch(() => {});
const R = {};
// P1: balance 1e3
await p.getByRole('button', { name: 'Add account' }).click(); await p.waitForTimeout(600);
const dlg = p.locator('[role=dialog]');
await dlg.getByLabel('Name:').fill('Sci'); await dlg.getByLabel('Balance:').fill('1e3');
await dlg.getByRole('button', { name: 'Create' }).click(); await p.waitForTimeout(2500);
R.P1_balance_1e3 = { sidebar: (await els(p, /link\|Sci/)).join(' ; '), dialogStillOpen: await p.locator('[role=dialog]').count() };
// P1b: 12abc
await p.getByRole('button', { name: 'Add account' }).click(); await p.waitForTimeout(600);
if (await p.getByRole('button', { name: /Create a local account/i }).count()) { await p.getByRole('button', { name: /Create a local account/i }).click(); await p.waitForTimeout(500); }
await dlg.getByLabel('Name:').fill('Abc'); await dlg.getByLabel('Balance:').fill('12abc');
await dlg.getByRole('button', { name: 'Create' }).click(); await p.waitForTimeout(2500);
R.P1b_balance_12abc = { sidebar: (await els(p, /link\|Abc/)).join(' ; '), dialogStillOpen: await p.locator('[role=dialog]').count(), dialogText: await p.locator('[role=dialog]').count() ? (await text(p, '[role=dialog]')).replace(/\n/g, ' | ').slice(0, 200) : '' };
await p.keyboard.press('Escape');
// P6: budget cell 12abc
await p.evaluate(() => window.__navigate('/budget')); await p.waitForTimeout(1500);
const food = p.getByText('Food', { exact: true }).first(); const fb = await food.boundingBox();
await p.mouse.click(818, fb.y + fb.height / 2); await p.waitForTimeout(400);
await p.keyboard.press('Control+A'); await p.keyboard.type('12abc'); await p.keyboard.press('Enter'); await p.waitForTimeout(1200);
const t = (await text(p)).split('\n'); const i = t.findIndex((l) => l.trim() === 'Food');
R.P6_budget_cell_12abc = { foodRow: t.slice(i, i + 4).join(' | ') };
console.log(JSON.stringify(R, null, 1)); console.log('errors', errs);
await close();
