// Isolated-world bridge between the page agent (MAIN world, no chrome.* access)
// and the extension service worker.
(() => {
  const tell = (cmd, extra) => window.postMessage({ source: 'tapgraph-bridge', cmd, ...extra }, '*');
  const waiting = new Map(); // replay requests waiting for the agent's answer
  let seq = 0;

  window.addEventListener('message', (m) => {
    if (m.source !== window || !m.data || m.data.source !== 'tapgraph-agent') return;
    if (m.data.reply) { const done = waiting.get(m.data.reply.id); waiting.delete(m.data.reply.id); if (done) done({ ok: !!m.data.reply.ok }); return; }
    if (!m.data.ev) return;
    try { chrome.runtime.sendMessage({ type: 'event', ev: m.data.ev }); } catch { /* extension reloaded */ }
  });

  chrome.runtime.onMessage.addListener((msg, _sender, respond) => {
    if (!msg || msg.type !== 'cmd') return;
    if (msg.cmd === 'act') {
      const id = ++seq;
      waiting.set(id, respond);
      setTimeout(() => { if (waiting.delete(id)) respond({ ok: false }); }, 3000);
      tell('act', { id, el: msg.el });
      return true; // answer comes later
    }
    tell(msg.cmd, { items: msg.items });
  });

  // A recording survives navigations: ask on every page load whether this tab is being recorded.
  const ask = () => {
    try {
      chrome.runtime.sendMessage({ type: 'is-recording' }, (res) => { if (!chrome.runtime.lastError && res && res.recording) tell('start'); });
    } catch { /* extension reloaded */ }
  };
  ask();
  document.addEventListener('DOMContentLoaded', ask, { once: true });
})();
