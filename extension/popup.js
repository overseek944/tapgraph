const $ = (id) => document.getElementById(id);
const send = (msg) => new Promise((resolve) => chrome.runtime.sendMessage(msg, resolve));

async function refresh() {
  const st = await send({ type: 'status' });
  const s = st && st.session;
  $('status').innerHTML = s
    ? `<b>${s.active ? 'Recording' : 'Stopped'}</b> · ${st.events} events<br>${s.baseUrl}`
    : 'Not recording. Open the app under test, then press Start.';
  $('start').disabled = !!(s && s.active);
  $('stop').disabled = !(s && s.active);
  $('export').disabled = !s;
}

$('start').addEventListener('click', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  await send({ type: 'start', tabId: tab.id, meta: { tester: $('tester').value, build: $('build').value } });
  await chrome.storage.local.set({ prefs: { tester: $('tester').value, build: $('build').value } });
  refresh();
});
$('stop').addEventListener('click', async () => { await send({ type: 'stop' }); refresh(); });
$('clear').addEventListener('click', async () => { await send({ type: 'clear' }); refresh(); });
$('export').addEventListener('click', async () => {
  const trace = await send({ type: 'export' });
  if (!trace) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(trace)], { type: 'application/json' }));
  a.download = `${trace.id}.trace.json`;
  a.click();
});

chrome.storage.local.get('prefs').then(({ prefs }) => { if (prefs) { $('tester').value = prefs.tester || ''; $('build').value = prefs.build || ''; } });
refresh();
setInterval(refresh, 1500);
