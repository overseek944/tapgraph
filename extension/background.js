// Service worker: owns the recording session. Every event is written to
// chrome.storage.local under its own key, so nothing is lost when the worker sleeps.
//
//   session            -> { id, tabId, startedAt, baseUrl, meta, active }
//   ev:<id>:<ts>:<n>   -> one event

const get = (k) => chrome.storage.local.get(k);
const pad = (n, w) => String(n).padStart(w, '0');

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

async function exportTrace() {
  const all = await chrome.storage.local.get(null);
  const session = all.session;
  if (!session) return null;
  const prefix = `ev:${session.id}:`;
  const events = Object.keys(all).filter((k) => k.startsWith(prefix)).sort().map((k) => all[k]);
  return { version: 1, id: session.id, source: 'manual', startedAt: session.startedAt, baseUrl: session.baseUrl, meta: session.meta, events };
}

async function clearAll() { await chrome.storage.local.clear(); }

chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  (async () => {
    const { session } = await get('session');
    if (msg.type === 'event') {
      if (session && session.active && sender.tab && sender.tab.id === session.tabId) {
        await chrome.storage.local.set({ [`ev:${session.id}:${pad(msg.ev.ts, 14)}:${pad(msg.ev.n || 0, 7)}`]: msg.ev });
      }
      return respond(true);
    }
    if (msg.type === 'is-recording') return respond({ recording: !!(session && session.active && sender.tab && sender.tab.id === session.tabId) });
    if (msg.type === 'start') return respond(await startRecording(msg.tabId, msg.meta));
    if (msg.type === 'stop') return respond(await stopRecording());
    if (msg.type === 'export') return respond(await exportTrace());
    if (msg.type === 'clear') return respond(await clearAll());
    if (msg.type === 'status') {
      const keys = session ? Object.keys(await chrome.storage.local.get(null)).filter((k) => k.startsWith(`ev:${session.id}:`)) : [];
      return respond({ session, events: keys.length });
    }
    respond(null);
  })();
  return true; // async response
});

// Exposed for automated tests (test/extension.e2e.test.js drives the worker directly).
Object.assign(self, { startRecording, stopRecording, exportTrace, clearAll });
