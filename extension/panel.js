// Side panel: the tester's co-pilot. Re-computes advice every time the recorded session changes.
// The engine is src/core (copied to extension/core by `npm run sync:extension`).
import { prepare, advise, timeline, stepText, stepsText, bugReport } from './core/live.js';
import { compareExpected } from './core/expected.js';
import { nextUp } from './core/guide.js';
import { buildGraph } from './core/graph.js';

const $ = (id) => document.getElementById(id);
const send = (msg) => new Promise((resolve) => chrome.runtime.sendMessage(msg, resolve));
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

let ctx = prepare(null, null);
let store = { map: null, model: null, settings: {}, session: null };
let hints = [];
/** @type {{testers: any[], alsoPressed: any[]}} who else is testing right now (from a shared hub) */
let team = { testers: [], alsoPressed: [] };
const hubHeaders = () => (store.settings && store.settings.token ? { 'x-tapgraph-token': store.settings.token } : {});
let showMarks = true;
let lastAdvice = null;
let tl = { steps: [], startUrl: '' };
let showAllSteps = false;
let saved = null; // a path opened from a trace file: { name, tl }
/** @type {null | {total:number, at:number, wait?:string, stopped?:string, skipped?:string, go?:() => void, cancel?:boolean}} */
let replay = null;
/** @type {null | {kind: 'place'|'seq', id: string}} what the tester asked to be guided to */
let guide = null;
let openVariants = false; // the long list of screen situations stays open across refreshes once the tester opens it
const chips = (list) => list.map((v) => `<button type="button" class="chip${v.seen ? ' on' : ''}" data-variant="${esc(v.variant)}" data-screen="${esc(v.screen)}"${v.seen ? ' disabled' : ''}>${v.seen ? '✓ ' : ''}${esc(v.variant)}</button>`).join('');

async function loadStore() {
  store = { ...store, ...(await chrome.storage.local.get(['map', 'model', 'changed', 'settings', 'session', 'prefs'])) };
  store.settings = store.settings || {};
  ctx = prepare(store.map || null, store.model || null, { changed: store.changed || null });
  $('server').value = store.settings.server || '';
  $('token').value = store.settings.token || '';
  if (store.prefs) { $('tester').value = store.prefs.tester || ''; $('build').value = store.prefs.build || ''; $('role').value = store.prefs.role || ''; }
  $('roles').innerHTML = [...new Set((store.model?.screens || []).flatMap((s) => s.roles || []))].map((r) => `<option value="${esc(r)}">`).join('');
  const chg = store.changed ? `; ${store.changed.owners.length} screens and components changed in this build` : '';
  const m = store.map ? `${Object.keys(store.map.states).length} screens in the team map` : 'no team map loaded';
  const c = store.model ? `${store.model.screens.length} screens, ${(store.model.hazards || []).length} risky sequences in the code model` : 'no code model loaded';
  $('loaded').textContent = `${m} · ${c}${chg}`;
}

const clip = (t, n) => (String(t).length > n ? String(t).slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : String(t));

/** one thing worth trying on a control, from the code behind it; the tester ticks it */
const probeLine = (p) => `<span class="does probe${p.seen ? ' seen' : ''}"><button type="button" class="chip${p.seen ? ' on' : ''}" data-check="${esc(p.id)}"${p.seen ? ' disabled' : ''}>${p.seen ? '✓ tried' : 'Tried it'}</button> <strong>Try:</strong> ${esc(p.try)}${p.expect ? `. <em>Expect:</em> ${esc(p.expect)}` : ''}${p.why ? ` <span class="muted" title="${esc(p.why)}">(why: ${esc(clip(p.why, 90))})</span>` : ''}</span>`;

function comboSection(all) {
  // a control on its own (a setting on a page): each of its values once, shown as chips
  const solo = all.filter((g) => g.factors.length === 1);
  const groups = all.filter((g) => g.factors.length > 1);
  const soloHtml = solo.length ? `<section><h2>Values to try here · ${solo.reduce((a, g) => a + g.rows.filter((r) => !r.seen).length, 0)} left</h2><p class="muted">Each value of each control once. Set it, look at what it changes, then tick it.</p>${solo.map((g) => `<p><strong>${esc(g.factors[0])}</strong> ${g.rows.map((r) => `<button type="button" class="chip${r.seen ? ' on' : ''}" data-check="${esc(r.id)}"${r.seen ? ' disabled' : ''}>${r.seen ? '✓ ' : ''}${esc(r.values[0])}</button>`).join('')}</p>`).join('')}</section>` : '';
  return soloHtml + groups.map((g) => {
    const left = g.rows.filter((r) => !r.seen).length;
    return `<section><h2>Combinations to try · ${esc(g.form)} · ${left} of ${g.rows.length} left</h2><p class="muted">${g.factors.length > 1 ? 'Every value of each control together with every value of each other control, in the fewest rows.' : 'Each value once.'} Set the form like one row, submit or apply it, then tick the row.</p><table class="combo"><thead><tr>${g.factors.map((f) => `<th>${esc(f)}</th>`).join('')}<th></th></tr></thead><tbody>${g.rows.map((r) => `<tr class="${r.seen ? 'seen' : ''}">${r.values.map((v) => `<td>${esc(v)}</td>`).join('')}<td><button type="button" class="chip${r.seen ? ' on' : ''}" data-check="${esc(r.id)}"${r.seen ? ' disabled' : ''}>${r.seen ? '✓' : 'Tried'}</button></td></tr>`).join('')}</tbody></table></section>`;
  }).join('');
}

/** how to get somewhere: recorded actions first; a route only the code suggests is marked */
const routeText = (r) => (r.distance === 0 ? 'you are there'
  : r.distance === null ? `nobody has been there yet${r.address ? `; its address is ${esc(r.address)}` : ''}`
    : `<ol class="route">${r.steps.map((l) => `<li>press <strong>${esc(l.press)}</strong> <span class="muted">→ ${esc(l.to)}</span></li>`).join('')}</ol>${r.fromCode ? '<span class="muted">This route comes from the code; nobody has taken it yet.</span>' : ''}`);
const openText = (o) => [o.changed && `${o.changed} changed in this build`, o.touchpoints && `${o.touchpoints} touch point${o.touchpoints > 1 ? 's' : ''}`, o.probes && `${o.probes} thing${o.probes > 1 ? 's' : ''} to try`, o.combos && `${o.combos} combination${o.combos > 1 ? 's' : ''}`, o.variants && `${o.variants} situation${o.variants > 1 ? 's' : ''}`].filter(Boolean).join(', ');

/** "Where next": the nearest untested ground and the sequences nobody has finished, with the way there */
function nextSection(n) {
  if (!n || (!n.places.length && !n.sequences.length && !n.otherLayout && !n.shared)) return '';
  const pinned = guide && (guide.kind === 'place' ? n.all.places.find((p) => p.screen === guide.id) : n.all.sequences.find((q) => q.id === guide.id));
  if (guide && (!pinned || pinned.distance === 0)) guide = null;   // arrived, or it is finished
  if (guide && pinned) {
    return `<section class="seq"><div class="row"><h2 class="grow">Guiding you to</h2><button type="button" id="guide-stop">Stop</button></div><h3>${esc(pinned.name)}</h3>${guide.kind === 'place' ? `<p class="muted">${esc(openText(pinned.open))} open there</p>` : `<p class="muted">starts with ${pinned.start.touch ? `“${esc(pinned.start.touch)}” on ` : ''}${esc(pinned.start.screen)}${pinned.needs ? ` · needs: ${esc(pinned.needs)}` : ''}</p>`}${routeText(pinned)}</section>`;
  }
  const place = (p) => `<li><div class="row"><span class="grow"><strong>${esc(p.name)}</strong> <span class="muted">${p.distance === null ? 'not reached by anyone' : p.distance + (p.distance === 1 ? ' step away' : ' steps away')}</span></span>${p.distance ? `<button type="button" data-guide="place" data-id="${esc(p.screen)}">Guide me</button>` : ''}</div><span class="does">${esc(openText(p.open))}${p.examples.length ? ': ' + esc(p.examples.join('; ')) : ''}</span>${p.distance === null && p.address ? `<span class="does also">Address: ${esc(p.address)}</span>` : ''}</li>`;
  const seq = (q) => `<li><div class="row"><span class="grow"><span class="pill ${q.kind === 'hazard' ? 'hz' : 'jr'}">${q.kind === 'hazard' ? 'RISKY SEQUENCE' : 'JOURNEY'}</span><strong>${esc(q.name)}</strong> <span class="muted">${q.distance === null ? 'start not reached by anyone' : q.distance === 0 ? 'starts here' : q.distance + (q.distance === 1 ? ' step away' : ' steps away')}</span></span>${q.distance ? `<button type="button" data-guide="seq" data-id="${esc(q.id)}">Guide me</button>` : ''}</div>${q.needs ? `<span class="does also">Needs: ${esc(q.needs)}</span>` : ''}</li>`;
  return `<section><h2>Where next</h2>${n.places.length ? `<p class="muted">Nearest places with something untested (${n.placesTotal} in all${n.unreachable ? `, ${n.unreachable} that nobody has reached` : ''})</p><ul>${n.places.map(place).join('')}</ul>` : ''}${n.sequences.length ? `<p class="muted" style="margin-top:8px">Sequences nobody has finished (${n.sequencesTotal}), most important first</p><ul>${n.sequences.map(seq).join('')}</ul>` : ''}${n.shared ? `<p class="does" style="margin-top:8px"><strong>In dialogs and menus you can open from most screens:</strong> ${esc(openText(n.shared.open))}${n.shared.examples.length ? ', for example ' + esc(n.shared.examples.join('; ')) : ''}</p>` : ''}${n.otherLayout ? `<p class="does also" style="margin-top:8px">Only in the ${esc(n.otherLayout.layout)} layout (window ${n.otherLayout.layout === 'narrow' ? 'under' : 'at least'} ${n.otherLayout.narrowBelow} px wide): ${esc([n.otherLayout.touchpoints && n.otherLayout.touchpoints + ' touch points', n.otherLayout.probes && n.otherLayout.probes + ' things to try', n.otherLayout.sequences && n.otherLayout.sequences + ' sequences'].filter(Boolean).join(', '))}. Resize the window to work on them.</p>` : ''}</section>`;
}

function touchList(items) {
  return `<ul>${items.map((t) => `<li>${t.changed ? '<span class="pill hz">CHANGED IN THIS BUILD</span>' : ''}${t.status === 'new' ? '<span class="pill new">NEVER TESTED</span>' : t.status === 'crawled' ? '<span class="pill new">NO HUMAN YET</span>' : t.seq ? '<span class="pill seq">TRY NOW</span>' : t.status === 'done' ? '<span class="pill ok">YOU DID</span>' : '<span class="pill idle">TESTED</span>'}${esc(t.label)}${t.region === 'chrome' ? ' <span class="muted">site menu</span>' : ''}${t.warn ? ` <span class="pill hz">${esc(t.warn)}</span>` : ''}${t.mate ? ` <span class="pill idle">${esc(t.mate)} also pressed this</span>` : ''}${t.does ? `<span class="does" title="${esc(t.does)}">${esc(clip(t.does, 170))}</span>` : ''}${t.affects && t.affects.length ? `<span class="does also" title="${esc(t.affects.join(', '))}">May also change: ${esc(t.affects.slice(0, 5).join(', '))}${t.affects.length > 5 ? ` and ${t.affects.length - 5} more` : ''}</span>` : ''}${(t.probes || []).map(probeLine).join('')}</li>`).join('')}</ul>`;
}

function render(a, session) {
  lastAdvice = a;
  $('dot').className = 'dot' + (session && session.active ? ' on' : '');
  $('status').textContent = session ? (session.active ? 'Recording' : 'Stopped') + ' · ' + session.baseUrl : 'Not recording';
  $('start').disabled = !!(session && session.active);
  $('stop').disabled = !(session && session.active);
  if (!a || !a.ready) { $('main').innerHTML = `<div class="empty">${session ? 'Waiting for the page. Click something in the app, or reload it once if it was open before the extension was installed.' : 'Open the app you are testing in this tab and press Start.'}</div>`; return; }

  const H = [];
  if (replay) {
    H.push(`<section class="agent"><h2>Returning to an earlier point · step ${replay.at}/${replay.total}</h2>${replay.wait ? `<p><strong>Your turn:</strong> ${esc(replay.wait)} What you type is never recorded, so I cannot do this part.</p><div class="row"><button id="replay-go" class="primary" type="button">Continue</button><button id="replay-stop" type="button">Stop</button></div>` : replay.stopped ? `<p>${esc(replay.stopped)}</p><div class="row"><button id="replay-stop" type="button">Close</button></div>` : `<p class="muted">Pressing your recorded steps again…${replay.skipped ? ' ' + esc(replay.skipped) : ''}</p>` + '<div class="row"><button id="replay-stop" type="button">Stop</button></div>'}</section>`);
  }
  for (const f of a.findings) {
    H.push(`<section class="alert"><h2>Something went wrong</h2><h3>${esc(f.title)}</h3><p class="muted">${esc(f.detail)}</p><ol>${f.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol><div class="row" style="margin-top:8px"><button data-copy="${esc(JSON.stringify(f))}" type="button">Copy bug report</button></div></section>`);
  }
  const mates = (team.testers || []).filter((x) => !x.me && x.idleSeconds < 1800);
  if (mates.length) H.push(`<section><h2>Testing right now · ${mates.length + 1} people</h2><ul>${mates.map((x) => `<li><strong>${esc(x.tester)}</strong>${x.role ? ` <span class="muted">as ${esc(x.role)}</span>` : ''} is on <strong>${esc(x.screen || 'a page not seen yet')}</strong> <span class="muted">${x.actions} actions${x.idleSeconds > 90 ? `, idle ${Math.round(x.idleSeconds / 60)} min` : ''}${a.screen && x.state === a.screen.id ? ' · the same screen as you' : ''}</span></li>`).join('')}</ul></section>`);
  const also = new Map((team.alsoPressed || []).map((x) => [x.key, x.by]));
  for (const t of a.touchpoints) if (also.has(t.key)) t.mate = also.get(t.key).join(', ');
  for (const h of hints.slice(-3).reverse()) H.push(`<section class="agent"><h2>Agent</h2><p>${esc(h.text)}</p></section>`);
  if (a.lastAction && a.lastAction.surprise) H.push(`<section class="seq"><h2>Unusual result</h2><p>${esc(a.lastAction.surprise)}. Check that this is intended.</p></section>`);

  const badge = !store.map ? '' : a.screen.known ? (a.screen.testedBefore ? '<span class="pill ok">tested before</span>' : '<span class="pill new">no tester has been here</span>') : '<span class="pill new">new to the map</span>';
  const inModel = a.screen.modelLoaded && !a.screen.inModel.length ? '<span class="pill seq">not in the code model</span>' : '';
  // a situation that names the other layout ("narrow: single account") cannot be looked at in this window
  if (a.screen.layout) { const other = a.screen.layout === 'wide' ? 'narrow' : 'wide'; a.screen.variants = a.screen.variants.filter((v) => !new RegExp('^\\W*' + other + '\\b', 'i').test(v.variant)); }
  H.push(`<section><h2>You are on</h2><h3>${esc(a.screen.label)}</h3><p>${badge}${inModel}<span class="muted">${esc(a.screen.route)}</span></p>${a.screen.variants.length ? `<p class="muted" style="margin-top:8px">Which situation is this? Tick it once you have looked at it.</p><p>${chips(a.screen.variants.slice(0, 6))}</p>${a.screen.variants.length > 6 ? `<details${openVariants ? ' open' : ''} id="more-variants"><summary class="muted">${a.screen.variants.length - 6} more situations (${a.screen.variants.filter((v) => v.seen).length}/${a.screen.variants.length} ticked)</summary><p>${chips(a.screen.variants.slice(6))}</p></details>` : ''}` : ''}${a.screen.blocker ? `<p><span class="pill seq">covered</span>Something is on top of most of this page (${esc(a.screen.blocker)}). Touch points under it are not listed.</p>` : ''}${a.lastAction ? `<p class="muted">Last: ${esc(a.lastAction.label)} → ${esc(a.lastAction.to)}${a.lastAction.requests.length ? ' · ' + esc(a.lastAction.requests.join(', ')) : ''}</p>` : ''}</section>`);

  // what the tester is furthest into comes first
  const active = a.sequences.filter((q) => q.status === 'in-progress').sort((x, y) => y.done / y.total - x.done / x.total);
  const startable = a.sequences.filter((q) => q.status === 'open' && q.next && q.next.here).slice(0, 4);
  const seqCard = (q, open = false) => `<li><span class="pill ${q.kind === 'hazard' ? 'hz' : q.kind === 'effect' ? 'seq' : 'jr'}">${q.kind === 'hazard' ? 'RISKY SEQUENCE' : q.kind === 'effect' ? 'CHECK THE EFFECT' : 'JOURNEY'}</span><strong>${esc(q.name)}</strong> <span class="muted">${q.done}/${q.total}</span><div class="bar"><i style="width:${Math.round(q.done / q.total * 100)}%"></i></div>${q.kind === 'effect' ? `<p>Next: open <strong>${esc(q.next.screen)}</strong> and check it shows the change</p>` : q.next ? `<p>Next: ${q.next.touch ? `press <strong>${esc(q.next.touch)}</strong> on ${esc(q.next.screen)}` : `get to <strong>${esc(q.next.screen)}</strong> (for example with browser Back)`}</p>` : ''}${q.needs ? `<span class="does also">Needs: ${esc(q.needs)}</span>` : ''}${q.why || q.watch ? `<details class="why"${open ? ' open' : ''}><summary class="muted">${q.watch ? 'What to watch for, and why' : 'Why'}</summary>${q.watch ? `<span class="does"><strong>Watch for:</strong> ${esc(q.watch)}</span>` : ''}${q.why ? `<span class="does"><strong>Why:</strong> ${esc(q.why)}</span>` : ''}</details>` : ''}</li>`;
  if (active.length) H.push(`<section class="seq"><h2>You are in the middle of</h2><ul>${active.slice(0, 3).map((q, n) => seqCard(q, n === 0 && q.done > 1)).join('')}</ul>${active.length > 3 ? `<details><summary class="muted">${active.length - 3} more you have started</summary><ul>${active.slice(3).map((q) => seqCard(q)).join('')}</ul></details>` : ''}</section>`);
  if (startable.length) H.push(`<section><h2>You could start from here</h2><ul>${startable.map((q) => seqCard(q)).join('')}</ul></section>`);
  const NEXT_SLOT = H.push('') - 1;   // "Where next" goes here once the whole-app comparison below is done

  // page-body touch points first; the site menu is on every screen and can wait
  const todo = a.touchpoints.filter((t) => t.changed || t.status === 'new' || t.status === 'crawled' || t.seq || (t.probes || []).some((p) => !p.seen)).sort((x, y) => (y.changed ? 1 : 0) - (x.changed ? 1 : 0) || (x.region === 'main' ? 0 : 1) - (y.region === 'main' ? 0 : 1));
  const rest = a.touchpoints.filter((t) => !todo.includes(t));
  H.push(`<section><div class="row"><h2 class="grow">On this screen · ${todo.length} to try</h2><button id="marks" type="button">${showMarks ? 'Hide' : 'Show'} on page</button></div>${todo.length ? touchList(todo) : '<p class="muted">Every touch point here has been tested, including right after your last action.</p>'}${rest.length ? `<details><summary class="muted">${rest.length} already covered</summary>${touchList(rest)}</details>` : ''}</section>`);

  if (a.screen.combos && a.screen.combos.length) H.push(comboSection(a.screen.combos));

  const rows = tl.steps.map((s, i) => ({ s, i }));
  const shown = showAllSteps ? rows : rows.slice(-8);
  H.push(`<section><div class="row"><h2 class="grow">Your path · ${tl.steps.filter((s) => !s.note).length} steps</h2><button id="copy-all" type="button">Copy all steps</button></div>
    ${rows.length > shown.length ? `<button id="all-steps" type="button" class="link">Show all ${rows.length}</button>` : ''}
    <ul class="path">${shown.map(({ s, i }) => (s.note ? `<li class="note">📌 ${esc(s.label)}</li>` : `<li><div class="row"><span class="grow">${s.n}. ${esc(stepText(s))} <span class="muted">→ ${esc(s.to?.label || '')}</span>${s.failed.length ? ' <span class="pill hz">request failed</span>' : ''}${s.errors.length ? ' <span class="pill hz">error</span>' : ''}</span><button data-copy-to="${i}" type="button" title="Copy the steps up to here">Copy</button><button data-return="${i}" type="button" title="Start over and press these steps again, up to here">Return here</button></div></li>`)).join('') || '<li class="muted">Nothing yet. Every action you take is noted here.</li>'}</ul>
    <div class="row" style="margin-top:8px"><input type="text" id="note" class="grow" placeholder="Note this moment, e.g. total looks wrong"><button id="add-note" type="button">Add note</button></div></section>`);

  if (saved) {
    H.push(`<section><div class="row"><h2 class="grow">Saved path · ${esc(saved.name)}</h2><button id="close-saved" type="button">Close</button></div><p class="muted">Someone's recorded steps. Return here presses them in this tab, from ${esc(saved.tl.startUrl)}.</p>
      <ul class="path">${saved.tl.steps.map((s, i) => (s.note ? `<li class="note">📌 ${esc(s.label)}</li>` : `<li><div class="row"><span class="grow">${s.n}. ${esc(stepText(s))} <span class="muted">→ ${esc(s.to?.label || '')}</span>${s.failed.length ? ' <span class="pill hz">request failed</span>' : ''}${s.errors.length ? ' <span class="pill hz">error</span>' : ''}</span><button data-return-saved="${i}" type="button">Return here</button></div></li>`)).join('')}</ul></section>`);
  }

  H.push(`<section><h2>This session</h2><div class="stats"><div><b>${a.session.actions}</b><span>actions</span></div><div><b>${a.session.newActions}</b><span>new to the team</span></div><div><b>${a.session.newPairs}</b><span>new sequences</span></div></div></section>`);

  if (store.model) {
    const g = [buildGraphSafe()].filter(Boolean);
    const cmp = compareExpected([...(store.map ? [store.map] : []), ...g], store.model, { idx: ctx.idx, changed: store.changed || undefined });
    if (ctx) {
      const n = /** @type {any} */ (nextUp(ctx, cmp, a.screen, { limit: 4 }));
      n.all = guide ? nextUp(ctx, cmp, a.screen, { limit: 1e6 }) : n;
      const html = nextSection(n);
      // right under "You are on" and anything in progress: it answers "what now?"
      H[NEXT_SLOT] = html;
    }
    const open = cmp.sequences.filter((q) => q.status !== 'done');
    const never = cmp.screens.filter((s) => !s.seen);
    H.push(`<section><h2>Whole app, from the code</h2><p><strong>${cmp.summary.scenarios.done}/${cmp.summary.scenarios.total} scenarios covered</strong></p><div class="bar"><i style="width:${Math.round(cmp.summary.scenarios.done / (cmp.summary.scenarios.total || 1) * 100)}%;background:var(--good)"></i></div>${cmp.summary.changed ? `<p><span class="pill hz">THIS BUILD</span> ${cmp.summary.changed.done}/${cmp.summary.changed.total} changed controls and sequences tested again${cmp.summary.changedSince ? ` (since ${esc(cmp.summary.changedSince)})` : ''}</p>` : ''}<p class="muted">${cmp.summary.roles.length ? `per role (${esc(cmp.summary.roles.join(', '))}): ${cmp.summary.matrix.done}/${cmp.summary.matrix.total} · ` : ''}${cmp.summary.variants.done}/${cmp.summary.variants.total} screen variants · ${cmp.summary.probes.total ? `${cmp.summary.probes.done}/${cmp.summary.probes.total} things to try · ` : ''}${cmp.summary.combos.total ? `${cmp.summary.combos.done}/${cmp.summary.combos.total} combinations · ` : ''}${cmp.summary.effects.done}/${cmp.summary.effects.total} cause→effect checks · ${cmp.summary.screens.done}/${cmp.summary.screens.total} screens tested · ${cmp.summary.touchpoints.done}/${cmp.summary.touchpoints.total} touch points · ${cmp.summary.hazards.done}/${cmp.summary.hazards.total} risky sequences · ${cmp.summary.journeys.done}/${cmp.summary.journeys.total} journeys</p>${open.length ? `<details><summary class="muted">${open.length} sequences still open</summary><ul>${open.map((q) => `<li><span class="pill ${q.kind === 'hazard' ? 'hz' : q.kind === 'effect' ? 'seq' : 'jr'}">${q.kind}</span>${esc(q.name)} <span class="muted">${q.done}/${q.total}</span></li>`).join('')}</ul></details>` : ''}${never.length ? `<details><summary class="muted">${never.length} screens nobody has reached</summary><ul>${never.map((s) => `<li>${esc(s.name)} <span class="muted">${esc(s.route)}</span></li>`).join('')}</ul></details>` : ''}</section>`);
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
  try { a = currentTrace ? advise(ctx, currentTrace) : null; tl = currentTrace ? timeline(ctx, currentTrace) : { steps: [], startUrl: '' }; } catch (e) { console.error(e); }
  render(a, store.session);
}

async function pollHints() {
  const base = (store.settings.server || '').replace(/\/$/, '');
  if (!base) return;
  const me = store.session ? encodeURIComponent(store.session.id) : '';
  try {
    const [next, tm] = await Promise.all([
      fetch(base + '/hints' + (me ? '?session=' + me : ''), { headers: hubHeaders() }).then((r) => r.json()),
      fetch(base + '/team' + (me ? '?me=' + me : ''), { headers: hubHeaders() }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    let changed = false;
    if (Array.isArray(next) && JSON.stringify(next) !== JSON.stringify(hints)) { hints = next; changed = true; }
    // idle seconds tick all the time: only a change in who is where is worth a redraw
    const sig = (t) => JSON.stringify([(t.testers || []).map((x) => [x.id, x.screen, x.actions]), t.alsoPressed]);
    if (tm && tm.testers && sig(tm) !== sig(team)) { team = tm; changed = true; }
    if (changed) refreshSoon();
  } catch { /* server not running */ }
}

// ---- controls ----
$('start').addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const prefs = { tester: $('tester').value, build: $('build').value, role: $('role').value.trim() };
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
// ---- Report a bug: the tester writes one line, everything recorded is filled in ----
const saveFile = (name, blob) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
async function composeBug(withFiles) {
  const title = $('bug-title').value.trim();
  if (!title) { $('bug-status').textContent = 'Give it one line first: what is wrong?'; $('bug-title').focus(); return null; }
  if (!(await send({ type: 'export' }))) { $('bug-status').textContent = 'Nothing is recorded yet. Press Start first.'; return null; }
  const base = 'bug-' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const shot = withFiles ? await send({ type: 'screenshot' }) : null;
  if (withFiles) await send({ type: 'bug', title });               // the bug becomes part of the session, and later of the team map
  const trace = await send({ type: 'export' });
  trace.meta = { ...(trace.meta || {}), userAgent: navigator.userAgent };
  const md = bugReport(ctx, trace, { title, actual: $('bug-actual').value.trim(), expected: $('bug-expected').value.trim(), screenshot: shot && shot.dataUrl ? base + '.png' : undefined, traceFile: withFiles ? base + '.trace.json' : undefined });
  return { base, md, shot, trace };
}
$('bug-download').addEventListener('click', async () => {
  const b = await composeBug(true);
  if (!b) return;
  saveFile(b.base + '.md', new Blob([b.md], { type: 'text/markdown' }));
  if (b.shot && b.shot.dataUrl) saveFile(b.base + '.png', await (await fetch(b.shot.dataUrl)).blob());
  saveFile(b.base + '.trace.json', new Blob([JSON.stringify(b.trace)], { type: 'application/json' }));
  $('bug-status').textContent = `Saved ${b.base}.md${b.shot && b.shot.dataUrl ? ', .png' : ''} and .trace.json to your downloads. Attach them to the ticket.`;
  window.__lastBug = b.md;                                           // for tests
  refreshSoon();
});
$('bug-copy').addEventListener('click', async () => {
  const b = await composeBug(false);
  if (!b) return;
  navigator.clipboard.writeText(b.md).then(() => { $('bug-status').textContent = 'Copied. Paste it into the ticket.'; }, () => { $('bug-status').textContent = 'Copy failed.'; });
  window.__lastBug = b.md;
});

const pick = (inputId, key) => {
  $(inputId).addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try { await chrome.storage.local.set({ [key]: JSON.parse(await file.text()) }); await loadStore(); refreshSoon(); } catch { $('loaded').textContent = `${file.name} is not valid JSON`; }
  });
};
pick('file-map', 'map'); pick('file-model', 'model');
$('open-path').addEventListener('click', () => $('file-path').click());
$('file-path').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try { saved = { name: file.name.replace(/\.trace\.json$|\.json$/, ''), tl: timeline(ctx, JSON.parse(await file.text())) }; render(lastAdvice, store.session); } catch { $('loaded').textContent = `${file.name} is not a TapGraph trace`; }
});
$('load-map').addEventListener('click', () => $('file-map').click());
$('load-model').addEventListener('click', () => $('file-model').click());
$('connect').addEventListener('click', async () => {
  const server = $('server').value.trim() || 'http://127.0.0.1:7717';
  try {
    const base = server.replace(/\/$/, '');
    const token = $('token').value.trim();
    const head = token ? { 'x-tapgraph-token': token } : {};
    const probe = await fetch(base + '/health', { headers: head });
    if (probe.status === 401) { $('loaded').textContent = 'That server needs the team token (ask whoever started it).'; return; }
    const [map, model, changed] = await Promise.all(['/map', '/model', '/changed'].map((p) => fetch(base + p, { headers: head }).then((r) => (r.ok ? r.json() : null))));
    await chrome.storage.local.set({ settings: { server, ...(token ? { token } : {}) }, ...(map ? { map } : {}), ...(model ? { model } : {}) });
    if (changed) await chrome.storage.local.set({ changed }); else await chrome.storage.local.remove('changed');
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
    // exact steps from the journal (typing steps included), up to the step where it went wrong
    const bad = tl.steps.findIndex((x) => !x.note && (x.errors.length || x.failed.length));
    const steps = bad >= 0 ? stepsText(tl, bad) : f.steps.map((x, i) => `${i + 1}. ${x}`).join('\n');
    const text = `${f.title}\n\n${f.detail}\n\n${steps}\n\nBuild: ${s.meta?.build || '-'}   Tester: ${s.meta?.tester || '-'}   Recorded by TapGraph`;
    navigator.clipboard.writeText(text).then(() => { copy.textContent = 'Copied'; }, () => { copy.textContent = 'Copy failed'; });
  }
  if (e.target.id === 'marks') { showMarks = !showMarks; render(lastAdvice, store.session); }
  if (e.target.closest && e.target.closest('#more-variants > summary')) openVariants = !openVariants;
  if (e.target.id === 'all-steps') { showAllSteps = true; render(lastAdvice, store.session); }
  const say = (btn, text) => navigator.clipboard.writeText(text).then(() => { btn.textContent = 'Copied'; }, () => { btn.textContent = 'Copy failed'; });
  if (e.target.id === 'copy-all') say(e.target, stepsText(tl));
  if (e.target.dataset.copyTo) say(e.target, stepsText(tl, Number(e.target.dataset.copyTo)));
  if (e.target.dataset.return) returnTo(Number(e.target.dataset.return), tl);
  if (e.target.dataset.returnSaved) returnTo(Number(e.target.dataset.returnSaved), saved.tl);
  if (e.target.id === 'close-saved') { saved = null; render(lastAdvice, store.session); }
  if (e.target.dataset.guide) { guide = { kind: e.target.dataset.guide === 'seq' ? 'seq' : 'place', id: e.target.dataset.id }; render(lastAdvice, store.session); }
  if (e.target.id === 'guide-stop') { guide = null; render(lastAdvice, store.session); }
  if (e.target.dataset.check) send({ type: 'check', id: e.target.dataset.check }).then(refreshSoon);
  if (e.target.dataset.variant) send({ type: 'variant', screen: e.target.dataset.screen, variant: e.target.dataset.variant }).then(refreshSoon);
  if (e.target.id === 'add-note') { const v = $('note').value.trim(); if (v) send({ type: 'mark', label: v }).then(refreshSoon); }
  if (e.target.id === 'replay-go' && replay && replay.go) replay.go();
  if (e.target.id === 'replay-stop' && replay) { replay.cancel = true; if (replay.go) replay.go(); replay = null; render(lastAdvice, store.session); }
});

// ---- return to an earlier point: start over and press the tester's own recorded steps again ----
let snapshotWaiters = [];
const nextSnapshot = (ms) => new Promise((resolve) => { const done = () => { clearTimeout(t); snapshotWaiters = snapshotWaiters.filter((w) => w !== done); resolve(); }; const t = setTimeout(done, ms); snapshotWaiters.push(done); });
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function returnTo(index, from) {
  if (replay) return;
  const plan = from.steps.slice(0, index + 1).filter((s) => !s.note);
  const startUrl = from.startUrl;
  const run = replay = { total: plan.length, at: 0 };
  const show = () => render(lastAdvice, store.session);
  show();
  if (!store.session || !store.session.active) await send({ type: 'resume' });
  await send({ type: 'navigate', url: startUrl });
  await nextSnapshot(6000);
  await pause(300);
  // An app that remembers (still signed in, the record already exists) does not start where the recording
  // started. If a step cannot be pressed but the app is already where a later step led, carry on from there.
  const skipTo = async (i) => {
    await refresh();
    const here = lastAdvice && lastAdvice.screen ? lastAdvice.screen : null;
    // the same screen, or the same address with no dialog open (a welcome banner the first time does not matter)
    const same = (to) => !!to && (to.id === here.id || (to.route === here.route && !to.dialog && !here.dialog));
    for (let j = plan.length - 2; j >= i && here; j--) if (same(plan[j].to)) return j;
    return -1;
  };
  for (let i = 0; i < plan.length; i++) {
    const s = plan[i];
    if (run.cancel) return;
    run.at = i + 1;
    if (s.type === 'input' || s.type === 'change' || s.type === 'fill') {
      if (s.el) send({ type: 'highlight', items: [{ role: s.el.role, name: s.el.name, struct: s.el.struct, color: '#3550c8' }] });
      run.wait = `fill in “${s.label}” in the page as you did before, then press Continue.`;
      show();
      await new Promise((resolve) => { run.go = resolve; });
      run.wait = undefined; run.go = undefined;
      if (run.cancel) return;
      show();
      continue;
    }
    show();
    if (s.type === 'back') await send({ type: 'back' });
    else {
      const res = await send({ type: 'act', el: s.el });
      if (!res || !res.ok) {
        const j = await skipTo(i);
        if (replay !== run) return;
        if (j < 0) { run.stopped = `Stopped at step ${s.n}: “${s.label}” is not on the screen this time. The app is not in the same situation as before, which is itself worth noting.`; show(); return; }
        run.skipped = `Steps ${s.n}–${plan[j].n} were not needed: the app was already on ${plan[j].to.label}.`.replace(/Steps (\d+)–\1 were/, 'Step $1 was');
        i = j; show();
        continue;
      }
    }
    await nextSnapshot(1500);
    await pause(350);
  }
  if (replay === run) {
    if (run.skipped) { run.stopped = `You are back at step ${plan[plan.length - 1].n}. ${run.skipped} Data made earlier (records, settings) is still there, so the situation may differ from the first time.`; show(); await refresh(); return; }
    replay = null; await refresh();
  }
}

chrome.storage.onChanged.addListener((changes) => {
  if (Object.entries(changes).some(([k, c]) => k.startsWith('ev:') && c.newValue && c.newValue.t === 'snapshot')) { const w = snapshotWaiters; snapshotWaiters = []; w.forEach((f) => f()); }
  if (Object.keys(changes).some((k) => k.startsWith('ev:') || k === 'session')) refreshSoon();
});
await loadStore();
await refresh();
setInterval(pollHints, 2000);
