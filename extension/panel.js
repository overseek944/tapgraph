// Side panel: the tester's co-pilot. Re-computes advice every time the recorded session changes.
// The engine is src/core (copied to extension/core by `npm run sync:extension`).
import { prepare, advise } from './core/live.js';
import { compareExpected } from './core/expected.js';
import { buildGraph } from './core/graph.js';

const $ = (id) => document.getElementById(id);
const send = (msg) => new Promise((resolve) => chrome.runtime.sendMessage(msg, resolve));
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

let ctx = prepare(null, null);
let store = { map: null, model: null, settings: {}, session: null };
let hints = [];
let showMarks = true;
let lastAdvice = null;

async function loadStore() {
  store = { ...store, ...(await chrome.storage.local.get(['map', 'model', 'settings', 'session', 'prefs'])) };
  store.settings = store.settings || {};
  ctx = prepare(store.map || null, store.model || null);
  $('server').value = store.settings.server || '';
  if (store.prefs) { $('tester').value = store.prefs.tester || ''; $('build').value = store.prefs.build || ''; }
  const m = store.map ? `${Object.keys(store.map.states).length} screens in the team map` : 'no team map loaded';
  const c = store.model ? `${store.model.screens.length} screens, ${(store.model.hazards || []).length} risky sequences in the code model` : 'no code model loaded';
  $('loaded').textContent = `${m} · ${c}`;
}

function touchList(items) {
  return `<ul>${items.map((t) => `<li>${t.status === 'new' ? '<span class="pill new">NEVER TESTED</span>' : t.status === 'crawled' ? '<span class="pill new">NO HUMAN YET</span>' : t.seq ? '<span class="pill seq">TRY NOW</span>' : t.status === 'done' ? '<span class="pill ok">YOU DID</span>' : '<span class="pill idle">TESTED</span>'}${esc(t.label)}${t.region === 'chrome' ? ' <span class="muted">site menu</span>' : ''}${t.warn ? ` <span class="pill hz">${esc(t.warn)}</span>` : ''}${t.does ? `<span class="does">${esc(t.does)}</span>` : ''}</li>`).join('')}</ul>`;
}

function render(a, session) {
  lastAdvice = a;
  $('dot').className = 'dot' + (session && session.active ? ' on' : '');
  $('status').textContent = session ? (session.active ? 'Recording' : 'Stopped') + ' · ' + session.baseUrl : 'Not recording';
  $('start').disabled = !!(session && session.active);
  $('stop').disabled = !(session && session.active);
  if (!a || !a.ready) { $('main').innerHTML = `<div class="empty">${session ? 'Waiting for the page. Click something in the app, or reload it once if it was open before the extension was installed.' : 'Open the app you are testing in this tab and press Start.'}</div>`; return; }

  const H = [];
  for (const f of a.findings) {
    H.push(`<section class="alert"><h2>Something went wrong</h2><h3>${esc(f.title)}</h3><p class="muted">${esc(f.detail)}</p><ol>${f.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol><div class="row" style="margin-top:8px"><button data-copy="${esc(JSON.stringify(f))}" type="button">Copy bug report</button></div></section>`);
  }
  for (const h of hints.slice(-3).reverse()) H.push(`<section class="agent"><h2>Agent</h2><p>${esc(h.text)}</p></section>`);
  if (a.lastAction && a.lastAction.surprise) H.push(`<section class="seq"><h2>Unusual result</h2><p>${esc(a.lastAction.surprise)}. Check that this is intended.</p></section>`);

  const badge = !store.map ? '' : a.screen.known ? (a.screen.testedBefore ? '<span class="pill ok">tested before</span>' : '<span class="pill new">no tester has been here</span>') : '<span class="pill new">new to the map</span>';
  const inModel = a.screen.modelLoaded && !a.screen.inModel.length ? '<span class="pill seq">not in the code model</span>' : '';
  H.push(`<section><h2>You are on</h2><h3>${esc(a.screen.label)}</h3><p>${badge}${inModel}<span class="muted">${esc(a.screen.route)}</span></p>${a.lastAction ? `<p class="muted">Last: ${esc(a.lastAction.label)} → ${esc(a.lastAction.to)}${a.lastAction.requests.length ? ' · ' + esc(a.lastAction.requests.join(', ')) : ''}</p>` : ''}</section>`);

  const active = a.sequences.filter((q) => q.status === 'in-progress');
  const startable = a.sequences.filter((q) => q.status === 'open' && q.next && q.next.here).slice(0, 4);
  const seqCard = (q) => `<li><span class="pill ${q.kind === 'hazard' ? 'hz' : 'jr'}">${q.kind === 'hazard' ? 'RISKY SEQUENCE' : 'JOURNEY'}</span><strong>${esc(q.name)}</strong> <span class="muted">${q.done}/${q.total}</span><div class="bar"><i style="width:${Math.round(q.done / q.total * 100)}%"></i></div>${q.next ? `<p>Next: ${q.next.touch ? `press <strong>${esc(q.next.touch)}</strong> on ${esc(q.next.screen)}` : `get to <strong>${esc(q.next.screen)}</strong> (for example with browser Back)`}</p>` : ''}${q.why ? `<span class="does">Why: ${esc(q.why)}</span>` : ''}${q.watch ? `<span class="does">Watch for: ${esc(q.watch)}</span>` : ''}</li>`;
  if (active.length) H.push(`<section class="seq"><h2>You are in the middle of</h2><ul>${active.map(seqCard).join('')}</ul></section>`);
  if (startable.length) H.push(`<section><h2>You could start from here</h2><ul>${startable.map(seqCard).join('')}</ul></section>`);

  // page-body touch points first; the site menu is on every screen and can wait
  const todo = a.touchpoints.filter((t) => t.status === 'new' || t.status === 'crawled' || t.seq).sort((x, y) => (x.region === 'main' ? 0 : 1) - (y.region === 'main' ? 0 : 1));
  const rest = a.touchpoints.filter((t) => !todo.includes(t));
  H.push(`<section><div class="row"><h2 class="grow">On this screen · ${todo.length} to try</h2><button id="marks" type="button">${showMarks ? 'Hide' : 'Show'} on page</button></div>${todo.length ? touchList(todo) : '<p class="muted">Every touch point here has been tested, including right after your last action.</p>'}${rest.length ? `<details><summary class="muted">${rest.length} already covered</summary>${touchList(rest)}</details>` : ''}</section>`);

  H.push(`<section><h2>This session</h2><div class="stats"><div><b>${a.session.actions}</b><span>actions</span></div><div><b>${a.session.newActions}</b><span>new to the team</span></div><div><b>${a.session.newPairs}</b><span>new sequences</span></div></div></section>`);

  if (store.model) {
    const g = [buildGraphSafe()].filter(Boolean);
    const cmp = compareExpected([...(store.map ? [store.map] : []), ...g], store.model);
    const open = cmp.sequences.filter((q) => q.status !== 'done');
    const never = cmp.screens.filter((s) => !s.seen);
    H.push(`<section><h2>Whole app, from the code</h2><p>${cmp.summary.screens.done}/${cmp.summary.screens.total} screens tested · ${cmp.summary.touchpoints.done}/${cmp.summary.touchpoints.total} touch points · ${cmp.summary.hazards.done}/${cmp.summary.hazards.total} risky sequences · ${cmp.summary.journeys.done}/${cmp.summary.journeys.total} journeys</p>${open.length ? `<details><summary class="muted">${open.length} sequences still open</summary><ul>${open.map((q) => `<li><span class="pill ${q.kind === 'hazard' ? 'hz' : 'jr'}">${q.kind}</span>${esc(q.name)} <span class="muted">${q.done}/${q.total}</span></li>`).join('')}</ul></details>` : ''}${never.length ? `<details><summary class="muted">${never.length} screens nobody has reached</summary><ul>${never.map((s) => `<li>${esc(s.name)} <span class="muted">${esc(s.route)}</span></li>`).join('')}</ul></details>` : ''}</section>`);
  }
  $('main').innerHTML = H.join('');
  mark();
}

let currentTrace = null;
function buildGraphSafe() { try { return currentTrace ? buildGraph([currentTrace], ctx.cfg) : null; } catch { return null; } }

function mark() {
  const a = lastAdvice;
  const items = !showMarks || !a || !a.ready ? [] : a.touchpoints.filter((t) => t.status === 'new' || t.status === 'crawled' || t.seq)
    .map((t) => ({ ...t.match, color: t.seq ? '#b7791f' : '#d9480f' }));
  send({ type: 'highlight', items });
}

let timer = null;
function refreshSoon() { clearTimeout(timer); timer = setTimeout(refresh, 250); }
async function refresh() {
  const { session } = await chrome.storage.local.get('session');
  store.session = session || null;
  currentTrace = session ? await send({ type: 'export' }) : null;
  let a = null;
  try { a = currentTrace ? advise(ctx, currentTrace) : null; } catch (e) { console.error(e); }
  render(a, store.session);
}

async function pollHints() {
  const base = (store.settings.server || '').replace(/\/$/, '');
  if (!base) return;
  try {
    const res = await fetch(base + '/hints');
    const next = await res.json();
    if (JSON.stringify(next) !== JSON.stringify(hints)) { hints = next; refreshSoon(); }
  } catch { /* server not running */ }
}

// ---- controls ----
$('start').addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const prefs = { tester: $('tester').value, build: $('build').value };
  await chrome.storage.local.set({ prefs });
  await send({ type: 'start', tabId: tab.id, meta: prefs });
  refreshSoon();
});
$('stop').addEventListener('click', async () => { await send({ type: 'stop' }); refreshSoon(); });
$('clear').addEventListener('click', async () => { await send({ type: 'clear' }); refreshSoon(); });
$('export').addEventListener('click', async () => {
  const trace = await send({ type: 'export' });
  if (!trace) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(trace)], { type: 'application/json' }));
  a.download = `${trace.id}.trace.json`;
  a.click();
});
const pick = (inputId, key) => {
  $(inputId).addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try { await chrome.storage.local.set({ [key]: JSON.parse(await file.text()) }); await loadStore(); refreshSoon(); } catch { $('loaded').textContent = `${file.name} is not valid JSON`; }
  });
};
pick('file-map', 'map'); pick('file-model', 'model');
$('load-map').addEventListener('click', () => $('file-map').click());
$('load-model').addEventListener('click', () => $('file-model').click());
$('connect').addEventListener('click', async () => {
  const server = $('server').value.trim() || 'http://127.0.0.1:7717';
  try {
    const base = server.replace(/\/$/, '');
    const [map, model] = await Promise.all([fetch(base + '/map').then((r) => (r.ok ? r.json() : null)), fetch(base + '/model').then((r) => (r.ok ? r.json() : null))]);
    await chrome.storage.local.set({ settings: { server }, ...(map ? { map } : {}), ...(model ? { model } : {}) });
    await loadStore();
    $('loaded').textContent = 'Connected. ' + $('loaded').textContent;
    refreshSoon();
  } catch { $('loaded').textContent = `Could not reach ${server}. Is \`tapgraph serve\` running?`; }
});
$('main').addEventListener('click', (e) => {
  const copy = e.target.closest('[data-copy]');
  if (copy) {
    const f = JSON.parse(copy.dataset.copy);
    const s = store.session || {};
    const text = `${f.title}\n\n${f.detail}\n\nSteps (from a fresh session at ${s.baseUrl || ''}):\n${f.steps.map((x, i) => `${i + 1}. ${x}`).join('\n')}\n\nBuild: ${s.meta?.build || '-'}   Tester: ${s.meta?.tester || '-'}   Recorded by TapGraph`;
    navigator.clipboard.writeText(text).then(() => { copy.textContent = 'Copied'; }, () => { copy.textContent = 'Copy failed'; });
  }
  if (e.target.id === 'marks') { showMarks = !showMarks; render(lastAdvice, store.session); }
});

chrome.storage.onChanged.addListener((changes) => {
  if (Object.keys(changes).some((k) => k.startsWith('ev:') || k === 'session')) refreshSoon();
});
await loadStore();
await refresh();
setInterval(pollHints, 2000);
