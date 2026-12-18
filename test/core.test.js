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
  assert.equal(routeOf('http://a.test/admin/notification-preferences'), '/admin/notification-preferences'); // long page names are pages
  assert.equal(routeOf('http://a.test/a/services-and-categories/history'), '/a/services-and-categories/history');
  assert.equal(routeOf('http://a.test/s/V1StGXR8_Z5jdHi6B-myT'), '/s/:id');                                     // a long slug id is still an id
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
  assert.equal(map.states[a.screen.id].label, '/list [Delete]');
  assert.equal(a.screen.label, 'Item list [Delete]');         // the page has no heading: the code model's name reads better than a URL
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
  // the whole scenario, step by step, so the panel can show every step and not only the next one
  assert.deepEqual(hz.steps.map((s) => [s.touch, s.done]), [['Delete', true], ['Home', false], ['Open list', false]]);
  assert.equal(hz.steps[0].screen, 'Item list');
  assert.equal(a.session.newActions, 1);                     // Delete was never tested by a person before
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
  // change one file of that unit: same id, but it must be read again
  const inv2 = scan(root, { maxUnitLoc: 100 });
  put(inv2.units[0].files[0], '// edited\nexport default function P(){ return 1 }\n');
  const q3 = writeSetup(root, scan(root, { maxUnitLoc: 100 })).queue;
  assert.equal(q3.units.find((u) => u.id === first.units[0].id).status, 'pending', 'a changed unit goes back to pending under the same id');
  assert.ok(q3.units.filter((u) => u.status === 'pending').length >= 1);
  assert.deepEqual(scan(root, { maxUnitLoc: 100 }).tests, [], 'no tests in this fixture');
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
    assert.deepEqual((await rpc('tools/list')).result.tools.map((t) => t.name), ['live', 'wait_for_activity', 'history', 'gaps', 'next', 'team', 'hint']);
    assert.equal((await call('live')).ready, false);
    const waiting = call('wait_for_activity', { since: 0, timeout_seconds: 10 });
    await post([{ t: 'snapshot', snap: HOME }, click(HOME, 'Open list'), { t: 'snapshot', snap: LIST }]);
    const live = await waiting;
    assert.equal(live.screen.route, '/list');
    // the agent's view is cut down: untested controls without page-matching details, the tested ones by name only
    assert.ok(live.touchpoints.length && live.touchpoints.every((t) => !('match' in t)));
    assert.ok(Array.isArray(live.alreadyTested));
    assert.deepEqual(live.screen.code.map((c) => c.screen), ['list']);
    assert.deepEqual((await call('history', { n: 5 })).map((h) => h.action), ['Open list']);
    assert.equal((await call('gaps')).screensNeverReached[0].name, 'Billing');
    const nx = await call('next', { n: 3 });                          // the agent asks where the tester could go from here
    assert.equal(nx.at.route, '/list');
    assert.ok(nx.places.length >= 1 && nx.places.every((p) => 'distance' in p && 'open' in p));
    await call('hint', { text: 'Press Delete, then go Home and reopen the list.' });
    assert.equal((await (await fetch(hub.url + '/hints')).json())[0].text, 'Press Delete, then go Home and reopen the list.');
    assert.equal((await fetch(hub.url + '/live', { headers: { origin: 'https://evil.example' } })).status, 403);

    // a second tester joins the same hub: each sees where the other is and what they already pressed here
    const post2 = (events) => fetch(hub.url + '/events', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ session: { id: 's2', baseUrl: 'http://app.test/', meta: { tester: 'Ravi', role: 'admin' } }, events }) });
    await post2([{ t: 'snapshot', snap: HOME }, click(HOME, 'Open list'), { t: 'snapshot', snap: LIST }, click(LIST, 'Delete'), { t: 'snapshot', snap: snap('/list', ['Delete', 'Undo']) }]);
    const tm = await call('team');
    assert.deepEqual(tm.testers.map((t) => t.id).sort(), ['s1', 's2']);
    assert.equal(tm.testers.find((t) => t.id === 's2').tester, 'Ravi');
    const forS1 = await (await fetch(hub.url + '/team?me=s1')).json();
    assert.deepEqual(forS1.alsoPressed.map((x) => x.by), [['Ravi']], 'Ravi pressed Delete on the screen s1 is on');
    assert.equal((await call('live', { session: 's1' })).sessionId, 's1');
    assert.deepEqual([(await call('live')).sessionId, (await call('live')).tester.name], ['s2', 'Ravi'], 'by default: whoever acted last');
    await call('hint', { text: 'only for Ravi', session: 's2' });
    assert.deepEqual((await (await fetch(hub.url + '/hints?session=s1')).json()).map((h) => h.text), ['Press Delete, then go Home and reopen the list.']);
    assert.ok((await (await fetch(hub.url + '/hints?session=s2')).json()).some((h) => h.text === 'only for Ravi'));
  } finally { rl.close(); hub.close(); }
  // a hub other machines can reach must have a token, and refuses requests without it
  await assert.rejects(async () => startServer({ port: 0, host: '0.0.0.0' }), /needs --token/);
  const shared = await startServer({ port: 0, token: 'sesame', tracesDir: dir });
  try {
    assert.equal((await fetch(shared.url + '/live')).status, 401);
    assert.equal((await fetch(shared.url + '/live', { headers: { 'x-tapgraph-token': 'sesame' } })).status, 200);
  } finally { shared.close(); }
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
  assert.deepEqual(fx.map((e) => e.id), ['effect:list:delete>items']);      // Delete changes items; Home shows items
  assert.match(fx[0].why, /changes items, which Home shows/);
  // not covered by a walk that never deletes; covered once a tester deletes and then goes home
  // two checks: the action that changes items is followed by a look at a place showing them, and that place is looked at after a change
  assert.deepEqual(compareExpected([buildGraph([manual])], m).summary.effects, { total: 2, done: 0 });
  const deleted = trace('m3', 'manual', [{ t: 'snapshot', snap: HOME }, click(HOME, 'Open list'), { t: 'snapshot', snap: LIST }, click(LIST, 'Delete'), { t: 'snapshot', snap: EMPTY }, click(EMPTY, 'Home'), { t: 'snapshot', snap: HOME }]);
  const cmp = compareExpected([buildGraph([deleted])], m);
  assert.deepEqual(cmp.summary.effects, { total: 2, done: 2 });
  assert.equal(cmp.summary.effectPairs, 1);
  assert.deepEqual(cmp.summary.scenarios, { total: 7, done: 5 });           // 5 touch points + 2 cause→effect checks; Settings and its Home untouched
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

test('roles and variants: a scenario counts once per role; variants are ticked by the tester', async () => {
  const { compareExpected } = await import('../src/core/expected.js');
  const m = { version: 1, screens: [
    { id: 'home', name: 'Home', route: '/', roles: ['admin', 'member'], variants: ['first visit', 'returning'], touchpoints: [{ name: 'Open list' }] },
    { id: 'list', name: 'Item list', route: '/list', touchpoints: [{ name: 'Home' }] },
  ] };
  const asAdmin = { ...manual, id: 'a', meta: { role: 'Admin' }, events: [...manual.events, { t: 'variant', screen: 'home', variant: 'returning' }] };
  let c = compareExpected([buildGraph([asAdmin])], m);
  assert.deepEqual(c.summary.scenarios, { total: 4, done: 3 });           // 2 touch points + 2 variants; one variant unticked
  assert.deepEqual(c.summary.matrix, { total: 5, done: 3 });              // "Open list" is owed once more, as member
  assert.deepEqual(c.screens[0].touchpoints[0].doneRoles, ['admin']);
  c = compareExpected([buildGraph([asAdmin, { ...manual, id: 'b', meta: { role: 'member' } }])], m);
  assert.deepEqual(c.summary.matrix, { total: 5, done: 4 });
  assert.equal(compareExpected([buildGraph([{ ...asAdmin, source: 'crawl' }])], m).summary.variants.done, 0, 'only testers can tick a variant');
});

test('live advice stays fast on a long session against a large map', async () => {
  const { prepare, advise, timeline } = await import('../src/core/live.js');
  const screens = Array.from({ length: 300 }, (_, i) => snap('/s' + i, ['Next', 'Prev', 'A' + (i % 7), 'B' + (i % 5)]));
  const walkOf = (n, seed) => { const ev = [{ t: 'snapshot', snap: screens[0] }]; let at = 0; for (let k = 0; k < n; k++) { const to = (at + 1 + ((k * seed) % 3)) % 300; ev.push(click(screens[at], k % 2 ? 'Next' : 'A' + (at % 7)), { t: 'snapshot', snap: screens[to] }); at = to; } return ev; };
  const map = buildGraph([trace('big-crawl', 'crawl', walkOf(6000, 7)), trace('big-manual', 'manual', walkOf(1500, 5))]);
  const ctx = prepare(map, null);
  const session = trace('long', 'manual', walkOf(1500, 11));
  const t0 = Date.now();
  const a = advise(ctx, session);
  const tl = timeline(ctx, session);
  const ms = Date.now() - t0;
  assert.equal(a.session.actions, 1500);
  assert.equal(tl.steps.length, 1500);
  assert.ok(ms < 1500, `advice for a 1,500-step session took ${ms} ms`);
});

test('code model at scale: agreed screen ids from the scanner, shared components spread on merge', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { scan } = await import('../src/setup/scan.js');
  const { mergeModels, validateModel } = await import('../src/core/expected.js');
  const root = mkdtempSync(join(tmpdir(), 'tg-ids-'));
  const put = (rel, text) => { mkdirSync(join(root, rel, '..'), { recursive: true }); writeFileSync(join(root, rel), text); };
  put('app/bookings/[status]/page.tsx', 'export default 1\n'); put('app/page.tsx', 'export default 1\n'); put('app/bookings/[uid]/page.tsx', 'export default 1\n');
  assert.deepEqual(scan(root).routes.map((r) => r.screenId).sort(), ['bookings-status', 'bookings-uid', 'home']);
  // two units, read separately, agree on the id; a third describes a shared header once
  const merged = mergeModels([
    { version: 1, screens: [{ id: 'bookings-status', route: '/bookings/[status]', touchpoints: [{ name: 'Cancel booking' }] }, { id: 'home', route: '/' }] },
    { version: 1, screens: [{ id: 'bookings-status', route: '/bookings/[status]', touchpoints: [{ name: 'Reschedule' }] }] },
    { version: 1, components: [{ id: 'top-bar', usedBy: 'all', reads: ['auth.user'], touchpoints: [{ name: 'Sign out', writes: ['auth.user'] }] }] },
  ]);
  assert.deepEqual(validateModel(merged), []);
  assert.deepEqual(merged.screens[0].touchpoints.map((t) => t.name), ['Cancel booking', 'Reschedule']);
  // the shared header is ONE owner with one "Sign out", met on every screen: counted once, matched anywhere
  const { indexModel } = await import('../src/core/expected.js');
  const idx = indexModel(merged);
  assert.deepEqual(idx.onScreen.get('bookings-status').map((x) => x.tp.name), ['Cancel booking', 'Reschedule', 'Sign out']);
  assert.deepEqual(idx.onScreen.get('home').map((x) => x.tp.name), ['Sign out']);
  assert.equal(idx.owners.reduce((a, o) => a + o.tps.length, 0), 3);
  assert.ok(validateModel({ version: 1, screens: [], components: [{ id: 'c', usedBy: ['ghost'] }] }).length);
});

test('apps without landmarks: site chrome is learned from what repeats across routes; screens are named by the highlighted menu item', async () => {
  const { learnChrome } = await import('../src/core/fingerprint.js');
  // a div-built sidebar: nothing is marked as nav, the page title is always the product name
  const side = (cur, pinned) => ['Budget', 'Reports', 'Schedules', 'Settings'].map((n, i) => ({ role: 'link', name: n, tag: 'a', struct: pinned ? 'div.side>a' : 'div.float>a', selector: 'a', region: 'main', ...(n === cur ? { current: true } : {}) }))
    .concat([{ role: 'button', name: pinned ? 'Unpin sidebar' : 'Pin sidebar', tag: 'button', struct: 'div>button', selector: 'b', region: 'main' }]);
  const page = (path, cur, body, pinned = true) => ({ url: 'http://app.test' + path, title: 'Acme', headings: [], hasH1: false, dialog: null, elements: [...side(cur, pinned), ...body.map((n) => ({ role: 'button', name: n, tag: 'button', struct: 'main>button', selector: 'x', region: 'main' }))].map((e, i) => ({ ...e, i })) });
  const B = page('/budget', 'Budget', ['Add category']); const R = page('/reports', 'Reports', ['New report']); const S = page('/schedules', 'Schedules', ['Add schedule']);
  const Bfloat = page('/budget', 'Budget', ['Add category'], false);
  assert.deepEqual(learnChrome([B, R, S]), ['button|Unpin sidebar', 'link|Budget', 'link|Reports', 'link|Schedules', 'link|Settings']);
  const nav = (from, name) => { const e = from.elements.find((x) => x.name === name); return { t: 'action', type: 'click', el: e, elIndex: e.i, before: from }; };
  const g = buildGraph([trace('c', 'crawl', [{ t: 'snapshot', snap: B }, nav(B, 'Reports'), { t: 'snapshot', snap: R }, nav(R, 'Schedules'), { t: 'snapshot', snap: S }, nav(S, 'Budget'), { t: 'snapshot', snap: B }, nav(B, 'Unpin sidebar'), { t: 'snapshot', snap: Bfloat },
    nav(Bfloat, 'Reports'), { t: 'snapshot', snap: page('/reports', 'Reports', ['New report'], false) }, nav(page('/reports', 'Reports', ['New report'], false), 'Schedules'), { t: 'snapshot', snap: page('/schedules', 'Schedules', ['Add schedule'], false) }])]);
  assert.deepEqual(Object.values(g.states).map((s) => s.label).sort(), ['Budget', 'Reports', 'Schedules'], 'pinning the sidebar is context, not a fourth screen; names come from the current menu item');
  assert.ok(Object.values(g.transitions).every((t) => t.global), 'menu clicks and the sidebar toggle are recognised as site-wide controls');
  // the learned chrome travels with the map, so a live session computes the same screen ids
  const { prepare, advise } = await import('../src/core/live.js');
  const a = advise(prepare(g, null), trace('live', 'manual', [{ t: 'snapshot', snap: Bfloat }]));
  assert.equal(a.screen.known, true);
  assert.equal(a.screen.label, 'Budget');
});

test('code model on a real-shaped app: dialogs scope their controls, one screen can have several URLs', async () => {
  const { mergeModels, compareExpected, normRoute } = await import('../src/core/expected.js');
  assert.equal(normRoute('/reports/*'), '/reports/*');
  const m = mergeModels([{ version: 1,
    screens: [{ id: 'accounts', name: 'Accounts', route: '/accounts/:id', routes: ['/accounts'], touchpoints: [{ name: 'Add rule' }, { name: 'Add schedule' }] }, { id: 'reports', route: '/reports/*', touchpoints: [] }],
    components: [
      { id: 'modal-rule', dialog: 'Rule', usedBy: ['accounts'], touchpoints: [{ name: 'Save', writes: ['server.rules'] }] },
      { id: 'modal-schedule', dialog: 'Schedule', usedBy: ['accounts'], touchpoints: [{ name: 'Save', writes: ['server.schedules'] }] },
    ] }]);
  const page = snap('/accounts/onbudget', ['Add rule', 'Add schedule']);                // a literal URL, not an id
  const ruleDlg = snap('/accounts/onbudget', ['Save', 'Cancel'], { dialog: 'Rule' });
  const t = trace('m', 'manual', [{ t: 'snapshot', snap: page }, click(page, 'Add rule'), { t: 'snapshot', snap: ruleDlg }, click(ruleDlg, 'Save'), { t: 'snapshot', snap: page },
    click(page, 'Add rule'), { t: 'snapshot', snap: snap('/reports/custom/abc', ['x']) }]);
  const c = compareExpected([buildGraph([t])], m);
  assert.equal(c.screens[0].tested, true, '/accounts/:id covers /accounts/onbudget');
  assert.equal(c.screens[1].seen, true, '/reports/* covers deeper report URLs');
  assert.deepEqual(c.components.map((x) => [x.id, x.dialog, x.touchpoints[0].tested]), [['modal-rule', 'Rule', true], ['modal-schedule', 'Schedule', false]], 'Save in the Rule dialog does not tick Save in the Schedule dialog');
  assert.deepEqual(c.summary.touchpoints, { total: 4, done: 2 });          // Add rule, Add schedule, and one Save per dialog
  assert.deepEqual(c.unexpected, []);
});

test('code model on a real-shaped app: one click ticks one control, ".+" is not a pattern, steps use the model\'s patterns', async () => {
  const { mergeModels, compareExpected, indexModel, lintModel, stepMatches } = await import('../src/core/expected.js');
  const { prepare, advise } = await import('../src/core/live.js');
  const m = mergeModels([
    { version: 1, screens: [{ id: 'budget', name: 'Budget', route: '/budget', variants: ['Wide', 'empty'],
      touchpoints: [{ name: 'Budget' }, { name: 'Rename budget' }, { name: 'Search budget' }, { name: 'Category row', pattern: '.+' }, { name: 'Budgeted amount', pattern: '^-?[\\d#.,]+$', writes: ['budget.amounts'] }, { name: 'Switch file' }] }] },
    { version: 1, screens: [{ id: 'budget', route: '/budget', variants: ['wide', 'narrow'], touchpoints: [{ name: 'Reports' }] }],
      components: [{ id: 'sidebar', usedBy: ['budget'], touchpoints: [{ name: 'Reports' }, { name: 'Add account' }] }],
      hazards: [
        { id: 'arrive-first', why: 'w', steps: [{ screen: 'budget' }, { screen: 'budget', touch: 'Switch file' }] },
        { id: 'amount-then-switch', why: 'w', steps: [{ screen: 'budget', touch: 'Budgeted amount' }, { screen: 'budget', touch: 'Switch file' }] },
        { id: 'unknown-words', why: 'w', steps: [{ screen: 'budget', touch: 'Merge and edit rule' }] },
      ] },
  ]);
  assert.deepEqual(m.screens[0].variants, ['Wide', 'empty', 'narrow'], 'the same variant named by two units is one variant');
  const idx = indexModel(m);
  const names = (label, st = { route: '/budget' }) => idx.touched(label, st).map((h) => h.owner.id + ':' + h.tp.name);
  assert.deepEqual(names('Budget'), ['budget:Budget'], 'not Rename budget, not Search budget');
  assert.deepEqual(names('Reports'), ['sidebar:Reports'], 'listed by the screen and by its component: counted once, in the component');
  assert.deepEqual(names('Start budgeting'), [], 'a catch-all pattern does not swallow an unknown button');
  assert.deepEqual(names('Food (any of 12)'), ['budget:Category row'], 'it does match a repeated row');
  assert.deepEqual(names('1,250.00'), ['budget:Budgeted amount']);
  assert.equal(compareExpected([], m).summary.touchpoints.total, 8);       // 6 on the screen + 2 in the sidebar
  const lint = lintModel(m).join('\n');
  assert.match(lint, /1 touch points have a pattern that matches any text/);
  assert.match(lint, /unknown-words step 1: "Merge and edit rule" is not a touch point/);
  assert.doesNotMatch(lint, /amount-then-switch/);

  const B = snap('/budget', ['Budget', '1,250.00', 'Switch file']);
  const t = trace('m', 'manual', [{ t: 'snapshot', snap: B }, click(B, '1,250.00'), { t: 'snapshot', snap: snap('/budget', ['Budget', '1,300.00', 'Switch file']) }]);
  const g = buildGraph([t]);
  assert.equal(stepMatches(g, Object.values(g.transitions)[0], m.hazards[1].steps[0], idx), true, 'the step names the touch point; the touch point knows what its label looks like');
  const a = advise(prepare(null, m), t);
  const st = Object.fromEntries(a.sequences.map((q) => [q.id, q.status]));
  assert.equal(st['amount-then-switch'], 'in-progress');
  assert.equal(st['arrive-first'], 'open', 'standing on a screen does not start a sequence');
});

test('shortcuts, drags and swipes: the recorder cannot see them, so the tester ticks them and they count', async () => {
  const { manualPlan, indexModel, compareExpected } = await import('../src/core/expected.js');
  const m = { version: 1, screens: [{ id: 'list', name: 'List', route: '/list', touchpoints: [
    { name: 'Save' }, { name: 'Undo', kind: 'shortcut', does: 'Ctrl+Z takes back the last change' }, { name: 'Reorder rows', kind: 'drag' },
  ] }] };
  const plan = manualPlan(indexModel(m));
  assert.deepEqual(plan.probes.map((p) => p.tp.name + ': ' + p.try), ['Undo: Use it', 'Reorder rows: Use it']);
  assert.equal(plan.probes[0].expect, 'Ctrl+Z takes back the last change');
  const tick = (ids) => [{ baseUrl: 'http://x', states: {}, transitions: {}, walks: [], checks: ids.map((id) => ({ id, source: 'manual' })) }];
  const tp = (cmp, name) => cmp.screens[0].touchpoints.find((t) => t.name === name);
  assert.equal(tp(compareExpected(tick([]), m), 'Undo').tested, false);
  const after = compareExpected(tick([plan.probes[0].id]), m);
  assert.equal(tp(after, 'Undo').tested, true, 'ticked: the shortcut counts as tested');
  assert.equal(tp(after, 'Reorder rows').tested, false);
  assert.equal(tp(after, 'Save').tested, false, 'an ordinary button is never ticked by hand');
  // a crawler's tick would not count, like everything else a crawler does
  const crawled = compareExpected([{ ...tick([])[0], checks: [{ id: plan.probes[0].id, source: 'crawler' }] }], m);
  assert.equal(tp(crawled, 'Undo').tested, false);
});

test('probes and all-pairs combinations: generated from the model, ticked by the tester, counted as scenarios', async () => {
  const { allPairs, manualPlan, indexModel, compareExpected, validateModel } = await import('../src/core/expected.js');
  const { prepare, advise } = await import('../src/core/live.js');
  // all pairs: six on/off switches are 64 combinations; every pair of values must appear in far fewer rows
  const six = Array.from({ length: 6 }, (_, i) => ({ name: 'f' + i, values: ['on', 'off'] }));
  const rows = allPairs(six);
  assert.ok(rows.length <= 10, `expected about 6-8 rows, got ${rows.length}`);
  for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) for (const a of ['on', 'off']) for (const b of ['on', 'off']) assert.ok(rows.some((r) => r[i] === a && r[j] === b), `pair f${i}=${a}, f${j}=${b} is covered`);
  assert.deepEqual(allPairs([{ name: 'only', values: ['a', 'b', 'c'] }]), [['a'], ['b'], ['c']], 'one control: each value once');
  const mixed = allPairs([{ name: 'x', values: ['1', '2', '3'] }, { name: 'y', values: ['a', 'b'] }]);
  assert.equal(mixed.length, 6);

  const m = { version: 1, screens: [{ id: 'checkout', name: 'Checkout', route: '/checkout', touchpoints: [
    { name: 'Place order', repeat: 'no in-flight guard (app.js:89)' },
    { name: 'Coupon code', probes: [{ try: 'Apply an unknown code', expect: 'a message', why: 'app.js:82' }] },
    { name: 'Delivery', form: 'Order', options: ['Standard', 'Express', 'Pickup'] }, { name: 'Gift wrap', form: 'Order', options: ['off', 'on'] },
  ] }], hazards: [{ id: 'h', why: 'w', needs: 'two users', steps: [{ screen: 'checkout', touch: 'Place order' }] }] };
  assert.deepEqual(validateModel(m), []);
  assert.match(validateModel({ version: 1, screens: [{ id: 'a', route: '/a', touchpoints: [{ name: 'x', options: ['one'] }] }] }).join(), /options must be a list of at least two/);
  const plan = manualPlan(indexModel(m));
  assert.equal(plan.probes.length, 2);
  assert.match(plan.probes.find((p) => p.tp.name === 'Place order').try, /twice/);
  assert.equal(plan.combos.length, 6);                                     // 3 x 2, every pair once
  // switches that merely share a page are not a form: each value once, no pairing
  const loose = manualPlan(indexModel({ version: 1, screens: [{ id: 's', route: '/s', touchpoints: [{ name: 'Theme', options: ['Light', 'Dark', 'Auto'] }, { name: 'Compact', options: ['off', 'on'] }] }] }));
  assert.deepEqual(loose.combos.map((c) => c.values.map((v) => v.name + '=' + v.value).join()), ['Theme=Light', 'Theme=Dark', 'Theme=Auto', 'Compact=off', 'Compact=on']);
  // a second pass over a unit adds probes and options to controls the first pass already described
  const { mergeModels } = await import('../src/core/expected.js');
  const two = mergeModels([
    { version: 1, screens: [{ id: 'a', route: '/a', touchpoints: [{ name: 'Save', does: 'POST /a', writes: ['x'] }] }] },
    { version: 1, screens: [{ id: 'a', route: '/a', touchpoints: [{ name: 'Save', does: 'ignored: the first reading stands', writes: ['y'], repeat: 'no guard (a.js:3)', probes: [{ try: 'Save with the name empty' }] }] }] },
  ]);
  assert.deepEqual(two.screens[0].touchpoints, [{ name: 'Save', does: 'POST /a', writes: ['x', 'y'], repeat: 'no guard (a.js:3)', probes: [{ try: 'Save with the name empty' }] }]);

  const S = snap('/checkout', ['Place order', 'Coupon code', 'Delivery', 'Gift wrap']);
  const t = trace('m', 'manual', [{ t: 'snapshot', snap: S }, { t: 'check', id: plan.probes[0].id }, { t: 'check', id: plan.combos[0].id }]);
  const cmp = compareExpected([buildGraph([t])], m);
  assert.deepEqual([cmp.summary.probes, cmp.summary.combos], [{ total: 2, done: 1 }, { total: 6, done: 1 }]);
  assert.equal(cmp.summary.scenarios.total, 4 + 1 + 2 + 6);                // touch points + hazard + probes + combos
  assert.equal(cmp.summary.scenarios.done, 2);
  const crawl = compareExpected([buildGraph([trace('c', 'crawler', [{ t: 'snapshot', snap: S }, { t: 'check', id: plan.probes[1].id }])])], m);
  assert.equal(crawl.summary.probes.done, 0, 'only a person can tick');

  const a = advise(prepare(null, m), t);
  const po = a.touchpoints.find((x) => x.label === 'Place order');
  assert.equal(po.probes.length, 1);
  assert.equal(po.probes[0].seen, plan.probes[0].tp.name === 'Place order');
  assert.equal(a.screen.combos.length, 1);
  assert.deepEqual(a.screen.combos[0].factors, ['Delivery', 'Gift wrap']);
  assert.equal(a.screen.combos[0].rows.filter((r) => r.seen).length, 1);
  assert.equal(a.sequences.find((q) => q.id === 'h').needs, 'two users');
});

test('where next: nearest untested ground first, recorded routes before routes that only the code suggests', async () => {
  const { compareExpected } = await import('../src/core/expected.js');
  const { prepare } = await import('../src/core/live.js');
  const { nextUp, distances, legsTo } = await import('../src/core/guide.js');
  const m = { version: 1, screens: [
    { id: 'home', name: 'Home', route: '/', touchpoints: [{ name: 'List', goesTo: 'list' }, { name: 'Settings', goesTo: 'settings' }] },
    { id: 'list', name: 'Item list', route: '/list', touchpoints: [{ name: 'Open item', goesTo: 'item' }, { name: 'Delete', probes: [{ try: 'Delete the last one' }] }] },
    { id: 'item', name: 'Item', route: '/items/:id', touchpoints: [{ name: 'Rename' }] },
    { id: 'settings', name: 'Settings', route: '/settings', touchpoints: [{ name: 'Save' }, { name: 'Advanced', goesTo: 'advanced' }] },
    { id: 'advanced', name: 'Advanced settings', route: '/settings/advanced', touchpoints: [{ name: 'Reset' }] },
    { id: 'island', name: 'Island', route: '/island/:id', touchpoints: [{ name: 'Wave' }] },
  ], hazards: [{ id: 'reset-then-rename', risk: 'high', why: 'w', needs: 'an item', steps: [{ screen: 'advanced', touch: 'Reset' }, { screen: 'item', touch: 'Rename' }] }],
    journeys: [{ id: 'tidy', priority: 'normal', steps: [{ screen: 'list', touch: 'Delete' }] }] };
  // the team map: a tester went Home -> List -> Item, and Home -> Settings. Nobody opened Advanced.
  const H = snap('/', ['List', 'Settings']); const L = snap('/list', ['Open item', 'Delete']); const I = snap('/items/7', ['Rename']); const S = snap('/settings', ['Save', 'Advanced']);
  const team = trace('t', 'manual', [{ t: 'snapshot', snap: H }, click(H, 'List'), { t: 'snapshot', snap: L }, click(L, 'Open item'), { t: 'snapshot', snap: I },
    { t: 'reset' }, { t: 'snapshot', snap: H }, click(H, 'Settings'), { t: 'snapshot', snap: S }]);
  const map = buildGraph([team]);
  const ctx = prepare(map, m);
  const here = Object.values(map.states).find((s) => s.route === '/');
  const d = distances(map, here);
  const item = Object.values(map.states).find((s) => s.route === '/items/:id');
  assert.deepEqual(legsTo(map, d, item.id).map((l) => l.press), ['List', 'Open item']);

  const n = nextUp(ctx, compareExpected([map], m), here);
  const by = Object.fromEntries(n.places.map((p) => [p.screen, p]));
  assert.equal(n.here, null, 'everything on Home was pressed');
  assert.deepEqual(n.places.map((p) => p.screen), ['list', 'settings', 'item', 'advanced', 'island'], 'nearest first; a recorded route beats a route from the code; unreachable last');
  assert.equal(by.list.distance, 1);
  assert.deepEqual(by.list.open, { touchpoints: 1, probes: 1, combos: 0, variants: 0, changed: 0 });   // Delete was never pressed, and has a probe
  assert.deepEqual(by.item.steps.map((l) => l.press), ['List', 'Open item']);
  assert.equal(by.item.fromCode, false);
  assert.deepEqual([by.advanced.distance, by.advanced.fromCode, by.advanced.steps.map((l) => l.press)], [2, true, ['Settings', 'Advanced']], 'nobody has been there: the code says how');
  assert.deepEqual([by.island.distance, by.island.address], [null, null], 'no route at all, and its address has a parameter');
  assert.equal(by.settings.address, '/settings');
  // sequences: by importance, then by how far their first step is
  assert.deepEqual(n.sequences.map((q) => [q.id, q.distance, q.needs]), [['reset-then-rename', 2, 'an item'], ['tidy', 1, undefined]]);
  assert.deepEqual(n.sequences[0].start, { screen: 'Advanced settings', touch: 'Reset' });
});

test('layouts: one address, two screens; a click in the wide window does not tick the narrow menu', async () => {
  const { indexModel, compareExpected, lintModel } = await import('../src/core/expected.js');
  const { prepare } = await import('../src/core/live.js');
  const { nextUp } = await import('../src/core/guide.js');
  const m = { version: 1, app: { narrowBelow: 512 }, screens: [
    { id: 'payees', name: 'Payees', route: '/payees', when: 'wide', touchpoints: [{ name: 'Merge' }] },
    { id: 'payees-narrow', name: 'Payees (narrow)', route: '/payees', when: 'narrow', touchpoints: [{ name: 'Swipe to delete' }] },
  ], components: [
    { id: 'sidebar', usedBy: 'all', when: 'wide', touchpoints: [{ name: 'Reports' }] },
    { id: 'tabs', usedBy: 'all', when: 'narrow', touchpoints: [{ name: 'Reports' }, { name: 'More' }] },
    { id: 'help', usedBy: 'all', touchpoints: [{ name: 'Help' }] },
  ], hazards: [{ id: 'swipe', why: 'w', steps: [{ screen: 'payees-narrow', touch: 'Swipe to delete' }] }] };
  assert.deepEqual(lintModel(m), [], 'declared alternatives are neither twins nor a shared address');
  const noBreakpoint = lintModel({ ...m, app: {} }).join('\n');
  assert.match(noBreakpoint, /app\.narrowBelow/);
  const idx = indexModel(m);
  const wide = { route: '/payees', vw: 1400 }; const narrow = { route: '/payees', vw: 390 }; const unknown = { route: '/payees' };
  const who = (st) => idx.touched('Reports', st).map((h) => h.owner.id);
  assert.deepEqual([who(wide), who(narrow), who(unknown)], [['sidebar'], ['tabs'], ['sidebar', 'tabs']]);
  assert.deepEqual(idx.screensFor(wide).map((s) => s.id), ['payees']);
  assert.deepEqual(idx.screensFor(narrow).map((s) => s.id), ['payees-narrow']);

  const W = { ...snap('/payees', ['Merge', 'Reports', 'Help']), vw: 1400 };
  const t = trace('w', 'manual', [{ t: 'snapshot', snap: W }, click(W, 'Reports'), { t: 'snapshot', snap: { ...snap('/payees', ['Merge', 'Reports', 'Help', 'x']), vw: 1400 } }]);
  const g = buildGraph([t]);
  const cmp = compareExpected([g], m);
  assert.deepEqual(cmp.screens.map((s) => [s.id, s.tested]), [['payees', true], ['payees-narrow', false]]);
  assert.deepEqual(cmp.components.map((c) => [c.id, c.touchpoints.filter((x) => x.tested).length]), [['sidebar', 1], ['tabs', 0], ['help', 0]]);
  // the guide does not send a wide-window tester to the narrow menu; it says what is waiting there
  const here = Object.values(g.states)[0];
  const n = nextUp(prepare(g, m), cmp, here);
  assert.deepEqual(n.otherLayout, { layout: 'narrow', narrowBelow: 512, touchpoints: 3, probes: 0, combos: 0, sequences: 1 });
  assert.deepEqual(n.here.open.touchpoints, 2);                                  // Merge and Help
  assert.equal(n.sequences.length, 0);

  // a unit that only renders narrow says so once; the merge stamps its controls, also on a screen it shares with a wide unit
  const { mergeModels } = await import('../src/core/expected.js');
  const merged = mergeModels([
    { version: 1, app: { narrowBelow: 512 }, screens: [{ id: 'budget', route: '/budget', touchpoints: [{ name: 'Save' }, { name: 'Copy last month' }] }] },
    { version: 1, when: 'narrow', screens: [{ id: 'budget', route: '/budget', touchpoints: [{ name: 'Save' }, { name: 'Open sheet' }] }], components: [{ id: 'tabs', usedBy: ['budget'], touchpoints: [{ name: 'More' }] }] },
  ]);
  assert.deepEqual(merged.screens[0].touchpoints.map((t) => [t.name, t.when]), [['Save', undefined], ['Copy last month', undefined], ['Save', 'narrow'], ['Open sheet', 'narrow']]);
  assert.equal(merged.components[0].when, 'narrow');
  const mi = indexModel(merged);
  assert.deepEqual(mi.touched('Save', { route: '/budget', vw: 1400 }).map((h) => h.tp.when), [null]);
  assert.deepEqual(mi.touched('Save', { route: '/budget', vw: 400 }).map((h) => h.tp.when).sort(), ['narrow', null].sort(), 'narrow window: the unmarked one may be shared, so both count');
  assert.deepEqual(mi.touched('Open sheet', { route: '/budget', vw: 1400 }), []);
});

test('bug report: steps, requests, errors and the code\'s view are filled in; a reported bug warns the next tester', async () => {
  const { prepare, advise, bugReport, timeline } = await import('../src/core/live.js');
  const m = { version: 1, screens: [{ id: 'cart', name: 'Cart', route: '/cart', touchpoints: [{ name: 'Remove', does: 'removes the line; no request', writes: ['cart.lines'] }, { name: 'Apply coupon', writes: ['cart.coupon'] }] }],
    hazards: [{ id: 'stale', name: 'Coupon outlives its item', why: 'removeLine() keeps the coupon (cart.js:22)', steps: [{ screen: 'cart', touch: 'Apply coupon' }, { screen: 'cart', touch: 'Remove' }] }] };
  const C = snap('/cart', ['Remove', 'Apply coupon']); const C2 = snap('/cart', ['Remove', 'Remove coupon']); const E = snap('/cart', ['Continue shopping']);
  const t = trace('s', 'manual', [{ t: 'snapshot', snap: C }, click(C, 'Apply coupon'), { t: 'snapshot', snap: C2 }, click(C2, 'Remove'),
    { t: 'request', method: 'POST', url: 'http://app.test/api/cart', status: 500 }, { t: 'error', message: 'TypeError: price' }, { t: 'snapshot', snap: E }]);
  t.meta = { tester: 'asha', role: 'customer', build: '2.14' };
  const ctx = prepare(null, m);
  const md = bugReport(ctx, t, { title: 'Cart breaks after removing the item', actual: 'blank total', expected: 'empty cart', screenshot: 'bug.png', traceFile: 'bug.trace.json' });
  assert.match(md, /^# Cart breaks after removing the item/);
  assert.match(md, /tester asha, signed in as customer, build 2\.14/);
  assert.match(md, /1\. Click “Apply coupon”[^\n]*\n2\. Click “Remove”/);
  assert.match(md, /\*\*Failed requests: POST \/api\/cart → 500\*\*/);
  assert.match(md, /\*\*JavaScript errors: TypeError: price\*\*/);
  assert.match(md, /“Remove” \(Cart\): removes the line; no request\. Changes: cart\.lines/);
  assert.match(md, /Risky sequence just completed: \*\*Coupon outlives its item\*\*\. removeLine\(\) keeps the coupon/);
  assert.match(md, /Screenshot: `bug\.png`/);
  assert.doesNotMatch(md, /undefined|\[object/);

  // the bug is an event in the trace: it shows in the journal, in the team map's findings, and on that control next time
  t.events.push({ t: 'bug', title: 'Cart breaks after removing the item', ts: 5 });
  assert.ok(timeline(ctx, t).steps.some((s) => s.note && /Bug reported: Cart breaks/.test(s.label)));
  const map = buildGraph([t]);
  assert.equal(map.bugs.length, 1);
  assert.ok(analyze(map).findings.some((f) => f.kind === 'reported' && /Cart breaks/.test(f.title) && f.repro.length === 2));
  const later = trace('s2', 'manual', [{ t: 'snapshot', snap: C }, click(C, 'Apply coupon'), { t: 'snapshot', snap: C2 }]);
  const a = advise(prepare(map, m), later);
  assert.match(a.touchpoints.find((x) => x.label === 'Remove').warn, /bug reported here: Cart breaks/);
});

test('changed in this build: controls whose code changed are owed a fresh test, and come first', async () => {
  const { compareExpected, gapsMarkdown } = await import('../src/core/expected.js');
  const { prepare, advise } = await import('../src/core/live.js');
  const { nextUp } = await import('../src/core/guide.js');
  const m = { version: 1, screens: [
    { id: 'home', name: 'Home', route: '/', touchpoints: [{ name: 'List', goesTo: 'list' }, { name: 'Billing', goesTo: 'billing' }] },
    { id: 'list', name: 'Item list', route: '/list', touchpoints: [{ name: 'Delete' }] },
    { id: 'billing', name: 'Billing', route: '/billing', touchpoints: [{ name: 'Pay' }] },
  ], hazards: [{ id: 'pay-twice', why: 'w', steps: [{ screen: 'billing', touch: 'Pay' }] }] };
  const H = snap('/', ['List', 'Billing']); const L = snap('/list', ['Delete']); const B = snap('/billing', ['Pay']); const B2 = snap('/billing', ['Pay', 'Receipt']);
  // last week a tester pressed everything
  const old = trace('old', 'manual', [{ t: 'snapshot', snap: H }, click(H, 'List'), { t: 'snapshot', snap: L }, click(L, 'Delete'), { t: 'snapshot', snap: snap('/list', ['Delete', 'Undo']) },
    { t: 'reset' }, { t: 'snapshot', snap: H }, click(H, 'Billing'), { t: 'snapshot', snap: B }, click(B, 'Pay'), { t: 'snapshot', snap: B2 }]);
  old.startedAt = '2026-12-01T10:00:00.000Z';
  const map = buildGraph([old]);
  assert.equal(compareExpected([map], m).summary.touchpoints.done, 4);
  // today's build touched the billing code
  const changed = { since: 'v2.13', at: '2026-12-10T00:00:00.000Z', owners: ['billing'], hazards: ['pay-twice'] };
  const before = compareExpected([map], m, { changed });
  assert.deepEqual(before.summary.changed, { total: 2, done: 0 });                 // Pay, and the hazard about it
  assert.equal(before.summary.touchpoints.done, 4, 'ordinary coverage is not rewritten');
  assert.match(gapsMarkdown(before), /Changed since v2\.13 and tested again: 0\/2[\s\S]*## Changed in this build and not tested since[\s\S]*\*\*Pay\*\* on Billing \(tested before this change\)/);

  const ctx = prepare(map, m, { changed });
  const now = trace('now', 'manual', [{ t: 'snapshot', snap: H }]); now.startedAt = '2026-12-11T09:00:00.000Z';
  const n = nextUp(ctx, compareExpected([map, buildGraph([now])], m, { changed }), Object.values(map.states).find((s) => s.route === '/'));
  assert.deepEqual(n.places.map((p) => [p.screen, p.open.changed]), [['billing', 1]], 'nothing else is open; the changed place is');
  assert.deepEqual(n.sequences.map((q) => [q.id, q.changed]), [['pay-twice', true]]);

  now.events.push(click(H, 'Billing'), { t: 'snapshot', snap: B });
  assert.equal(advise(ctx, now).touchpoints.find((t) => t.label === 'Pay').changed, true);
  now.events.push(click(B, 'Pay'), { t: 'snapshot', snap: B2 });
  const after = compareExpected([map, buildGraph([now])], m, { changed });
  assert.deepEqual(after.summary.changed, { total: 2, done: 2 });

  // the sign-off sheet a QA lead reads before the release: not ready before the re-test, ready after
  const { signoff } = await import('../src/core/report.js');
  const s0 = signoff(map, before, analyze(map), { since: changed.at });
  assert.equal(s0.ready, false);
  assert.match(s0.markdown, /NOT READY[\s\S]*Changed in this build \(since v2\.13\) and tested again \| 0\/2 \(0%\) \| 100% \| \*\*short\*\*[\s\S]*## Changed and not tested since[\s\S]*Pay on Billing/);
  now.meta = { tester: 'Asha', role: 'admin' }; now.events.push({ t: 'bug', title: 'Receipt shows the wrong total', ts: 9 });
  const team = buildGraph([old, now]);
  const s1 = signoff(team, compareExpected([team], m, { changed }), analyze(team), { since: changed.at });
  assert.equal(s1.ready, true);
  assert.match(s1.markdown, /READY by the rules below[\s\S]*## What testers reported[\s\S]*Receipt shows the wrong total[\s\S]*## Who tested[\s\S]*Asha \(as admin\): 1 session, 2 actions/);
  assert.doesNotMatch(s1.markdown.split('## Who tested')[1], /unnamed tester/, 'last week\'s session is not this build\'s testing');
});

test('changed files become screens, components and risky sequences (tapgraph changed)', async () => {
  const { changedFrom } = await import('../src/setup/changed.js');
  const model = { version: 1, screens: [{ id: 'cart', route: '/cart', source: ['src/pages/Cart.tsx:12'] }, { id: 'orders', route: '/orders' }, { id: 'help', route: '/help', source: ['src/pages/Help.tsx'] }],
    components: [{ id: 'coupon-box', usedBy: ['cart'], source: ['src/ui/CouponBox.tsx'] }, { id: 'legacy-menu', usedBy: 'all' }],
    hazards: [{ id: 'stale-coupon', why: 'w', source: ['src/store/cart.ts:22', 'src/pages/Cart.tsx:40'], steps: [{ screen: 'cart' }] }, { id: 'other', why: 'w', source: ['src/pages/Help.tsx:3'], steps: [{ screen: 'help' }] }] };
  const units = [{ id: 'u-pages', files: ['src/pages/Cart.tsx', 'src/pages/Orders.tsx', 'src/pages/Help.tsx'] }, { id: 'u-ui', files: ['src/ui/CouponBox.tsx', 'src/ui/Menu.tsx'] }, { id: 'u-store', files: ['src/store/cart.ts'] }];
  const parts = { 'u-pages': { screens: model.screens }, 'u-ui': { components: model.components }, 'u-store': {} };
  const c = changedFrom({ files: ['src/store/cart.ts', 'src/ui/Menu.tsx', 'docs/readme.md'], units, parts, model, since: 'v1', at: '2026-12-10T00:00:00.000Z' });
  assert.deepEqual(c.units.sort(), ['u-store', 'u-ui']);
  assert.deepEqual(c.owners, ['legacy-menu'], 'coupon-box names its file and that file did not change; legacy-menu names none, so its unit decides');
  assert.equal(c.coarse, 1);
  assert.deepEqual(c.hazards, ['stale-coupon'], 'the hazard cites cart.ts');
  assert.deepEqual(c.outsideModel, ['docs/readme.md']);
  const c2 = changedFrom({ files: ['src/pages/Cart.tsx'], units, parts, model });
  assert.deepEqual(c2.owners.sort(), ['cart', 'orders'], 'cart cites the file; orders names no file and shares the unit; help names another file');
});

test('dialogs: recognised by what is in them when the title is not the one in the model; unknown dialogs match nothing', async () => {
  const { indexModel } = await import('../src/core/expected.js');
  const { placeName } = await import('../src/core/guide.js');
  const m = { version: 1, screens: [{ id: 'budget', name: 'Budget', route: '/budget', touchpoints: [{ name: 'Balance', does: 'opens the balance menu' }, { name: 'Add account' }] }],
    components: [
      { id: 'modal-add-account', dialog: 'Add account', usedBy: 'all', touchpoints: [{ name: 'Name' }, { name: 'Balance', does: 'starting balance' }, { name: 'Off budget' }, { name: 'Create' }] },
      { id: 'modal-rename', dialog: 'Rename', usedBy: 'all', touchpoints: [{ name: 'Name' }, { name: 'Save' }] },
      { id: 'popover-hold', usedBy: ['budget'], touchpoints: [{ name: 'Amount' }, { name: 'Hold' }] },
      { id: 'modal-account-picker', dialog: 'Account', usedBy: 'all', touchpoints: [{ name: 'Close', does: 'closes the picker' }, { name: 'Search' }] },
    ] };
  const idx = indexModel(m);
  const acts = (...names) => names.map((n) => ({ label: n, key: 'x|' + n }));
  const who = (label, st) => idx.touched(label, st).map((h) => h.owner.id + (h.tp.does ? ': ' + h.tp.does : ''));
  // same dialog, another title (the product shows "Create Local Account" when a server is connected)
  const renamed = { route: '/budget', dialog: 'Create Local Account', actions: acts('Name:', 'Balance:', 'Off budget', 'Create', 'Back') };
  assert.deepEqual(who('Balance:', renamed), ['modal-add-account: starting balance'], 'not the page\'s own Balance, which is behind the dialog');
  assert.deepEqual(who('Name:', renamed), ['modal-add-account']);
  assert.deepEqual(who('Close', renamed), [], 'a dialog titled "Account" is not this one just because the word appears in the title');
  // a popover the browser calls a dialog and that has no title at all
  assert.deepEqual(who('Hold', { route: '/budget', dialog: 'dialog', actions: acts('Amount', 'Hold') }), ['popover-hold']);
  // a dialog the model does not have: nothing is credited, least of all the page behind it
  assert.deepEqual(who('Balance', { route: '/budget', dialog: 'Export', actions: acts('Balance', 'Format', 'Download') }), []);
  // no dialog open: the page's control, never a dialog's
  assert.deepEqual(who('Balance', { route: '/budget', actions: acts('Balance', 'Add account') }), ['budget: opens the balance menu']);

  // names for people: a state the map could only tell apart by a number keeps the screen's plain name
  const S1 = snap('/budget', ['A', 'B']); const S2 = snap('/budget', ['A', 'B', 'C']); const S3 = snap('/budget', ['A', 'B', 'D']);
  const g = buildGraph([trace('c', 'crawl', [{ t: 'snapshot', snap: S1 }, click(S1, 'A'), { t: 'snapshot', snap: S2 }, { t: 'reset' }, { t: 'snapshot', snap: S1 }, click(S1, 'A'), { t: 'snapshot', snap: S3 }])]);
  const labels = Object.values(g.states).map((s) => [s.label, placeName(g, idx, s)]);
  assert.ok(labels.every(([, shown]) => !/#\d|after “/.test(shown)), JSON.stringify(labels));
});

test('data does not multiply screens: figures, banners that come and go, a menu with balances', async () => {
  const { stateOf, learnChrome, learnFloating, chromeSig, DEFAULT_CONFIG } = await import('../src/core/fingerprint.js');
  const el = (role, name, struct = 'div>a', region = 'main') => ({ role, name, struct, region });
  let n = 0;
  const page = (path, extra = [], opt = {}) => ({ url: 'http://app.test' + path, title: 'App', headings: [], hasH1: false,
    elements: [el('link', `All accounts ${opt.total ?? '1,204.50'}`, 'div.side>a'), el('link', 'Budget', 'div.side>a.x'), el('button', opt.privacy ? 'Disable privacy mode' : 'Enable privacy mode', 'div.top>button'),
      ...(opt.banner ? [el('button', 'Take the tour', 'div.toast>button')] : []), ...extra].map((e) => ({ ...e, i: n++ })) });
  const cells = (...vals) => vals.map((v) => el('button', v, v.startsWith('-') ? 'td.neg>span.css-9x>button.red' : 'td>span.css-1a>button'));
  // ten addresses; on four of them the banner and the privacy mode differ between visits of the same address
  const paths = ['/budget', '/accounts', '/reports', '/payees', '/rules', '/settings', '/tags', '/schedules', '/help', '/about'];
  const snaps = paths.flatMap((p, i) => (i < 4
    ? [page(p, [el('button', 'Save ' + i)], { banner: true }), page(p, [el('button', 'Save ' + i)], { total: '0.00' }), page(p, [el('button', 'Save ' + i)], { privacy: true, banner: i % 2 === 0 })]
    : [page(p, [el('button', 'Save ' + i)])]));
  const chrome = learnChrome(snaps);
  assert.ok(chrome.includes(chromeSig(el('link', 'All accounts 9.99'))), 'the menu item is the same whatever balance it shows');
  assert.ok(chrome.includes('button|Enable privacy mode') && !chrome.includes('button|Disable privacy mode'), 'the rarer face of a toggle is not on most addresses');
  const floating = learnFloating(snaps, DEFAULT_CONFIG, chrome);
  assert.deepEqual(floating, ['button|Disable privacy mode', 'button|Take the tour']);
  const cfg = { ...DEFAULT_CONFIG, chromeSigs: chrome, floatSigs: floating };
  const ids = new Set(snaps.map((s) => stateOf(s, cfg).id));
  assert.equal(ids.size, 10, 'one screen per address, not one per banner x mode x balance');
  assert.equal(new Set(snaps.map((s) => stateOf(s, { ...cfg, floatSigs: [] }).id)).size > 10, true, 'without the learning each combination is its own screen');
  assert.equal(new Set(snaps.map((s) => stateOf(s, { ...cfg, granularity: 'full' }).id)).size > 10, true, 'the crawler still tells them apart');

  // a table of amounts: how many cells, which are zero or negative, and their styling classes are data
  const a = stateOf(page('/budget', cells('400.00', '0.00', '-51.82')), cfg);
  const b = stateOf(page('/budget', cells('12.00', '9.50', '0.00', '0.00', '77.10')), cfg);
  assert.equal(a.id, b.id);
  const cell = b.actions.find((x) => x.key.includes('|#@'));
  assert.match(cell.label, /\(any of 5\)$/);
  assert.notEqual(stateOf(page('/budget', cells('12.00')), { ...cfg, numbersAreData: false }).id, stateOf(page('/budget', cells('0.00')), { ...cfg, numbersAreData: false }).id, 'the old behaviour is one setting away');
  // a figure inside a name with words still distinguishes empty from not: "Cart (0)" vs "Cart (3)"
  assert.notEqual(stateOf(page('/budget', [el('link', 'Cart (0)')]), cfg).id, stateOf(page('/budget', [el('link', 'Cart (3)')]), cfg).id);
});

test('an address that shows only the site menu is reported: the page did not load, or has nothing on it', async () => {
  const { buildGraph } = await import('../src/core/graph.js');
  const { analyze } = await import('../src/core/coverage.js');
  const menu = ['Home', 'Orders', 'Reports', 'Help'].map((name) => ({ role: 'link', name, region: 'nav', struct: 'nav>a' }));
  const snap = (path, extra) => ({ t: 'snapshot', snap: { url: 'http://x' + path, title: path, elements: [...menu, ...extra].map((e, i) => ({ i, ...e })) } });
  const btn = (name) => ({ role: 'button', name, region: 'main', struct: 'main>button' });
  const events = [];
  for (const [path, extra] of [['/home', [btn('New order')]], ['/orders', [btn('Export')]], ['/help', [btn('Contact')]], ['/settings', [btn('Save')]], ['/reports/stuck', []]]) {
    events.push({ t: 'reset' }, snap(path, extra));
  }
  const g = buildGraph([{ source: 'crawler', baseUrl: 'http://x', events }]);
  const blank = analyze(g).findings.filter((f) => f.kind === 'blank-screen');
  assert.equal(blank.length, 1);
  assert.match(blank[0].title, /Nothing but the site menu at \/reports\/stuck/);
});

test('a dialog titled with data is one dialog; two confirm dialogs with the same buttons stay two', async () => {
  const { buildGraph } = await import('../src/core/graph.js');
  const el = (role, name, i) => ({ i, role, name, region: 'main', struct: 'div>' + role });
  const page = { t: 'snapshot', snap: { url: 'http://x/budget', title: 'Budget', elements: [el('button', 'Add', 0)] } };
  const sheet = (title) => ({ t: 'snapshot', snap: { url: 'http://x/budget', title: 'Budget', dialog: title, elements: [el('button', 'Rename', 0), el('button', 'Hide', 1), el('button', 'Delete', 2)] } });
  const confirm = (title) => ({ t: 'snapshot', snap: { url: 'http://x/budget', title: 'Budget', dialog: title, elements: [el('button', 'Cancel', 0), el('button', 'OK', 1)] } });
  const events = [page, ...['Food', 'Rent', 'Bills', 'Fun', 'Savings'].map(sheet), confirm('Delete the group?'), confirm('Reset the month?')];
  const g = buildGraph([{ source: 'crawler', baseUrl: 'http://x', events }]);
  const dialogs = Object.values(g.states).filter((s) => s.dialog);
  assert.equal(dialogs.length, 3, 'one category sheet and two confirm dialogs: ' + dialogs.map((s) => s.label).join(' | '));
  assert.equal(g.config.dataDialogs.length, 1);
});

