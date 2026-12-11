import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stateOf, routeOf, normName } from '../src/core/fingerprint.js';
import { buildGraph } from '../src/core/graph.js';
import { analyze } from '../src/core/coverage.js';
import { suggest } from '../src/core/paths.js';
import { diffGraphs } from '../src/core/diff.js';
import { buildViewer } from '../src/viewer/build.js';

// ---- tiny trace DSL ----
const el = (i, role, name, extra = {}) => ({ i, role, name, tag: 'x', struct: `main>${role}.${name.replace(/\W/g, '')}`, selector: '#e' + i, region: 'main', ...extra });
const snap = (path, names, extra = {}) => ({ url: 'http://app.test' + path, title: 'T', headings: [path], dialog: null, elements: names.map((n, i) => (typeof n === 'string' ? el(i, 'button', n) : { ...n, i })), ...extra });
const click = (before, name) => { const e = before.elements.find((x) => x.name === name); return { t: 'action', type: 'click', el: e, elIndex: e.i, before }; };
const trace = (id, source, events) => ({ version: 1, id, source, baseUrl: 'http://app.test/', events });

const HOME = snap('/', ['Open list', 'Settings']);
const LIST = snap('/list', ['Delete', 'Home']);
const EMPTY = snap('/list', ['Home']);
const SETTINGS = snap('/settings', ['Home']);
const crawl = trace('c1', 'crawl', [
  { t: 'snapshot', snap: HOME }, click(HOME, 'Open list'), { t: 'snapshot', snap: LIST },
  click(LIST, 'Delete'), { t: 'request', method: 'DELETE', url: 'http://app.test/api/items/42', status: 500 }, { t: 'snapshot', snap: EMPTY },
  click(EMPTY, 'Home'), { t: 'snapshot', snap: HOME },
  click(HOME, 'Settings'), { t: 'snapshot', snap: SETTINGS }, click(SETTINGS, 'Home'), { t: 'snapshot', snap: HOME },
  // same screen, same action, different place: hidden state
  click(HOME, 'Open list'), { t: 'error', message: 'boom' }, { t: 'snapshot', snap: EMPTY },
]);
const manual = trace('m1', 'manual', [{ t: 'snapshot', snap: HOME }, click(HOME, 'Open list'), { t: 'snapshot', snap: LIST }, click(LIST, 'Home'), { t: 'snapshot', snap: HOME }]);

test('routes: ids, hash routes, query', () => {
  assert.equal(routeOf('http://a.test/users/123/edit'), '/users/:id/edit');
  assert.equal(routeOf('http://a.test/#/product/7'), '#/product/:id');
  assert.equal(routeOf('http://a.test/#/'), '/');
  assert.equal(routeOf('http://a.test/x?tab=1'), '/x');
  assert.equal(routeOf('http://a.test/x?tab=1', { query: 'keys' }), '/x?tab');
});

test('names: counts collapse, zero stays distinct', () => {
  assert.equal(normName('Cart (3)'), normName('Cart (12)'));
  assert.notEqual(normName('Cart (0)'), normName('Cart (3)'));
});

test('states: repeated data rows collapse into one touch point', () => {
  const rows = (names) => snap('/p', names.map((n) => ({ role: 'link', name: n, tag: 'a', struct: 'ul>li.card>a', selector: 'a', region: 'main' })));
  const a = stateOf(rows(['Mug', 'Tote', 'Lamp', 'Socks']));
  const b = stateOf(rows(['Mug', 'Tote', 'Lamp', 'Socks', 'Bottle', 'Pen']));
  assert.equal(a.id, b.id);
  assert.equal(a.actions.length, 1);
});

test('states: same role+name in different places are different touch points', () => {
  const s = stateOf(snap('/signin', [el(0, 'button', 'Sign in', { struct: 'header>button', region: 'chrome' }), el(1, 'button', 'Sign in', { struct: 'form>button' })]));
  assert.deepEqual(s.actions.map((a) => a.key), ['button|Sign in', 'button|Sign in~2']);
});

test('states: header content is context at screen granularity, identity at full', () => {
  const page = (cart) => snap('/', [el(0, 'link', cart, { region: 'chrome', struct: 'header>a' }), el(1, 'button', 'Buy')]);
  assert.equal(stateOf(page('Cart (0)')).id, stateOf(page('Cart (2)')).id);
  assert.notEqual(stateOf(page('Cart (0)')).fullId, stateOf(page('Cart (2)')).fullId);
});

test('graph: stitches actions to settled states and records effects', () => {
  const g = buildGraph([crawl]);
  assert.equal(Object.keys(g.states).length, 4);
  const del = Object.values(g.transitions).find((t) => t.label === 'Delete');
  assert.deepEqual(Object.keys(del.requests), ['DELETE /api/items/:id']);
  assert.deepEqual(Object.keys(del.httpErrors), ['DELETE /api/items/:id → 500']);
  assert.equal(g.walks.length, 1);
  assert.equal(g.walks[0].steps.length, 6);
});

test('graph: a fast actor is trusted over the settle timer', () => {
  // no snapshot events at all: each action carries what the actor saw
  const g = buildGraph([trace('pw', 'playwright', [click(HOME, 'Open list'), click(LIST, 'Home'), click(HOME, 'Settings')])]);
  const open = Object.values(g.transitions).find((t) => t.label === 'Open list');
  assert.equal(g.states[open.to].route, '/list');
});

test('coverage: crawl discovers, only people and tests count as tested', () => {
  const g = buildGraph([crawl, manual]);
  const a = analyze(g);
  assert.equal(a.summary.transitions.tested, 2);
  assert.ok(a.summary.transitions.total >= 6);
  assert.equal(a.summary.sequences.tested, 1);
});

test('findings: errors, failed requests, varying outcome, each with a recipe', () => {
  const a = analyze(buildGraph([crawl, manual]));
  const kinds = a.findings.map((f) => f.kind).sort();
  assert.deepEqual(kinds, ['http-error', 'js-error', 'varying-outcome']);
  const js = a.findings.find((f) => f.kind === 'js-error');
  assert.equal(js.repro.length, 6);
});

test('charters: cover untested ground, never start with Back', () => {
  const g = buildGraph([crawl, manual]);
  const a = analyze(g);
  const charters = suggest(g, a, { max: 3, maxSteps: 6 });
  assert.ok(charters.length >= 1);
  assert.ok(charters[0].newTransitions >= 2);
  assert.notEqual(g.transitions[charters[0].steps[0].transition].type, 'back');
});

test('diff: reports an action whose destination changed', () => {
  const base = buildGraph([manual]);
  const moved = trace('m2', 'manual', [{ t: 'snapshot', snap: HOME }, click(HOME, 'Open list'), { t: 'snapshot', snap: SETTINGS }]);
  const d = diffGraphs(base, buildGraph([moved]));
  assert.ok(d.changedActions.some((c) => c.label === 'Open list' && c.destinationNow.length));
});

test('viewer: data is embedded safely', () => {
  const g = buildGraph([crawl, manual]);
  const a = analyze(g);
  const html = buildViewer({ graph: g, analysis: a, charters: suggest(g, a), title: '</script><b>x' });
  assert.ok(!html.includes('__TAPGRAPH_DATA__'));
  assert.ok(!html.includes('</script><b>x'));
});

test('extension ships current copies of the page agent and the core', async () => {
  const { SYNCED } = await import('../scripts/sync-extension.js');
  for (const [from, to] of SYNCED) {
    assert.equal(readFileSync(new URL('../' + to, import.meta.url), 'utf8'), readFileSync(new URL('../' + from, import.meta.url), 'utf8'), `${to} is stale: run \`npm run sync:extension\``);
  }
});

// ---- code model, live advice ----
const MODEL = {
  version: 1,
  screens: [
    { id: 'home', name: 'Home', route: '/', touchpoints: [{ name: 'Open list', does: 'GET /api/items' }, { name: 'Settings' }] },
    { id: 'list', name: 'Item list', route: '/list', touchpoints: [{ name: 'Delete', does: 'DELETE /api/items/:id', writes: ['items'] }, { name: 'Home' }] },
    { id: 'settings', name: 'Settings', route: '/settings', touchpoints: [{ name: 'Home' }] },
    { id: 'billing', name: 'Billing', route: '/billing/[plan]', touchpoints: [{ name: 'Upgrade' }] },
  ],
  journeys: [{ id: 'look', name: 'Look at the list', steps: [{ screen: 'home', touch: 'Open list' }, { screen: 'list', touch: 'Home' }] }],
  hazards: [{ id: 'delete-then-list', name: 'List after delete', why: 'list cache is not invalidated', steps: [{ screen: 'list', touch: 'Delete' }, { screen: 'list', touch: 'Home' }, { screen: 'home', touch: 'Open list' }] }],
};

test('code model: validate, route shapes, compare with what was observed', async () => {
  const { validateModel, normRoute, compareExpected, mergeModels } = await import('../src/core/expected.js');
  assert.deepEqual(validateModel(MODEL), []);
  assert.ok(validateModel({ version: 1, screens: [], hazards: [{ id: 'x', steps: [{ screen: 'nope' }] }] }).length >= 2);
  assert.equal(normRoute('/orders/[orderId]'), '/orders/:id');
  assert.equal(normRoute('/orders/{id}/'), '/orders/:id');
  assert.equal(normRoute('#/product/:pid'), '#/product/:id');
  const cmp = compareExpected([buildGraph([crawl, manual])], MODEL);
  assert.deepEqual(cmp.summary.screens, { total: 4, done: 2 });       // manual saw home + list
  assert.equal(cmp.summary.screensSeen.done, 3);                      // crawler also reached settings
  assert.equal(cmp.screens.find((s) => s.id === 'billing').seen, false);
  assert.equal(cmp.sequences.find((q) => q.id === 'look').status, 'done');
  assert.equal(cmp.sequences.find((q) => q.id === 'delete-then-list').status, 'untouched');
  const merged = mergeModels([{ version: 1, screens: [MODEL.screens[0]] }, { version: 1, screens: [{ id: 'home', route: '/', touchpoints: [{ name: 'Help' }] }], hazards: MODEL.hazards }]);
  assert.equal(merged.screens[0].touchpoints.length, 3);
});

test('live advice: statuses, sequences to try now, hazards in progress, errors', async () => {
  const { prepare, advise } = await import('../src/core/live.js');
  const map = buildGraph([crawl, manual]);
  const ctx = prepare(map, MODEL);
  // tester: Home -> Open list (now on the list, nothing clicked there yet)
  let a = advise(ctx, trace('live', 'manual', [{ t: 'snapshot', snap: HOME }, click(HOME, 'Open list'), { t: 'snapshot', snap: LIST }]));
  assert.equal(a.screen.label, map.states[a.screen.id].label);
  assert.equal(a.screen.testedBefore, true);
  const del = a.touchpoints.find((t) => t.label === 'Delete');
  assert.equal(del.status, 'crawled');                        // only the crawler ever pressed it
  assert.equal(del.does, 'DELETE /api/items/:id');            // what the code says it does
  assert.equal(a.touchpoints.find((t) => t.label === 'Home').status, 'tested');
  assert.equal(a.sequences[0].id, 'look');                    // journey in progress comes first
  assert.equal(a.sequences[0].next.touch, 'Home');
  // tester presses Delete, the request fails
  a = advise(ctx, trace('live', 'manual', [{ t: 'snapshot', snap: HOME }, click(HOME, 'Open list'), { t: 'snapshot', snap: LIST },
    click(LIST, 'Delete'), { t: 'request', method: 'DELETE', url: 'http://app.test/api/items/9', status: 500 }, { t: 'snapshot', snap: EMPTY }]));
  assert.equal(a.findings[0].kind, 'http-error');
  assert.deepEqual(a.findings[0].steps, ['Open list', 'Delete']);
  const hz = a.sequences.find((q) => q.id === 'delete-then-list');
  assert.equal(hz.status, 'in-progress');
  assert.equal(hz.next.touch, 'Home');
  assert.equal(a.session.newActions, 1);                      // Delete was never tested by a person before
  assert.equal(a.touchpoints.find((t) => t.label === 'Home').status, 'crawled');
  // "Open list" is tested, but never right after coming back from Settings: worth trying now
  a = advise(ctx, trace('live', 'manual', [{ t: 'snapshot', snap: HOME }, click(HOME, 'Settings'), { t: 'snapshot', snap: SETTINGS }, click(SETTINGS, 'Home'), { t: 'snapshot', snap: HOME }]));
  const open = a.touchpoints.find((t) => t.label === 'Open list');
  assert.equal(open.status, 'tested');
  assert.equal(open.seq, true);
  assert.equal(open.warn, 'has misbehaved before');
});

test('code scan: finds routes, cuts a codebase into readable units, keeps progress', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { scan, writeSetup } = await import('../src/setup/scan.js');
  const root = mkdtempSync(join(tmpdir(), 'tg-scan-'));
  const put = (rel, text) => { mkdirSync(join(root, rel, '..'), { recursive: true }); writeFileSync(join(root, rel), text); };
  put('package.json', JSON.stringify({ dependencies: { next: '15', 'react-router-dom': '6', zustand: '4' } }));
  put('app/(shop)/orders/[id]/page.tsx', 'export default function P(){ return null }\n');
  put('app/page.tsx', 'export default function H(){ fetch("/api/items") }\n');
  put('src/routes.tsx', '<Route path="/settings/:tab" element={<S/>} />\nconst r = [{ path: "billing" }]\n');
  put('server/api.js', 'app.post("/api/orders", h)\n');
  put('node_modules/x/index.js', 'path: "/nope"\n');
  for (let i = 0; i < 6; i++) put(`src/features/f${i}/view.tsx`, Array.from({ length: 40 }, (_, n) => `const v${n} = ${n};`).join('\n'));
  const inv = scan(root, { maxUnitLoc: 100 });
  assert.deepEqual(inv.frameworks, ['Next.js', 'React Router', 'Zustand']);
  const routes = inv.routes.map((r) => r.route).sort();
  assert.deepEqual(routes, ['/', '/orders/[id]', '/settings/:tab', 'billing']);
  assert.deepEqual(inv.endpoints.map((e) => e.route), ['/api/orders']);
  assert.ok(inv.units.every((u) => u.loc <= 100));
  assert.equal(inv.units.reduce((a, u) => a + u.files.length, 0), inv.totals.files);
  assert.ok(inv.units.length < 8, 'small sibling folders are packed together');
  const first = writeSetup(root, inv).queue;
  first.units[0].status = 'done';
  writeFileSync(join(root, '.tapgraph/setup/queue.json'), JSON.stringify(first));
  assert.equal(writeSetup(root, scan(root, { maxUnitLoc: 100 })).queue.units[0].status, 'done', 'a re-scan keeps finished units');
});

test('hub + MCP: an agent can follow a session and send the tester a hint', async () => {
  const { mkdtempSync, existsSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { PassThrough } = await import('node:stream');
  const { startServer } = await import('../src/server/serve.js');
  const { runMcp } = await import('../src/server/mcp.js');
  const dir = mkdtempSync(join(tmpdir(), 'tg-hub-'));
  const hub = await startServer({ port: 0, map: buildGraph([crawl, manual]), model: MODEL, tracesDir: dir });
  const input = new PassThrough(); const output = new PassThrough();
  const rl = runMcp({ server: hub.url, input, output });
  const replies = new Map();
  let buf = '';
  output.on('data', (c) => { buf += c; let i; while ((i = buf.indexOf('\n')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); replies.get(m.id)?.(m); } });
  let nextId = 1;
  const rpc = (method, params) => new Promise((resolve) => { const id = nextId++; replies.set(id, resolve); input.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
  const call = async (name, args = {}) => JSON.parse((await rpc('tools/call', { name, arguments: args })).result.content[0].text);
  const post = (events) => fetch(hub.url + '/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ session: { id: 's1', baseUrl: 'http://app.test/' }, events }) });
  try {
    assert.equal((await rpc('initialize', { protocolVersion: '2025-06-18' })).result.serverInfo.name, 'tapgraph');
    assert.deepEqual((await rpc('tools/list')).result.tools.map((t) => t.name), ['live', 'wait_for_activity', 'history', 'gaps', 'hint']);
    assert.equal((await call('live')).ready, false);
    const waiting = call('wait_for_activity', { since: 0, timeout_seconds: 10 });
    await post([{ t: 'snapshot', snap: HOME }, click(HOME, 'Open list'), { t: 'snapshot', snap: LIST }]);
    const live = await waiting;
    assert.equal(live.screen.route, '/list');
    assert.deepEqual(live.screen.code.map((c) => c.screen), ['list']);
    assert.deepEqual((await call('history', { n: 5 })).map((h) => h.action), ['Open list']);
    assert.equal((await call('gaps')).screensNeverReached[0].name, 'Billing');
    await call('hint', { text: 'Press Delete, then go Home and reopen the list.' });
    assert.equal((await (await fetch(hub.url + '/hints')).json())[0].text, 'Press Delete, then go Home and reopen the list.');
    assert.equal((await fetch(hub.url + '/live', { headers: { origin: 'https://evil.example' } })).status, 403);
  } finally { rl.close(); hub.close(); }
  assert.ok(existsSync(join(dir, 's1.trace.json')), 'the session is saved as a trace for the team map');
});

test('scenarios: cause→effect checks are generated from who writes and who reads state', async () => {
  const { effectScenarios, compareExpected } = await import('../src/core/expected.js');
  const { prepare, advise } = await import('../src/core/live.js');
  const m = {
    version: 1,
    screens: [
      { id: 'home', name: 'Home', route: '/', reads: ['items'], touchpoints: [{ name: 'Open list' }, { name: 'Settings' }] },
      { id: 'list', name: 'Item list', route: '/list', reads: ['items'], touchpoints: [{ name: 'Delete', writes: ['items'] }, { name: 'Home' }] },
      { id: 'settings', name: 'Settings', route: '/settings', touchpoints: [{ name: 'Home' }] },
    ],
  };
  const fx = effectScenarios(m);
  assert.deepEqual(fx.map((e) => e.id), ['effect:list:delete>home']);       // Delete changes items; Home shows items
  assert.match(fx[0].why, /changes items, which Home shows/);
  // not covered by a walk that never deletes; covered once a tester deletes and then goes home
  assert.deepEqual(compareExpected([buildGraph([manual])], m).summary.effects, { total: 1, done: 0 });
  const deleted = trace('m3', 'manual', [{ t: 'snapshot', snap: HOME }, click(HOME, 'Open list'), { t: 'snapshot', snap: LIST }, click(LIST, 'Delete'), { t: 'snapshot', snap: EMPTY }, click(EMPTY, 'Home'), { t: 'snapshot', snap: HOME }]);
  const cmp = compareExpected([buildGraph([deleted])], m);
  assert.deepEqual(cmp.summary.effects, { total: 1, done: 1 });
  assert.deepEqual(cmp.summary.scenarios, { total: 6, done: 4 });           // 5 touch points + 1 effect; Settings and its Home untouched
  // live: before pressing Delete the tester is told what else it touches; after, the check is in progress
  const ctx = prepare(null, m);
  let a = advise(ctx, trace('l', 'manual', deleted.events.slice(0, 3)));
  assert.deepEqual(a.touchpoints.find((t) => t.label === 'Delete').affects, ['Home']);
  a = advise(ctx, trace('l', 'manual', deleted.events.slice(0, 5)));
  const q = a.sequences.find((s) => s.kind === 'effect');
  assert.equal(q.status, 'in-progress');
  assert.equal(q.next.screen, 'Home');
});

test('journal: every step in order with notes, as copy-ready text', async () => {
  const { prepare, timeline, stepsText } = await import('../src/core/live.js');
  const t = trace('j', 'manual', [
    { t: 'snapshot', snap: HOME }, click(HOME, 'Open list'), { t: 'snapshot', snap: LIST }, { t: 'mark', label: 'list looks short' },
    { t: 'action', type: 'input', el: el(9, 'textbox', 'Search'), elIndex: -1, before: LIST },
    click(LIST, 'Delete'), { t: 'request', method: 'DELETE', url: 'http://app.test/api/items/3', status: 500 }, { t: 'snapshot', snap: EMPTY },
  ]);
  const tl = timeline(prepare(null, null), t);
  assert.equal(tl.startUrl, 'http://app.test/');
  assert.deepEqual(tl.steps.map((s) => (s.note ? 'note' : s.type)), ['click', 'note', 'input', 'click']);
  assert.equal(tl.steps[3].n, 3);
  assert.equal(tl.steps[3].el.name, 'Delete');
  const text = stepsText(tl);
  assert.match(text, /^Start at http:\/\/app\.test\/\n1\. Click “Open list” → \/list\n {3}\(list looks short\)\n2\. Type into “Search” → \/list\n3\. Click “Delete” → \/list {2}\[failed: DELETE \/api\/items\/:id → 500\]$/);
  assert.equal(stepsText(tl, 0).split('\n').length, 2);
});
