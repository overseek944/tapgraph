// End-to-end demo: crawl Tiny Shop, record a Playwright "happy path" test,
// build the graph, print coverage + findings, write charters and the HTML map.
//   npm run demo            -> writes examples/demo-app/out/
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { startDemo } from './server.js';
import { explore, launchBrowser } from '../../src/crawler/explore.js';
import { attachRecorder } from '../../src/playwright/recorder.js';
import { buildGraph } from '../../src/core/graph.js';
import { analyze } from '../../src/core/coverage.js';
import { suggest } from '../../src/core/paths.js';
import { chartersMarkdown, summaryText } from '../../src/core/report.js';
import { buildViewer } from '../../src/viewer/build.js';

const OUT = fileURLToPath(new URL('./out/', import.meta.url));
const config = JSON.parse(readFileSync(new URL('./tapgraph.config.json', import.meta.url), 'utf8'));

/** The kind of test most teams already have: one straight line through checkout. */
export async function happyPath(url, file) {
  const browser = await launchBrowser();
  const context = await browser.newContext();
  const rec = await attachRecorder(context, { baseUrl: url, id: 'pw-happy-path', meta: { test: 'checkout.spec: buys one item', role: 'customer' } });
  const page = await context.newPage();
  await page.goto(url);
  await page.getByRole('link', { name: 'Enamel mug' }).click();
  await page.getByRole('button', { name: 'Add to cart' }).first().click();
  await page.getByRole('link', { name: /Cart/ }).click();
  await page.getByRole('button', { name: 'Checkout' }).click();
  await page.getByLabel('Email').fill('qa@example.com');
  await page.getByLabel('Password').fill('secret');
  await page.locator('#signin').getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('Full name').fill('Test User');
  await page.getByLabel('Address').fill('1 Test Street');
  await page.getByRole('button', { name: 'Place order' }).click();
  await page.getByRole('link', { name: 'View orders' }).click();
  await page.getByText(/Order \d+/).first().waitFor();
  const trace = await rec.save(file, page);
  await browser.close();
  return trace;
}

export async function runDemo({ maxActions = 600, log = console.error } = {}) {
  mkdirSync(OUT, { recursive: true });
  const { server, url } = await startDemo(Number(process.env.PORT || 0));
  try {
    const crawl = await explore({ url, maxActions, config, inputs: config.inputs, log });
    writeFileSync(OUT + 'crawl.trace.json', JSON.stringify(crawl));
    const pw = await happyPath(url, OUT + 'happy-path.trace.json');
    const graph = buildGraph([crawl, pw], config);
    const analysis = analyze(graph);
    const charters = suggest(graph, analysis);
    writeFileSync(OUT + 'graph.json', JSON.stringify(graph));
    writeFileSync(OUT + 'charters.md', chartersMarkdown(graph, charters));
    writeFileSync(OUT + 'report.html', buildViewer({ graph, analysis, charters, title: 'Tiny Shop (demo data)' }));
    return { graph, analysis, charters };
  } finally {
    server.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { graph, analysis, charters } = await runDemo();
  console.log('\n' + summaryText(graph, analysis));
  console.log(`\n${charters.length} charters -> examples/demo-app/out/charters.md\nmap -> examples/demo-app/out/report.html`);
}
