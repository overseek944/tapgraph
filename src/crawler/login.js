// @ts-check
/**
 * `tapgraph login`: a person signs in by hand in a real browser window; the resulting cookies and
 * local storage are saved as a Playwright storage-state file for the crawler. TapGraph never sees
 * or stores the password itself.
 */
import { launchBrowser } from './explore.js';

/** @param {{url:string, out:string, headless?:boolean, until?:(page:import('playwright-core').Page)=>Promise<void>}} opts
 *  `until` replaces "wait for the person to close the window" (used by tests). */
export async function saveLogin({ url, out, headless = false, until }) {
  const browser = await launchBrowser({ headless });
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(url);
  if (until) await until(page);
  else {
    // save continuously, so the latest state is on disk whenever the window is closed
    while (!page.isClosed()) { await context.storageState({ path: out }).catch(() => {}); await new Promise((r) => setTimeout(r, 1000)); }
    await browser.close().catch(() => {});
    return;
  }
  await context.storageState({ path: out });
  await browser.close();
}
