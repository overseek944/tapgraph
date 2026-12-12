/*
 * TapGraph page agent — runs INSIDE the page under test.
 *
 * One file, no dependencies, no build step. It is injected by:
 *   - the crawler            (src/crawler/explore.js, via addInitScript)
 *   - the Playwright recorder (src/playwright/recorder.js)
 *   - the Chrome extension   (extension/page-agent.js is a synced copy)
 *
 * Responsibilities:
 *   1. snapshot(): describe what a human can currently touch (interactive
 *      elements, open dialog, headings, URL). No field values are captured.
 *   2. settle(): resolve when the page stops changing (DOM + fetch/XHR quiet).
 *   3. start()/stop(): record human actions as events
 *        {t:'snapshot'} {t:'action'} {t:'request'} {t:'error'}
 *      and hand them to the host through window.__tapgraphEmit (Playwright
 *      binding) or window.postMessage (extension bridge).
 *
 * The agent never decides what a "state" is. It only reports raw facts;
 * src/core/fingerprint.js turns snapshots into states, so abstraction rules
 * can change later and old traces can be rebuilt.
 */
(() => {
  if (window.__tapgraph) return;

  const INTERACTIVE = [
    'a[href]', 'button', 'input:not([type=hidden])', 'select', 'textarea', 'summary',
    '[role=button]', '[role=link]', '[role=tab]', '[role=menuitem]', '[role=checkbox]',
    '[role=radio]', '[role=switch]', '[role=option]', '[role=combobox]', '[role=textbox]',
    '[onclick]', '[contenteditable=""]', '[contenteditable=true]',
  ].join(',');
  const CHROME_REGION = 'nav,header,footer,[role=navigation],[role=tablist],[role=menubar],[role=toolbar],[role=banner],[role=contentinfo]';
  const MAX_POINTER_SCAN = 4000;

  let els = [];          // elements of the most recent snapshot, index-aligned
  let recording = false;
  let pending = 0;       // in-flight fetch/XHR
  let lastMutation = Date.now();
  let lastSnapshotSig = '';
  let actionSeq = 0;
  let emitSeq = 0;

  const clean = (s, n = 80) => (s || '').replace(/\s+/g, ' ').trim().slice(0, n);

  function visible(el) {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    if (el.checkVisibility && !el.checkVisibility({ visibilityProperty: true })) return false;
    if (el.closest('[aria-hidden=true],[inert]')) return false;
    return true;
  }

  function roleOf(el) {
    const explicit = el.getAttribute('role');
    if (explicit) return explicit;
    const tag = el.tagName.toLowerCase();
    if (tag === 'a') return 'link';
    if (tag === 'button' || tag === 'summary') return 'button';
    if (tag === 'select') return 'combobox';
    if (tag === 'textarea') return 'textbox';
    if (tag === 'input') {
      const t = (el.type || 'text').toLowerCase();
      if (t === 'checkbox' || t === 'radio') return t;
      if (t === 'submit' || t === 'button' || t === 'reset' || t === 'image') return 'button';
      return 'textbox';
    }
    return el.isContentEditable ? 'textbox' : 'clickable';
  }

  function nameOf(el) {
    const aria = el.getAttribute('aria-label');
    if (aria) return clean(aria);
    const by = el.getAttribute('aria-labelledby');
    if (by) {
      const t = by.split(/\s+/).map((id) => document.getElementById(id)?.textContent || '').join(' ');
      if (clean(t)) return clean(t);
    }
    const tag = el.tagName.toLowerCase();
    if (tag === 'input' || tag === 'select' || tag === 'textarea') {
      const t = (el.type || '').toLowerCase();
      if (t === 'submit' || t === 'button' || t === 'reset') return clean(el.value || t);
      const label = el.labels && el.labels[0] ? el.labels[0].textContent : '';
      return clean(label || el.getAttribute('placeholder') || el.getAttribute('name') || el.id || t);
    }
    const text = clean(el.innerText || el.textContent);
    if (text) return text;
    const img = el.querySelector('img[alt]');
    const named = clean(el.getAttribute('title') || (img && img.alt) || '');
    if (named) return named;
    // Icon-only controls: name them by their icon or their wiring, so they are not all just "button".
    const icon = el.querySelector('i[class],svg[class],span[class*="icon"]') || el;
    const m = String(icon.getAttribute('class') || '').match(/(?:^|\s)(?:fa[a-z]?|bi|mdi|icon|glyphicon|ti|ri|lucide)-([a-z][a-z0-9-]*)/);
    if (m && !/^(fw|lg|sm|xs|\dx|spin|solid|regular)$/.test(m[1])) return clean(m[1].replace(/-/g, ' ') + ' icon');
    const svgTitle = el.querySelector('svg title');
    return clean((svgTitle && svgTitle.textContent) || el.getAttribute('data-widget') || el.getAttribute('data-action') || el.getAttribute('data-testid') || el.getAttribute('name') || '');
  }

  // Tag/class chain without indexes: identical for repeated list items.
  function structOf(el) {
    const parts = [];
    for (let n = el, d = 0; n && n !== document.body && d < 5; n = n.parentElement, d++) {
      const cls = [...n.classList].filter((c) => !/\d{3,}/.test(c)).sort().slice(0, 2).join('.');
      parts.unshift(n.tagName.toLowerCase() + (cls ? '.' + cls : ''));
    }
    return parts.join('>');
  }

  function selectorOf(el) {
    const tid = el.getAttribute('data-testid') || el.getAttribute('data-test') || el.getAttribute('data-cy');
    if (tid) return `[data-testid="${tid}"]`;
    const parts = [];
    for (let n = el; n && n.nodeType === 1 && n !== document.documentElement; n = n.parentElement) {
      if (n.id && /^[A-Za-z][\w-]*$/.test(n.id) && !/\d{4,}/.test(n.id) && document.querySelectorAll('#' + n.id).length === 1) {
        parts.unshift('#' + n.id);
        break;
      }
      const tag = n.tagName.toLowerCase();
      const same = n.parentElement ? [...n.parentElement.children].filter((c) => c.tagName === n.tagName) : [n];
      parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(n) + 1})` : tag);
    }
    return parts.join('>');
  }

  function topDialog() {
    const ds = [...document.querySelectorAll('dialog[open],[role=dialog],[role=alertdialog]')].filter(visible);
    const d = ds[ds.length - 1];
    if (!d) return null;
    const modal = d.getAttribute('aria-modal') === 'true' || (d.matches && d.matches(':modal'));
    const heading = d.querySelector('h1,h2,h3,[role=heading]');
    // a generic aria-label ("Modal dialog") says nothing; the heading inside names it
    const aria = d.getAttribute('aria-label') || '';
    const generic = /^(modal|dialog|modal dialog|popup|pop-up|overlay)$/i.test(aria.trim());
    return { el: d, modal, name: clean((!generic && aria) || (heading && heading.textContent) || aria || 'dialog', 60) };
  }

  function collect() {
    const dialog = topDialog();
    const scope = dialog && dialog.modal ? dialog.el : document;
    const found = [...scope.querySelectorAll(INTERACTIVE)].filter(visible);
    const set = new Set(found);
    // Heuristic for JS-only click targets: outermost element showing a pointer cursor.
    const all = scope.querySelectorAll('*');
    if (all.length <= MAX_POINTER_SCAN) {
      for (const el of all) {
        if (set.has(el) || el.closest(INTERACTIVE)) continue;
        if (getComputedStyle(el).cursor !== 'pointer') continue;
        if (el.parentElement && getComputedStyle(el.parentElement).cursor === 'pointer') continue;
        if (el.querySelector(INTERACTIVE) || !visible(el)) continue;
        found.push(el);
        set.add(el);
      }
    }
    return { dialog, found };
  }

  // Is something else on top of this element (a loader, a cookie wall, a modal without ARIA)?
  // Only decidable for elements inside the viewport; others are assumed reachable.
  function coveredBy(el) {
    const r = el.getBoundingClientRect();
    const x = r.left + r.width / 2; const y = r.top + r.height / 2;
    if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return null;
    const top = document.elementFromPoint(x, y);
    if (!top || el.contains(top) || top.contains(el) || top.closest('[data-tapgraph-overlay]')) return null;
    if (top.closest('label') && top.closest('label').control === el) return null;
    return top;
  }

  function describe(el, i) {
    const tag = el.tagName.toLowerCase();
    const d = {
      i, role: roleOf(el), name: nameOf(el), tag, struct: structOf(el), selector: selectorOf(el),
      region: el.closest(CHROME_REGION) ? 'chrome' : 'main',
    };
    const tid = el.getAttribute('data-testid') || el.getAttribute('data-test') || el.getAttribute('data-cy');
    if (tid) d.testid = tid;
    if (tag === 'input') d.type = (el.type || 'text').toLowerCase();
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') d.disabled = true;
    if (coveredBy(el)) d.covered = true;
    if (el.checked || el.getAttribute('aria-checked') === 'true') d.checked = true;
    if (el.getAttribute('aria-expanded') === 'true') d.expanded = true;
    if (el.getAttribute('aria-selected') === 'true' || el.hasAttribute('aria-current')) d.current = true;
    if (tag === 'a') {
      try {
        const u = new URL(el.href, location.href);
        if (u.origin !== location.origin) d.external = true;
        if (el.target === '_blank') d.newTab = true;
      } catch { /* ignore */ }
    }
    return d;
  }

  function snapshot(reason = 'manual') {
    const { dialog, found } = collect();
    els = found;
    // If one element sits on top of most of the page, say so: nothing under it can be touched.
    let blocker = null;
    const tops = new Map();
    let onScreen = 0;
    for (const el of found) {
      const r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) continue;
      onScreen++;
      const t = coveredBy(el); if (t) tops.set(t, (tops.get(t) || 0) + 1);
    }
    const worst = [...tops].sort((a, b) => b[1] - a[1])[0];
    if (worst && worst[1] >= 3 && worst[1] >= onScreen * 0.6) blocker = clean(worst[0].tagName.toLowerCase() + (worst[0].id ? '#' + worst[0].id : '') + (worst[0].classList[0] ? '.' + worst[0].classList[0] : ''), 60);
    return {
      blocker,
      url: location.href,
      title: clean(document.title, 100),
      reason,
      dialog: dialog ? dialog.name : null,
      // h1s first: the first entry is used as the screen's name, and an h2 deep in the page is a poor one
      headings: [...document.querySelectorAll('h1'), ...document.querySelectorAll('h2')].filter(visible).slice(0, 6).map((h) => clean(h.textContent, 60)),
      hasH1: [...document.querySelectorAll('h1')].some(visible),
      // window width: the same address can render a different layout when narrow
      vw: window.innerWidth,
      elements: found.map(describe),
    };
  }

  function settle(quiet = 250, max = 4000) {
    return new Promise((resolve) => {
      const started = Date.now();
      const tick = () => {
        const now = Date.now();
        if ((pending === 0 && now - lastMutation >= quiet) || now - started >= max) resolve();
        else setTimeout(tick, 50);
      };
      setTimeout(tick, 50);
    });
  }

  function emit(ev) {
    ev.ts = Date.now();
    ev.n = ++emitSeq;
    try {
      if (typeof window.__tapgraphEmit === 'function') window.__tapgraphEmit(ev);
      else window.postMessage({ source: 'tapgraph-agent', ev }, '*');
    } catch { /* host gone */ }
  }

  const sigOf = (snap) => JSON.stringify([snap.url, snap.dialog, snap.elements.map((e) => [e.role, e.name, e.disabled, e.checked, e.expanded, e.current])]);

  function emitSnapshot(reason, force) {
    const snap = snapshot(reason);
    const sig = sigOf(snap);
    if (!force && sig === lastSnapshotSig) return;
    lastSnapshotSig = sig;
    emit({ t: 'snapshot', snap });
  }

  // ---- network + error taps (always installed; only emit while recording) ----
  const shortUrl = (u) => { try { return new URL(u, location.href).href; } catch { return String(u); } };
  const origFetch = window.fetch;
  if (origFetch) {
    window.fetch = function (input, init) {
      const method = ((init && init.method) || (input && input.method) || 'GET').toUpperCase();
      const url = shortUrl(input && input.url ? input.url : input);
      pending++;
      const done = (status) => { pending = Math.max(0, pending - 1); lastMutation = Date.now(); if (recording) emit({ t: 'request', method, url, status }); };
      return origFetch.apply(this, arguments).then((r) => { done(r.status); return r; }, (e) => { done(0); throw e; });
    };
  }
  const XHR = window.XMLHttpRequest && window.XMLHttpRequest.prototype;
  if (XHR) {
    const open = XHR.open; const send = XHR.send;
    XHR.open = function (method, url) { this.__tg = { method: String(method).toUpperCase(), url: shortUrl(url) }; return open.apply(this, arguments); };
    XHR.send = function () {
      pending++;
      this.addEventListener('loadend', () => {
        pending = Math.max(0, pending - 1); lastMutation = Date.now();
        if (recording && this.__tg) emit({ t: 'request', method: this.__tg.method, url: this.__tg.url, status: this.status });
      });
      return send.apply(this, arguments);
    };
  }
  window.addEventListener('error', (e) => { if (recording) emit({ t: 'error', message: clean(e.message || String(e.error), 300) }); });
  window.addEventListener('unhandledrejection', (e) => { if (recording) emit({ t: 'error', message: clean('Unhandled rejection: ' + (e.reason && e.reason.message ? e.reason.message : e.reason), 300) }); });

  const startObserver = () => {
    new MutationObserver(() => { lastMutation = Date.now(); if (recording) scheduleIdleSnapshot(); })
      .observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
  };
  if (document.documentElement) startObserver(); else document.addEventListener('readystatechange', startObserver, { once: true });

  let idleTimer = null;
  function scheduleIdleSnapshot() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => settle().then(() => recording && emitSnapshot('settle')), 150);
  }

  // ---- human action capture ----
  function pointerTarget(node) {
    for (let n = node; n && n.nodeType === 1; n = n.parentElement) if (els.includes(n)) return n;
    return node.closest ? node.closest(INTERACTIVE) : null;
  }

  function emitAction(type, target, extra) {
    highlight(null);
    const before = snapshot('pre');           // capture phase: app handlers have not run yet
    const el = target ? pointerTarget(target) : null;
    if (target && !el) return;                // click on something inert: not a touch point
    let elIndex = el ? els.indexOf(el) : -1;
    const desc = el ? (elIndex >= 0 ? before.elements[elIndex] : describe(el, -1)) : null;
    // Checkboxes toggle before the click event is dispatched; restore the pre-click flag.
    if (type === 'click' && desc && desc.role === 'checkbox' && el.tagName === 'INPUT') {
      if (el.checked) delete desc.checked; else desc.checked = true;
    }
    // The pre-action snapshot is usually identical to the last one sent; do not send it twice.
    const same = sigOf(before) === lastSnapshotSig;
    lastSnapshotSig = sigOf(before);
    emit({ t: 'action', seq: ++actionSeq, type, el: desc, elIndex, ...(same ? {} : { before }), ...extra });
    scheduleIdleSnapshot();
  }

  function onClick(e) {
    const t = e.target;
    if (!t || t.nodeType !== 1) return;
    const tag = t.tagName;
    if (tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'OPTION') return;
    if (tag === 'INPUT' && !['checkbox', 'radio', 'submit', 'button', 'reset', 'image'].includes((t.type || '').toLowerCase())) return;
    emitAction('click', t);
  }
  function onChange(e) {
    const t = e.target;
    if (!t || t.nodeType !== 1) return;
    if (t.tagName === 'SELECT') emitAction('change', t);
    else if (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && !['checkbox', 'radio'].includes((t.type || '').toLowerCase()))) emitAction('input', t);
  }
  function onTraverse() { emitAction('back', null, { label: 'Browser back/forward' }); }

  function start() {
    if (recording) return;
    recording = true;
    window.addEventListener('click', onClick, true);
    window.addEventListener('change', onChange, true);
    if (window.navigation && window.navigation.addEventListener) {
      window.navigation.addEventListener('navigate', (e) => { if (recording && e.navigationType === 'traverse') onTraverse(); });
    } else {
      window.addEventListener('popstate', () => recording && onTraverse());
    }
    const first = () => settle().then(() => recording && emitSnapshot('load', true));
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', first, { once: true }); else first();
  }
  function stop() {
    recording = false;
    window.removeEventListener('click', onClick, true);
    window.removeEventListener('change', onChange, true);
  }

  // ---- co-pilot overlay: outline touch points the side panel wants the tester to notice ----
  let overlay = null;
  function highlight(items) {
    if (overlay) overlay.remove();
    overlay = null;
    if (!items || !items.length) return 0;
    overlay = document.createElement('div');
    overlay.setAttribute('data-tapgraph-overlay', '');
    overlay.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647';
    let n = 0;
    for (const el of collect().found) {
      const d = describe(el, -1);
      const it = items.find((x) => x.role === d.role && x.struct === d.struct && (x.any || x.name === d.name));
      if (!it) continue;
      const r = el.getBoundingClientRect();
      const box = document.createElement('div');
      box.style.cssText = `position:fixed;left:${r.left - 3}px;top:${r.top - 3}px;width:${r.width + 6}px;height:${r.height + 6}px;border:2px solid ${it.color || '#d9480f'};border-radius:5px;box-shadow:0 0 0 3px ${it.color || '#d9480f'}33`;
      overlay.appendChild(box);
      n++;
    }
    document.documentElement.appendChild(overlay);
    window.addEventListener('scroll', () => highlight(null), { once: true, capture: true });
    return n;
  }

  // ---- replay: press one recorded touch point again, only when the tester asked for it ----
  const blur = (s) => (s || '').replace(/\d+/g, '#');
  function act(target) {
    if (!target) return false;
    const found = collect().found.filter((el) => !el.disabled);
    const d = found.map((el) => ({ el, d: describe(el, -1) }));
    const hit = d.find((x) => x.d.role === target.role && x.d.name === target.name && x.d.struct === target.struct)
      || d.find((x) => x.d.role === target.role && blur(x.d.name) === blur(target.name) && x.d.struct === target.struct)
      || d.find((x) => x.d.role === target.role && blur(x.d.name) === blur(target.name));
    if (!hit) return false;
    hit.el.scrollIntoView({ block: 'center' });
    hit.el.click();
    return true;
  }

  window.addEventListener('message', (m) => {
    if (m.source !== window || !m.data || m.data.source !== 'tapgraph-bridge') return;
    if (m.data.cmd === 'act') window.postMessage({ source: 'tapgraph-agent', reply: { id: m.data.id, ok: act(m.data.el) } }, '*');
    if (m.data.cmd === 'start') start();
    if (m.data.cmd === 'stop') stop();
    if (m.data.cmd === 'highlight') highlight(m.data.items);
  });

  window.__tapgraph = { version: 1, snapshot, settle, start, stop, highlight, act, el: (i) => els[i] || null };
  if (window.__tapgraphAutoStart) start();
})();
