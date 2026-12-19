// Service worker: owns the recording session. Every event is written to
// chrome.storage.local under its own key, so nothing is lost when the worker sleeps.
//
//   session            -> { id, tabId, startedAt, baseUrl, meta, active }
//   ev:<id>:<ts>:<n>   -> one event
//   settings           -> { server }   optional local `tapgraph serve` URL
//   map, model         -> team map (graph.json) and code model (expected-model.json) for the side panel

const get = (k) => chrome.storage.local.get(k);
const pad = (n, w) => String(n).padStart(w, '0');

chrome.sidePanel?.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

async function startRecording(tabId, meta = {}) {
  const tab = await chrome.tabs.get(tabId);
  const session = { id: 'manual-' + Date.now().toString(36), tabId, startedAt: new Date().toISOString(), baseUrl: new URL(tab.url).origin + '/', meta, active: true };
  await chrome.storage.local.set({ session });
  await chrome.tabs.sendMessage(tabId, { type: 'cmd', cmd: 'start' }).catch(() => {});
  return session;
}

async function stopRecording() {
  const { session } = await get('session');
  if (!session) return null;
  session.active = false;
  await chrome.storage.local.set({ session });
  await chrome.tabs.sendMessage(session.tabId, { type: 'cmd', cmd: 'stop' }).catch(() => {});
  return session;
}

// Events of the current session, kept in memory so the side panel does not re-read all of storage
// on every click. Storage stays the source of truth; the cache is rebuilt when the worker wakes up.
let cache = null; // { id, keys: string[], events: any[] }
async function loadCache(session) {
  if (cache && cache.id === session.id) return cache;
  const all = await chrome.storage.local.get(null);
  const prefix = `ev:${session.id}:`;
  const keys = Object.keys(all).filter((k) => k.startsWith(prefix)).sort();
  cache = { id: session.id, keys, events: keys.map((k) => all[k]) };
  return cache;
}
async function addEvent(session, key, ev) {
  await chrome.storage.local.set({ [key]: ev });
  if (!cache || cache.id !== session.id) return;
  if (cache.keys.includes(key)) return;
  let i = cache.keys.length;
  while (i > 0 && cache.keys[i - 1] > key) i--;
  cache.keys.splice(i, 0, key); cache.events.splice(i, 0, ev);
}

async function exportTrace() {
  const { session } = await get('session');
  if (!session) return null;
  const { events } = await loadCache(session);
  return { version: 1, id: session.id, source: 'manual', startedAt: session.startedAt, baseUrl: session.baseUrl, meta: session.meta, events: [...events] };
}

/** Remove recorded sessions; keep the loaded map, model and settings. */
async function clearAll() {
  const all = await chrome.storage.local.get(null);
  cache = null;
  await chrome.storage.local.remove(Object.keys(all).filter((k) => k === 'session' || k.startsWith('ev:')));
}

function loadAndWait(tabId, url) {
  return new Promise((resolve) => {
    const done = () => { clearTimeout(timer); chrome.tabs.onUpdated.removeListener(onUpdate); resolve(); };
    const onUpdate = (id, info) => { if (id === tabId && info.status === 'complete') done(); };
    const timer = setTimeout(done, 8000);
    chrome.tabs.onUpdated.addListener(onUpdate);
    chrome.tabs.update(tabId, { url });
  });
}

/** Mirror the session to a local `tapgraph serve`, so an AI agent can follow along and the trace is saved for the team. */
async function forward(session, ev) {
  const { settings } = await get('settings');
  if (!settings || !settings.server) return;
  const { id, startedAt, baseUrl, meta } = session;
  fetch(settings.server.replace(/\/$/, '') + '/events', {
    method: 'POST', headers: { 'content-type': 'application/json', ...(settings.token ? { 'x-tapgraph-token': settings.token } : {}) },
    body: JSON.stringify({ session: { id, startedAt, baseUrl, meta }, events: [ev] }),
  }).catch(() => {});
}

const originOf = (u) => { try { return new URL(u).origin; } catch { return ''; } };
/** The recorded tab, on the site recording started on. A tester who opens their mail in the same tab is not recorded. */
const recorded = (session, sender) => !!(session && session.active && sender.tab && sender.tab.id === session.tabId
  && originOf(sender.url || sender.tab.url || '') === originOf(session.baseUrl));

chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  (async () => {
    const { session } = await get('session');
    if (msg.type === 'event') {
      if (recorded(session, sender)) {
        await loadCache(session);
        await addEvent(session, `ev:${session.id}:${pad(msg.ev.ts, 14)}:${pad(msg.ev.n || 0, 7)}`, msg.ev);
        forward(session, msg.ev);
      }
      return respond(true);
    }
    if (msg.type === 'is-recording') return respond({ recording: recorded(session, sender) });
    if (msg.type === 'start') return respond(await startRecording(msg.tabId, msg.meta));
    if (msg.type === 'stop') return respond(await stopRecording());
    if (msg.type === 'export') return respond(await exportTrace());
    if (msg.type === 'clear') return respond(await clearAll());
    // ---- journal: notes, and returning to an earlier point by replaying the tester's own steps ----
    if (msg.type === 'bug' && session) {
      const ts = Date.now();
      const ev = { t: 'bug', title: String(msg.title || 'Bug').slice(0, 200), ts };
      await loadCache(session);
      await addEvent(session, `ev:${session.id}:${pad(ts, 14)}:${pad(9999998, 7)}`, ev);
      forward(session, ev);
      return respond(true);
    }
    if (msg.type === 'screenshot' && session) {
      // Only on the tester's explicit "Report a bug". The picture goes into a file they download; it is never stored in the trace.
      try { const tab = await chrome.tabs.get(session.tabId); return respond({ dataUrl: await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' }) }); } catch (e) { return respond({ error: String(e && e.message || e) }); }
    }
    if ((msg.type === 'mark' || msg.type === 'variant' || msg.type === 'check') && session) {
      const ts = Date.now();
      const ev = msg.type === 'mark' ? { t: 'mark', label: String(msg.label).slice(0, 200), ts } : msg.type === 'check' ? { t: 'check', id: String(msg.id).slice(0, 400), ts } : { t: 'variant', screen: msg.screen, variant: msg.variant, ts };
      await loadCache(session);
      await addEvent(session, `ev:${session.id}:${pad(ts, 14)}:${pad(9999999, 7)}`, ev);
      forward(session, ev);
      return respond(true);
    }
    if (msg.type === 'resume' && session) {
      session.active = true;
      await chrome.storage.local.set({ session });
      await chrome.tabs.sendMessage(session.tabId, { type: 'cmd', cmd: 'start' }).catch(() => {});
      return respond(session);
    }
    if (msg.type === 'navigate' && session) {
      // A restart is part of the record: without the marker, the page that loads next would look like
      // the result of the tester's last click.
      const ts = Date.now(); const ev = { t: 'reset', ts };
      await loadCache(session);
      await addEvent(session, `ev:${session.id}:${pad(ts, 14)}:${pad(9999999, 7)}`, ev);
      forward(session, ev);
      // Through a blank page, so the app really loads from scratch (a hash-only change would not).
      await loadAndWait(session.tabId, 'about:blank');
      await loadAndWait(session.tabId, msg.url);
      return respond(true);
    }
    if (msg.type === 'back' && session) { await chrome.tabs.goBack(session.tabId).catch(() => {}); return respond(true); }
    if (msg.type === 'act' && session) {
      const res = await chrome.tabs.sendMessage(session.tabId, { type: 'cmd', cmd: 'act', el: msg.el }).catch(() => null);
      return respond(res || { ok: false });
    }
    if (msg.type === 'highlight') {
      if (session) await chrome.tabs.sendMessage(session.tabId, { type: 'cmd', cmd: 'highlight', items: msg.items }).catch(() => {});
      return respond(true);
    }
    respond(null);
  })();
  return true; // async response
});

// Exposed for automated tests (test/e2e.test.js drives the worker directly).
Object.assign(self, { startRecording, stopRecording, exportTrace, clearAll });
