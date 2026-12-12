import { open, els, text } from './lib.mjs';
const { p, close, errs } = await open({ demo: true });
await p.getByRole('button', { name: 'Close' }).click().catch(() => {});
await p.evaluate(() => window.__navigate('/payees'));
await p.waitForTimeout(2500);
const row = p.getByText('Fast Internet', { exact: true });
const box = await row.boundingBox();
await p.mouse.move(box.x, box.y + box.height / 2);
await p.mouse.click(475, box.y + box.height / 2);
await p.waitForTimeout(500);
console.log('after select:', (await els(p, /button\|/)).filter((x) => /selected|Delete|Menu|payee/i.test(x)).join(' ; '));
await p.screenshot({ path: 'payees-selected.png' });
const btn = p.getByRole('button', { name: /1 payee/ });
if (await btn.count()) { await btn.click(); await p.waitForTimeout(400); console.log('menu:', (await els(p)).filter((x) => /Delete|Merge|Favorite|Learn/i.test(x)).join(' ; ')); }
await p.getByText('Delete', { exact: true }).first().click();
await p.waitForTimeout(1500);
console.log('dialogs open after Delete:', await p.locator('[role=dialog]').count(), '| Fast Internet still listed:', await p.getByText('Fast Internet', { exact: true }).count());
await p.screenshot({ path: 'payees-after-delete.png' });
// rules page
await p.evaluate(() => window.__navigate('/rules'));
await p.waitForTimeout(2500);
await p.screenshot({ path: 'rules-after-delete.png' });
console.log('RULES:', (await text(p, 'main, body')).split('\n').filter((l) => /payee|Internet|is |set /i.test(l)).slice(0, 30).join(' | '));
// register
await p.evaluate(() => window.__navigate('/accounts'));
await p.waitForTimeout(2500);
await p.getByPlaceholder(/Search/).first().fill('Internet').catch(() => {});
await p.waitForTimeout(1500);
await p.screenshot({ path: 'register-after-delete.png' });
console.log('errors:', errs);
await close();
