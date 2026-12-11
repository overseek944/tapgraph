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

test('extension ships the current page agent', () => {
  const src = readFileSync(new URL('../src/agent/page-agent.js', import.meta.url), 'utf8');
  const copy = readFileSync(new URL('../extension/page-agent.js', import.meta.url), 'utf8');
  assert.equal(copy, src, 'run `npm run sync:extension`');
});
