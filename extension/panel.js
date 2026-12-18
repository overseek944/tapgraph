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
let tabHost = '';      // the site the recorded tab is on now: a tester who wanders off to another site is told so
let startWarn = false; // Start was pressed on a site the loaded map is not for
const chips = (list) => list.map((v) => `<button type="button" class="chip${v.seen ? ' on' : ''}" data-variant="${esc(v.variant)}" data-screen="${esc(v.screen)}"${v.seen ? ' disabled' : ''}>${v.seen ? '✓ ' : ''}${esc(v.variant)}</button>`).join('');

/** host of a URL, or '' */
const hostOf = (u) => { try { return new URL(u).host; } catch { return ''; } };
/** the site the loaded map was made on: Start on another site would record the wrong app */
const appHost = () => hostOf(store.map?.baseUrl || '');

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
  const c = store.model ? `${store.model.screens.length} screens, ${(store.model.hazards || []).length} risky scenarios in the code model` : 'no code model loaded';
  $('loaded').textContent = `${m} · ${c}${chg}`;
  // one line under the status: what is loaded, for which site
  const site = appHost();
  $('conn').textContent = !store.map && !store.model ? 'Nothing loaded. Open Settings and press Connect.'
    : `${store.settings.server ? 'Connected' : 'Files loaded'}${site ? ' · ' + site : ''}${store.model ? ` · ${store.model.screens.length} screens, ${(store.model.hazards || []).length} risky scenarios` : ''}`;
}

const clip = (t, n) => (String(t).length > n ? String(t).slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : String(t));

// ---- plain words: testers read this panel, so code references stay out of it ----
/** Drop file names, line numbers and code identifiers that the code model writes for agents ("(order-page.tsx:346)"). */
const plain = (s) => String(s ?? '')
  .replace(/\s*\((?=[^()]*(?:\.[cm]?[jt]sx?\b|:\d|\b[a-z]+[A-Z]\w*|\b[A-Z][a-z]+[A-Z]\w*))[^()]*\)/g, '')
  .replace(/\s*\b[\w./-]+\.[cm]?[jt]sx?(?::[\d~,-]+)?/g, '')
  .replace(/\s{2,}/g, ' ').replace(/\s+([.,;:])/g, '$1').trim();
/** A "what to watch" paragraph as separate points: "(a) … (b) …", or one point per sentence. */
const pointsOf = (s) => {
  const t = plain(s);
  let parts = t.split(/\s*\((?:[a-e]|[1-6])\)\s+/).map((x) => x.trim()).filter(Boolean);
  if (parts.length < 2) parts = t.split(/(?<=[.?!])\s+(?=[A-Z"“(])/).map((x) => x.trim()).filter(Boolean);
  return parts;
};
const pointHtml = (p) => (/^bug\b\s*:?/i.test(p) ? `<li class="bug"><strong>It is a bug if:</strong> ${esc(p.replace(/^bug\b\s*:?\s*/i, ''))}</li>` : `<li>${esc(p)}</li>`);

/** one thing worth trying on a control, from the code behind it; the tester ticks it */
const probeLine = (p) => `<span class="does probe${p.seen ? ' seen' : ''}"><button type="button" class="chip${p.seen ? ' on' : ''}" data-check="${esc(p.id)}"${p.seen ? ' disabled' : ''}>${p.seen ? '✓ tried' : 'Tried it'}</button> <strong>Try:</strong> ${esc(plain(p.try))}${p.expect ? `. <em>Expect:</em> ${esc(plain(p.expect))}` : ''}</span>`;

function comboSection(all) {
  // a control on its own (a setting on a page): each of its values once, shown as chips
  const solo = all.filter((g) => g.factors.length === 1);
  const groups = all.filter((g) => g.factors.length > 1);
  const soloHtml = solo.length ? `<section><h2>Values to try here · ${solo.reduce((a, g) => a + g.rows.filter((r) => !r.seen).length, 0)} left</h2><ol class="plain"><li>Set the control to one value.</li><li>Look at what changes.</li><li>Tick that value.</li></ol>${solo.map((g) => `<p><strong>${esc(g.factors[0])}</strong> ${g.rows.map((r) => `<button type="button" class="chip${r.seen ? ' on' : ''}" data-check="${esc(r.id)}"${r.seen ? ' disabled' : ''}>${r.seen ? '✓ ' : ''}${esc(r.values[0])}</button>`).join('')}</p>`).join('')}</section>` : '';
  return soloHtml + groups.map((g) => {
    const left = g.rows.filter((r) => !r.seen).length;
    return `<section><h2>Combinations to try · ${esc(g.form)} · ${left} of ${g.rows.length} left</h2><ol class="plain"><li>Set the form to match one row.</li><li>Submit or apply it.</li><li>Press <b>Tried</b> on that row.</li></ol><table class="combo"><thead><tr>${g.factors.map((f) => `<th>${esc(f)}</th>`).join('')}<th></th></tr></thead><tbody>${g.rows.map((r) => `<tr class="${r.seen ? 'seen' : ''}">${r.values.map((v) => `<td>${esc(v)}</td>`).join('')}<td><button type="button" class="chip${r.seen ? ' on' : ''}" data-check="${esc(r.id)}"${r.seen ? ' disabled' : ''}>${r.seen ? '✓' : 'Tried'}</button></td></tr>`).join('')}</tbody></table></section>`;
  }).join('');
}

/** how to get somewhere: recorded actions first; a route only the code suggests is marked */
const routeText = (r) => (r.distance === 0 ? 'You are there.'
  : r.distance === null ? `Nobody has been there yet.${r.address ? ` Its address is ${esc(r.address)}` : ''}`
    : `<ol class="route">${r.steps.map((l) => `<li>press <strong>${esc(l.press)}</strong> <span class="sub">→ ${esc(l.to)}</span></li>`).join('')}</ol>${r.fromCode ? '<span class="sub">This route comes from the code; nobody has taken it yet.</span>' : ''}`);
const openText = (o) => [o.changed && `${o.changed} changed in this build`, o.touchpoints && `${o.touchpoints} control${o.touchpoints > 1 ? 's' : ''} not tested`, o.probes && `${o.probes} input${o.probes > 1 ? 's' : ''} to try`, o.combos && `${o.combos} combination${o.combos > 1 ? 's' : ''}`, o.variants && `${o.variants} page state${o.variants > 1 ? 's' : ''}`].filter(Boolean).join(' · ');
const KIND = { hazard: 'RISKY SCENARIO', journey: 'KEY JOURNEY', effect: 'CHECK THE EFFECT' };
const kindPill = (q) => `<span class="pill ${q.kind === 'hazard' ? 'hz' : q.kind === 'effect' ? 'seq' : 'jr'}">${KIND[q.kind] || esc(q.kind)}${q.kind === 'hazard' && /high|critical|medium|low/.test(q.priority || '') ? ' · ' + esc(String(q.priority).toUpperCase()) : ''}</span>`;

/** "Where next": the nearest untested ground and the scenarios nobody has finished, with the way there */
function nextSection(n) {
  if (!n || (!n.places.length && !n.sequences.length && !n.otherLayout && !n.shared)) return '';
  const pinned = guide && (guide.kind === 'place' ? n.all.places.find((p) => p.screen === guide.id) : n.all.sequences.find((q) => q.id === guide.id));
  if (guide && (!pinned || pinned.distance === 0)) guide = null;   // arrived, or it is finished
  if (guide && pinned) {
    return `<section class="seq"><div class="row"><h2 class="grow">Guiding you to</h2><button type="button" id="guide-stop">Stop</button></div><h3>${esc(pinned.name)}</h3>${guide.kind === 'place' ? `<p class="sub">Waiting there: ${esc(openText(pinned.open))}</p>` : `<p class="sub">Starts with ${pinned.start.touch ? `“${esc(pinned.start.touch)}” on ` : ''}${esc(pinned.start.screen)}${pinned.needs ? ` · before you start: ${esc(plain(pinned.needs))}` : ''}</p>`}<p class="lbl">How to get there</p>${routeText(pinned)}</section>`;
  }
  const place = (p) => `<li><div class="row"><span class="grow"><strong>${esc(p.name)}</strong> <span class="sub">${p.distance === null ? 'not reached by anyone' : p.distance + (p.distance === 1 ? ' step away' : ' steps away')}</span></span>${p.distance ? `<button type="button" data-guide="place" data-id="${esc(p.screen)}">Guide me</button>` : ''}</div><span class="does">${esc(openText(p.open))}</span>${p.distance === null && p.address ? `<span class="does also">Address: ${esc(p.address)}</span>` : ''}</li>`;
  const seq = (q) => `<li><div class="row"><span class="grow">${kindPill(q)}<strong>${esc(q.name)}</strong> <span class="sub">${q.distance === null ? 'start not reached by anyone' : q.distance === 0 ? 'starts here' : q.distance + (q.distance === 1 ? ' step away' : ' steps away')}</span></span>${q.distance ? `<button type="button" data-guide="seq" data-id="${esc(q.id)}">Guide me</button>` : ''}</div>${q.needs ? `<span class="does also">Before you start: ${esc(plain(q.needs))}</span>` : ''}</li>`;
  return `<section><h2>Where next</h2>${n.places.length ? `<p class="sub">Nearest screens with something left to test (${n.placesTotal} in all${n.unreachable ? `, ${n.unreachable} nobody has reached` : ''})</p><ul>${n.places.map(place).join('')}</ul>` : ''}${n.sequences.length ? `<p class="lbl">Scenarios nobody has finished · ${n.sequencesTotal}</p><ul>${n.sequences.map(seq).join('')}</ul>` : ''}${n.shared ? `<p class="does" style="margin-top:8px"><strong>In menus and dialogs you can open from most screens:</strong> ${esc(openText(n.shared.open))}</p>` : ''}${n.otherLayout ? `<p class="does also" style="margin-top:8px">Only in the ${esc(n.otherLayout.layout)} layout (window ${n.otherLayout.layout === 'narrow' ? 'under' : 'at least'} ${n.otherLayout.narrowBelow} px wide): ${esc([n.otherLayout.touchpoints && n.otherLayout.touchpoints + ' controls', n.otherLayout.probes && n.otherLayout.probes + ' inputs to try', n.otherLayout.sequences && n.otherLayout.sequences + ' scenarios'].filter(Boolean).join(', '))}. Resize the window to work on them.</p>` : ''}</section>`;
}

const STATUS = { new: ['new', 'NOT TESTED'], crawled: ['new', 'ROBOT ONLY'], done: ['ok', 'DONE'], tested: ['idle', 'TESTED'] };
function touchList(items) {
  return `<ul>${items.map((t) => {
    const [cls, word] = t.seq && t.status === 'tested' ? ['seq', 'TRY NOW'] : STATUS[t.status] || ['idle', 'TESTED'];
    const does = t.does ? plain(t.does) : '';
    return `<li>${t.changed ? '<span class="pill hz">CHANGED</span>' : ''}<span class="pill ${cls}">${word}</span><strong>${esc(t.label)}</strong>${t.region === 'chrome' ? ' <span class="sub">(site menu)</span>' : ''}${t.warn ? ` <span class="pill hz">${esc(t.warn)}</span>` : ''}${t.mate ? ` <span class="pill idle">${esc(t.mate)} also pressed this</span>` : ''}${does ? `<span class="does" title="${esc(does)}">${esc(clip(does, 150))}</span>` : ''}${t.affects && t.affects.length ? `<span class="does also" title="${esc(t.affects.join(', '))}">May also change: ${esc(t.affects.slice(0, 5).join(', '))}${t.affects.length > 5 ? ` and ${t.affects.length - 5} more` : ''}</span>` : ''}${(t.probes || []).map(probeLine).join('')}</li>`;
  }).join('')}</ul>`;
}

/** "fill in" a field, "open" a link, "press" a button: the step reads the way the tester acts */
const verb = (k) => (/select|radio|multi/.test(k || '') ? 'Choose a value in' : /field|text/.test(k || '') ? 'Fill in' : /^tab/.test(k || '') ? 'Open the tab' : /link|menu item/.test(k || '') ? 'Open' : /checkbox|toggle|switch/.test(k || '') ? 'Switch' : /hover/.test(k || '') ? 'Hover over' : 'Press');
function stepsHtml(q) {
  let prev = null;
  return `<ol class="steps">${q.steps.map((s, i) => {
    const where = s.dialog ? ` in the “${esc(s.dialog)}” dialog` : prev && prev.screen === s.screen ? '' : ` on <em>${esc(s.screen)}</em>`;
    prev = s;
    const state = s.done ? 'done' : i === q.done ? 'next' : '';
    const what = s.touch ? `${verb(s.kind)} <strong>${esc(s.touch)}</strong>${where}` : `Go to <em>${esc(s.screen)}</em>`;
    return `<li class="${state}"><span class="mk">${s.done ? '✓' : i === q.done ? '➜' : i + 1}</span><span>${what}</span></li>`;
  }).join('')}</ol>`;
}
/** One scenario: what it is, every step (done ✓, next ➜), what to check, and the technical reason tucked away. */
function seqCard(q, open = false) {
  const check = q.watch ? pointsOf(q.watch) : [];
  const steps = q.kind === 'effect'
    ? `<ol class="steps"><li class="done"><span class="mk">✓</span><span>You changed something here.</span></li><li class="next"><span class="mk">➜</span><span>Open <strong>${esc(q.next.screen)}</strong> and check it shows the change.</span></li></ol>`
    : q.steps ? stepsHtml(q) : q.next ? `<p>Next: ${q.next.touch ? `press <strong>${esc(q.next.touch)}</strong> on ${esc(q.next.screen)}` : `get to <strong>${esc(q.next.screen)}</strong>`}</p>` : '';
  return `<details class="card"${open ? ' open' : ''}><summary>${kindPill(q)}<span class="sub">${q.done} of ${q.total} steps done</span> <span class="more"></span><div class="title">${esc(q.name)}</div><div class="bar"><i style="width:${Math.round(q.done / q.total * 100)}%"></i></div></summary>${q.needs ? `<p class="need"><b>Before you start:</b> ${esc(plain(q.needs))}</p>` : ''}<p class="lbl">Steps</p>${steps}${check.length ? `<p class="lbl">What to check</p><ul class="dots">${check.map(pointHtml).join('')}</ul>` : ''}${q.why ? `<details class="why"><summary>Why this can go wrong (technical)</summary><p class="sub">${esc(q.why)}</p></details>` : ''}</details>`;
}

/** A co-pilot hint. Agents write "Do: / Check: / Why:" lines (agent/COPILOT.md); older free text is shown as points. */
function hintHtml(h) {
  const lines = String(h.text).split(/\n+/).map((s) => s.trim()).filter(Boolean);
  const tag = /^(do|check|watch|why|first|needs?)\s*:\s*/i;
  const of = (re) => lines.filter((l) => re.test(l)).map((l) => l.replace(tag, ''));
  let body;
  if (lines.some((l) => tag.test(l))) {
    const first = of(/^(first|needs?)\s*:/i), todo = of(/^do\s*:/i), check = of(/^(check|watch)\s*:/i), why = of(/^why\s*:/i);
    const other = lines.filter((l) => !tag.test(l));
    body = `${other.length ? `<p>${esc(other.join(' '))}</p>` : ''}${first.length ? `<p class="need"><b>First:</b> ${esc(first.join(' '))}</p>` : ''}${todo.length ? `<p class="lbl">Do this</p><ol class="plain">${todo.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : ''}${check.length ? `<p class="lbl">Check</p><ul class="dots">${check.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}${why.length ? `<details class="why"><summary>Why</summary><p class="sub">${esc(why.join(' '))}</p></details>` : ''}`;
  } else {
    const parts = pointsOf(h.text);
    body = parts.length > 1 ? `<ul class="dots">${parts.map(pointHtml).join('')}</ul>` : `<p>${esc(plain(h.text))}</p>`;
  }
  const ago = h.ts ? Math.max(0, Math.round((Date.now() - h.ts) / 60000)) : null;
  return `<h2>Co-pilot suggestion${ago !== null ? ` <span class="sub" style="text-transform:none;letter-spacing:0;font-weight:400">· ${ago ? ago + ' min ago' : 'just now'}</span>` : ''}</h2>${body}`;
}

const HOWTO = `<ol class="howto"><li>Open the site you are testing <b>in this tab</b> and sign in.</li><li>First time only: open <b>Settings</b> above and press <b>Connect</b>.</li><li>Type the <b>role</b> you signed in as (in Settings).</li><li>Press <b>Start</b>.</li></ol><p class="sub" style="margin-top:8px">Then the panel shows the screen you are on, the scenarios to follow step by step, and the controls nobody has tested. Open <b>How to use</b> for the full guide.</p>`;

function render(a, session) {
  lastAdvice = a;
  $('dot').className = 'dot' + (session && session.active ? ' on' : '');
  $('status').textContent = session ? (session.active ? 'Recording' : 'Stopped') + ' · ' + hostOf(session.baseUrl) : 'Not recording';
  $('start').disabled = !!(session && session.active);
  $('stop').disabled = !(session && session.active);
  // the tab left the app: say so, because nothing on that site is recorded or matched
  const offSite = session && session.active && tabHost && tabHost !== hostOf(session.baseUrl);
  if (offSite) { $('site-warn').hidden = false; $('site-warn').innerHTML = `<strong>Not recording this page.</strong> This tab is on <b>${esc(tabHost)}</b>. Go back to <b>${esc(hostOf(session.baseUrl))}</b> to carry on.`; }
  else if (!startWarn) $('site-warn').hidden = true;
  if (!a || !a.ready) { $('main').innerHTML = `<div class="empty">${session ? '<p><strong>Waiting for the page.</strong></p><p class="sub">Click something in the app, or reload the page once if it was open before the extension was installed.</p>' : `<p><strong>Get started</strong></p>${HOWTO}`}</div>`; return; }

  const H = [];
  if (replay) {
    H.push(`<section class="agent"><h2>Returning to an earlier point · step ${replay.at}/${replay.total}</h2>${replay.wait ? `<p><strong>Your turn:</strong> ${esc(replay.wait)} What you type is never recorded, so I cannot do this part.</p><div class="row"><button id="replay-go" class="primary" type="button">Continue</button><button id="replay-stop" type="button">Stop</button></div>` : replay.stopped ? `<p>${esc(replay.stopped)}</p><div class="row"><button id="replay-stop" type="button">Close</button></div>` : `<p class="sub">Pressing your recorded steps again…${replay.skipped ? ' ' + esc(replay.skipped) : ''}</p>` + '<div class="row"><button id="replay-stop" type="button">Stop</button></div>'}</section>`);
  }
  for (const f of a.findings) {
    H.push(`<section class="alert"><h2>Something went wrong</h2><h3>${esc(f.title)}</h3><p class="sub">${esc(f.detail)}</p><p class="lbl">Steps that led here</p><ol>${f.steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol><div class="row" style="margin-top:8px"><button data-copy="${esc(JSON.stringify(f))}" type="button">Copy bug report</button></div></section>`);
  }
  // the co-pilot's latest suggestion, in full; older ones folded away
  const recentHints = hints.slice(-3).reverse();
  if (recentHints.length) H.push(`<section class="agent">${hintHtml(recentHints[0])}${recentHints.length > 1 ? `<details class="why"><summary>Earlier suggestions (${recentHints.length - 1})</summary>${recentHints.slice(1).map((h) => `<div style="margin-top:6px">${hintHtml(h)}</div>`).join('')}</details>` : ''}</section>`);
  const mates = (team.testers || []).filter((x) => !x.me && x.idleSeconds < 1800);
  if (mates.length) H.push(`<section><h2>Testing right now · ${mates.length + 1} people</h2><ul>${mates.map((x) => `<li><strong>${esc(x.tester)}</strong>${x.role ? ` <span class="sub">as ${esc(x.role)}</span>` : ''} is on <strong>${esc(x.screen || 'a page not seen yet')}</strong> <span class="sub">${x.actions} actions${x.idleSeconds > 90 ? `, idle ${Math.round(x.idleSeconds / 60)} min` : ''}${a.screen && x.state === a.screen.id ? ' · the same screen as you' : ''}</span></li>`).join('')}</ul></section>`);
  const also = new Map((team.alsoPressed || []).map((x) => [x.key, x.by]));
  for (const t of a.touchpoints) if (also.has(t.key)) t.mate = also.get(t.key).join(', ');
  if (a.lastAction && a.lastAction.surprise) H.push(`<section class="seq"><h2>Unusual result</h2><p>${esc(a.lastAction.surprise)}.</p><p class="sub">Check that this is meant to happen.</p></section>`);

  const badge = !store.map ? '' : a.screen.known ? (a.screen.testedBefore ? '<span class="pill ok">TESTED BEFORE</span>' : '<span class="pill new">NO PERSON HAS TESTED THIS SCREEN</span>') : '<span class="pill new">NEW SCREEN</span>';
  const inModel = a.screen.modelLoaded && !a.screen.inModel.length ? '<span class="pill seq">NOT IN THE CODE MODEL</span>' : '';
  // a situation that names the other layout ("narrow: single account") cannot be looked at in this window
  if (a.screen.layout) { const other = a.screen.layout === 'wide' ? 'narrow' : 'wide'; a.screen.variants = a.screen.variants.filter((v) => !new RegExp('^\\W*' + other + '\\b', 'i').test(v.variant)); }
  H.push(`<section><h2>You are on</h2><h3>${esc(a.screen.label)}</h3><p>${badge}${inModel}</p>${a.screen.blocker ? `<p><span class="pill seq">COVERED</span>Something is on top of most of this page. Controls under it are not listed.</p>` : ''}${a.lastAction ? `<p class="sub">Last action: ${esc(a.lastAction.label)} → ${esc(a.lastAction.to)}</p>` : ''}</section>`);

  // scenarios: what the tester is furthest into comes first, then the ones that start on this screen
  const active = a.sequences.filter((q) => q.status === 'in-progress').sort((x, y) => y.done / y.total - x.done / x.total);
  const startable = a.sequences.filter((q) => q.status === 'open' && q.next && q.next.here).slice(0, 5);
  if (active.length) H.push(`<section class="seq"><h2>Scenarios in progress · ${active.length}</h2>${active.slice(0, 3).map((q, n) => seqCard(q, n === 0)).join('')}${active.length > 3 ? `<details class="why"><summary>${active.length - 3} more you have started</summary>${active.slice(3).map((q) => seqCard(q)).join('')}</details>` : ''}</section>`);
  if (startable.length) H.push(`<section><h2>Scenarios you can start here · ${startable.length}</h2><p class="sub">Open one to see every step. Follow them in order; the panel ticks each step as you do it.</p>${startable.map((q, n) => seqCard(q, !active.length && n === 0)).join('')}</section>`);
  const NEXT_SLOT = H.push('') - 1;   // "Where next" goes here once the whole-app comparison below is done

  // page-body controls first; the site menu is on every screen and can wait
  const todo = a.touchpoints.filter((t) => t.changed || t.status === 'new' || t.status === 'crawled' || t.seq || (t.probes || []).some((p) => !p.seen)).sort((x, y) => (y.changed ? 1 : 0) - (x.changed ? 1 : 0) || (x.region === 'main' ? 0 : 1) - (y.region === 'main' ? 0 : 1));
  const rest = a.touchpoints.filter((t) => !todo.includes(t));
  H.push(`<section><div class="row"><h2 class="grow">To test on this screen · ${todo.length}</h2><button id="marks" type="button" title="Outline the untested controls in the page">${showMarks ? 'Hide outlines' : 'Outline on page'}</button></div>${todo.length ? `<p class="sub">Press each one and check the result. Red outlines in the page show where they are.</p>${touchList(todo)}` : '<p class="sub">Every control here has been tested, including right after your last action.</p>'}${rest.length ? `<details class="why"><summary>${rest.length} already tested</summary>${touchList(rest)}</details>` : ''}</section>`);

  if (a.screen.variants.length) {
    const seen = a.screen.variants.filter((v) => v.seen).length;
    H.push(`<section><h2>Page states · ${seen} of ${a.screen.variants.length} seen</h2><p class="sub">This screen looks different depending on its data. When you see one of these states, tick it.</p><p>${chips(a.screen.variants.slice(0, 6))}</p>${a.screen.variants.length > 6 ? `<details${openVariants ? ' open' : ''} id="more-variants"><summary class="sub">${a.screen.variants.length - 6} more states</summary><p>${chips(a.screen.variants.slice(6))}</p></details>` : ''}</section>`);
  }
  if (a.screen.combos && a.screen.combos.length) H.push(comboSection(a.screen.combos));

  const rows = tl.steps.map((s, i) => ({ s, i }));
  const shown = showAllSteps ? rows : rows.slice(-8);
  H.push(`<section><div class="row"><h2 class="grow">Your steps · ${tl.steps.filter((s) => !s.note).length}</h2><button id="copy-all" type="button">Copy all steps</button></div>
    ${rows.length > shown.length ? `<button id="all-steps" type="button" class="link">Show all ${rows.length}</button>` : ''}
    <ul class="path">${shown.map(({ s, i }) => (s.note ? `<li class="note">📌 ${esc(s.label)}</li>` : `<li><div class="row"><span class="grow">${s.n}. ${esc(stepText(s))} <span class="sub">→ ${esc(s.to?.label || '')}</span>${s.failed.length ? ' <span class="pill hz">request failed</span>' : ''}${s.errors.length ? ' <span class="pill hz">error</span>' : ''}</span><button data-copy-to="${i}" type="button" title="Copy the steps up to here">Copy</button><button data-return="${i}" type="button" title="Start over and press these steps again, up to here">Return here</button></div></li>`)).join('') || '<li class="sub">Nothing yet. Every action you take is noted here.</li>'}</ul>
    <div class="row" style="margin-top:8px"><input type="text" id="note" class="grow" placeholder="Note this moment, e.g. total looks wrong"><button id="add-note" type="button">Add note</button></div></section>`);

  if (saved) {
    H.push(`<section><div class="row"><h2 class="grow">Saved path · ${esc(saved.name)}</h2><button id="close-saved" type="button">Close</button></div><p class="sub">Someone's recorded steps. Return here presses them in this tab, from ${esc(saved.tl.startUrl)}.</p>
      <ul class="path">${saved.tl.steps.map((s, i) => (s.note ? `<li class="note">📌 ${esc(s.label)}</li>` : `<li><div class="row"><span class="grow">${s.n}. ${esc(stepText(s))} <span class="sub">→ ${esc(s.to?.label || '')}</span>${s.failed.length ? ' <span class="pill hz">request failed</span>' : ''}${s.errors.length ? ' <span class="pill hz">error</span>' : ''}</span><button data-return-saved="${i}" type="button">Return here</button></div></li>`)).join('')}</ul></section>`);
  }

  const P = [`<h2>Progress</h2><p class="lbl" style="margin-top:0">This session</p><div class="stats"><div><b>${a.session.actions}</b><span>actions</span></div><div><b>${a.session.newActions}</b><span>new to the team</span></div><div><b>${a.session.newPairs}</b><span>new sequences</span></div></div>`];
  if (store.model) {
    const g = [buildGraphSafe()].filter(Boolean);
    const cmp = compareExpected([...(store.map ? [store.map] : []), ...g], store.model, { idx: ctx.idx, changed: store.changed || undefined });
    if (ctx) {
      const n = /** @type {any} */ (nextUp(ctx, cmp, a.screen, { limit: 4 }));
      n.all = guide ? nextUp(ctx, cmp, a.screen, { limit: 1e6 }) : n;
      // right under the scenarios: it answers "what now?"
      H[NEXT_SLOT] = nextSection(n);
    }
    const s = cmp.summary;
    const meter = (label, c) => (c && c.total ? `<li><span>${label}</span><b>${c.done}/${c.total}</b><div class="bar"><i style="width:${Math.round(c.done / c.total * 100)}%;background:var(--good)"></i></div></li>` : '');
    const open = cmp.sequences.filter((q) => q.status !== 'done');
    const never = cmp.screens.filter((x) => !x.seen);
    P.push(`<p class="lbl">Whole app, from the code</p><ul class="meter">${meter('All scenarios', s.scenarios)}${s.changed ? meter('Changed in this build, tested again', s.changed) : ''}${meter('Risky scenarios', s.hazards)}${meter('Key journeys', s.journeys)}${meter('Screens tested', s.screens)}${meter('Controls tested', s.touchpoints)}${meter('Page states', s.variants)}${meter('Inputs to try', s.probes)}${meter('Combinations', s.combos)}${meter('Cause → effect checks', s.effects)}${s.roles.length ? meter(`Per role (${esc(s.roles.join(', '))})`, s.matrix) : ''}</ul>${open.length ? `<details class="why"><summary>${open.length} scenarios still open</summary><ul>${open.map((q) => `<li>${kindPill(q)}${esc(q.name)} <span class="sub">${q.done}/${q.total}</span></li>`).join('')}</ul></details>` : ''}${never.length ? `<details class="why"><summary>${never.length} screens nobody has reached</summary><ul>${never.map((x) => `<li>${esc(x.name)} <span class="sub">${esc(x.route)}</span></li>`).join('')}</ul></details>` : ''}`);
  }
  H.push(`<section>${P.join('')}</section>`);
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
  tabHost = session ? await chrome.tabs.get(session.tabId).then((t) => hostOf(t.url || ''), () => '') : '';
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
async function startOn(tab) {
  const prefs = { tester: $('tester').value, build: $('build').value, role: $('role').value.trim() };
  await chrome.storage.local.set({ prefs });
  startWarn = false; $('site-warn').hidden = true;
  await send({ type: 'start', tabId: tab.id, meta: prefs });
  refreshSoon();
}
$('start').addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  // The map is made on one site. Starting on another (a mail tab, a calendar) records pages no scenario is about.
  const want = appHost(), here = hostOf(tab.url || '');
  if (want && here !== want) {
    startWarn = true;
    $('site-warn').hidden = false;
    $('site-warn').innerHTML = `<p><strong>This tab is not the app you are testing.</strong></p><ul class="dots"><li>This tab: <b>${esc(here || 'no web page')}</b></li><li>The loaded map is for: <b>${esc(want)}</b></li></ul><p>Open <b>${esc(want)}</b> in this tab, then press Start again.</p><div class="row" style="margin-top:6px"><button id="start-anyway" type="button">Record this site anyway</button></div>`;
    $('start-anyway').onclick = () => startOn(tab);
    return;
  }
  await startOn(tab);
});
// the recorded tab moved to another site, or back: redraw the warning
chrome.tabs.onUpdated.addListener((id, info) => { if (store.session && id === store.session.tabId && info.url) refreshSoon(); });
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
