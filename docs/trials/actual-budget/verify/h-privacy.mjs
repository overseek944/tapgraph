import { open, els, text } from './lib.mjs';
const { p, close } = await open({ demo: true });
console.log((await els(p, /privacy|Privacy/i)).join('\n'));
const before = (await text(p)).slice(0, 400);
await p.getByRole('button', { name: /privacy mode/i }).click();
await p.waitForTimeout(800);
await p.screenshot({ path: 'privacy-wide.png' });
console.log('WIDE after toggle; buttons:', (await els(p, /privacy/i)).join(' ; '));
// is anything blurred at wide width?
const blurredWide = await p.evaluate(() => [...document.querySelectorAll('*')].filter((e) => /blur/.test(getComputedStyle(e).filter)).length);
await p.setViewportSize({ width: 480, height: 900 });
await p.waitForTimeout(2500);
const blurredNarrow = await p.evaluate(() => [...document.querySelectorAll('*')].filter((e) => /blur/.test(getComputedStyle(e).filter)).length);
await p.screenshot({ path: 'privacy-narrow.png' });
console.log({ blurredWide, blurredNarrow });
console.log('NARROW text:', (await text(p)).slice(0, 500).replace(/\n/g, ' | '));
await close();
