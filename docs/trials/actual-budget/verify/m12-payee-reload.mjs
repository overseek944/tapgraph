import { open, els, text } from './lib.mjs';
const { p, close, errs } = await open({ demo: true, width: 480, height: 900 });
await p.getByRole('button', { name: 'Close' }).click().catch(() => {});
await p.evaluate(() => window.__navigate('/payees')); await p.waitForTimeout(2500);
await p.getByText('Kroger', { exact: true }).first().click(); await p.waitForTimeout(2000);
const editUrl = p.url(); console.log('edit page:', editUrl, '|', (await text(p)).split('\n').slice(0, 5).join(' | '));
await p.reload(); await p.waitForTimeout(9000);
console.log('after reload:', p.url(), '|', (await text(p)).split('\n').slice(0, 5).join(' | '));
await close();
