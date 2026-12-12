import { open, els, text } from './lib.mjs';
const { p, close, errs } = await open({ demo: false });
await p.getByRole('button', { name: 'Close' }).click().catch(() => {});
const R = {};
const cats = async () => (await text(p)).split('\n').map((l) => l.replace(/ /g, ' '));
const menuOf = async (name) => { const el = p.getByText(name, { exact: true }).first(); await el.hover(); await p.waitForTimeout(250); const b = await el.boundingBox(); await p.mouse.click(b.x + b.width + 12, b.y + b.height / 2); await p.waitForTimeout(400); };
// P2: 'Food ' next to 'Food'
const addCat = async (group, name) => { await menuOf(group); await p.getByRole('button', { name: 'Add category' }).click(); await p.waitForTimeout(400); await p.keyboard.type(name); await p.keyboard.press('Enter'); await p.waitForTimeout(1200); };
const count = async (re) => (await cats()).filter((l) => re.test(l)).length;
const before = await count(/^Food\s*$/);
await addCat('Usual Expenses', 'Food ');
R.P2_trailing_space_duplicate = { foodRowsBefore: before, foodRowsAfter: await count(/^Food\s*$/), notice: ((await text(p)).match(/already exists[^\n]*/) || [''])[0] };
await p.keyboard.press('Escape'); await p.waitForTimeout(300);
// P3: spaces-only category
const rowsBefore = (await cats()).length;
await addCat('Usual Expenses', '   ');
const after3 = await cats();
R.P3_spaces_only_category = { blankRows: after3.filter((l) => /^\s+$/.test(l) || l === '').length, rowsBefore, rowsAfter: after3.length };
await p.screenshot({ path: 'p3-after.png' });
await p.keyboard.press('Escape'); await p.waitForTimeout(300);
// P5: duplicate group on create
const addGroup = async (name) => { await p.getByRole('button', { name: 'Add group' }).click(); await p.waitForTimeout(400); await p.keyboard.type(name); await p.keyboard.press('Enter'); await p.waitForTimeout(1200); };
await addGroup('Bills2'); await addGroup('bills2');
R.P5_duplicate_group_on_create = { groupsNamedBills2: await count(/^bills2$/i), notice: ((await text(p)).match(/already exists[^\n]*/) || [''])[0] };
// P4: spaces-only group
const g0 = (await cats()).length;
await addGroup('   ');
R.P4_spaces_only_group = { rowsBefore: g0, rowsAfter: (await cats()).length };
await p.screenshot({ path: 'p4-after.png' });
await p.keyboard.press('Escape');
console.log(JSON.stringify(R, null, 1)); console.log('errors', errs);
await close();
