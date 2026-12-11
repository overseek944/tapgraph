// Isolated-world bridge between the page agent (MAIN world, no chrome.* access)
// and the extension service worker.
(() => {
  const tell = (cmd, extra) => window.postMessage({ source: 'tapgraph-bridge', cmd, ...extra }, '*');

  window.addEventListener('message', (m) => {
    if (m.source !== window || !m.data || m.data.source !== 'tapgraph-agent') return;
    try { chrome.runtime.sendMessage({ type: 'event', ev: m.data.ev }); } catch { /* extension reloaded */ }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === 'cmd') tell(msg.cmd, { items: msg.items });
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
