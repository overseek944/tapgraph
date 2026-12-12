// @ts-check
/**
 * Snapshot -> state abstraction.
 *
 * This file is THE tuning knob of TapGraph. Too fine and every product page
 * is its own state (state explosion); too coarse and "empty cart" merges with
 * "cart with items". Rules, in order:
 *   1. route: URL path (+ hash route) with id-like segments replaced by :id
 *   2. open modal dialog name
 *   3. the SET of touchable elements, each as  role|name|flags
 *        - digits in names become '#'   ("Cart (3)" == "Cart (5)")
 *        - repeated data rows collapse  (6 product links == 1 "product link")
 * Headings are used for labels only, never for identity.
 */
import { hash } from './hash.js';

export const DEFAULT_CONFIG = {
  /** collapse a group of same-structure elements once it has this many distinct names */
  collapseThreshold: 4,
  /** 'ignore' | 'keys' | 'full' */
  query: 'ignore',
  /** regexes (strings) matched against "role|name"; matching elements are dropped */
  ignore: [],
  /** regexes matched against element struct; force-collapse / never-collapse */
  collapse: [],
  neverCollapse: [],
  /**
   * 'screen': a state is route + dialog + the touch points in the page body. What the site-wide
   *           chrome shows (header, nav, footer: "Sign out", "Cart (3)") is kept as CONTEXT of the
   *           visit, not as a separate state. Keeps the map readable.
   * 'full':   chrome is part of the identity too. The crawler always explores at this level.
   */
  granularity: 'screen',
  /**
   * Site chrome that the page does not mark up as header/nav/footer. Regexes on element structure
   * force it; otherwise the builder LEARNS it: a control seen on most routes is chrome (chromeSigs).
   */
  chrome: [],
  chromeSigs: null,
  /** sources that count as "tested" (crawl only discovers) */
  testedBy: ['manual', 'playwright'],
};

export { hash };

const ID_SEGMENT = /^(\d+|[0-9a-f]{8}-[0-9a-f-]{27}|[0-9a-f]{16,}|[A-Za-z0-9_-]{20,})$/;
const normPath = (p) => p.split('/').map((s) => (ID_SEGMENT.test(s) ? ':id' : s)).join('/') || '/';

/** @param {string} url @param {any} cfg */
export function routeOf(url, cfg = DEFAULT_CONFIG) {
  let u;
  try { u = new URL(url); } catch { return url; }
  let r = normPath(u.pathname);
  if (cfg.query === 'keys' && u.search) r += '?' + [...u.searchParams.keys()].sort().join('&');
  if (cfg.query === 'full') r += u.search;
  if (u.hash.startsWith('#/') || u.hash.startsWith('#!/')) {
    const [hp] = u.hash.replace(/^#!?/, '').split('?');
    if (hp !== '/') r = (r === '/' ? '' : r) + '#' + normPath(hp);
  }
  return r;
}

/** method + normalized path, used to describe what an action did behind the scenes */
export function requestSig(method, url, baseUrl) {
  try {
    const u = new URL(url, baseUrl);
    const sameOrigin = baseUrl && new URL(baseUrl).origin === u.origin;
    return `${method} ${sameOrigin ? '' : u.host}${normPath(u.pathname)}`;
  } catch { return `${method} ${url}`; }
}

// Numbers become '#', except zero: "Cart (0)" and "Cart (3)" are different situations
// (empty vs not), "Cart (3)" and "Cart (5)" are the same one.
/** identity of one control across pages, used to learn which controls are site chrome */
// Role + name, not structure: a sidebar that can be pinned or floating changes its markup but not what it is.
export const chromeSig = (e) => (normName(e.name) ? `${e.role}|${normName(e.name)}` : `${e.role}||${e.struct}`);

/**
 * Many apps build their sidebar and top bar from plain divs. A control that shows up on most
 * of the app's routes is site chrome whatever its markup says.
 * @param {any[]} snapshots @returns {string[]}
 */
export function learnChrome(snapshots, cfg = DEFAULT_CONFIG) {
  const routesOf = new Map(); const routes = new Set();
  for (const snap of snapshots) {
    if (snap.dialog) continue;
    const r = routeOf(snap.url, cfg); routes.add(r);
    for (const e of snap.elements || []) { const k = chromeSig(e); if (!routesOf.has(k)) routesOf.set(k, new Set()); routesOf.get(k).add(r); }
  }
  if (routes.size < 3) return [];
  return [...routesOf].filter(([, rs]) => rs.size >= Math.max(3, Math.ceil(routes.size * 0.6))).map(([k]) => k).sort();
}

export const normName = (s) => (s || '').replace(/\d+([.,]\d+)*/g, (m) => (/^[0.,]+$/.test(m) ? '0' : '#')).replace(/\s+/g, ' ').trim().slice(0, 60);

const flagsOf = (e) => (e.disabled ? '|disabled' : '') + (e.checked ? '|checked' : '') + (e.expanded ? '|expanded' : '') + (e.current ? '|current' : '');
const matches = (list, s) => list.some((re) => new RegExp(re, 'i').test(s));

/**
 * Decide which element groups are "repeated data" and get one shared key.
 * @returns {Map<string,{names:Set<string>}>} collapsed groups by groupId
 */
function collapsedGroups(elements, cfg) {
  const groups = new Map();
  for (const e of elements) {
    const gid = e.role + '§' + e.struct;
    if (!groups.has(gid)) groups.set(gid, { names: new Set(), region: e.region, struct: e.struct });
    groups.get(gid).names.add(normName(e.name));
  }
  const out = new Map();
  for (const [gid, g] of groups) {
    if (matches(cfg.neverCollapse, g.struct)) continue;
    const forced = matches(cfg.collapse, g.struct);
    if (forced || (g.region === 'main' && g.names.size >= cfg.collapseThreshold)) out.set(gid, g);
  }
  return out;
}

/**
 * @param {any} snap snapshot from the page agent
 * @param {any} [cfg]
 * @returns {{id:string, fullId:string, screenId:string, context:{id:string,keys:string[]}, route:string, label:string, dialog:string|null, keys:string[],
 *            actions:Array<{key:string,label:string,role:string,elIndex:number,selector:string,external?:boolean,region:string,count:number}>,
 *            keyOf:(elIndex:number, el?:any)=>string}}
 */
export function stateOf(snap, cfg = DEFAULT_CONFIG) {
  const route = routeOf(snap.url, cfg);
  const learned = cfg.chromeSigs ? (cfg.chromeSigs instanceof Set ? cfg.chromeSigs : (cfg.chromeSigs = new Set(cfg.chromeSigs))) : null;
  const elements = (snap.elements || []).filter((e) => !matches(cfg.ignore, `${e.role}|${e.name}`))
    .map((e) => (e.region !== 'chrome' && ((learned && learned.has(chromeSig(e))) || (cfg.chrome && cfg.chrome.length && matches(cfg.chrome, e.struct))) ? { ...e, region: 'chrome' } : e));
  const collapsed = collapsedGroups(elements, cfg);

  // Two different controls can share role+name (a "Sign in" button in the header and one
  // in the form). The first structure seen keeps the plain key; later ones get ~2, ~3.
  const structsByKey = new Map();
  const baseKey = (e) => {
    const gid = e.role + '§' + e.struct;
    if (collapsed.has(gid)) return `${e.role}|*${e.struct.split('>').slice(-2).join('>')}`;
    const n = normName(e.name);
    const k = `${e.role}|${n || '@' + (e.testid || e.struct.split('>').pop())}`;
    const structs = structsByKey.get(k) || structsByKey.set(k, []).get(k);
    if (!structs.includes(e.struct)) structs.push(e.struct);
    const idx = structs.indexOf(e.struct);
    return idx ? `${k}~${idx + 1}` : k;
  };
  for (const e of elements) baseKey(e); // fix numbering in DOM order before anything else asks
  const labelOf = (e) => {
    const g = collapsed.get(e.role + '§' + e.struct);
    const n = normName(e.name) || e.testid || e.role;
    return g ? `${n} (any of ${g.names.size})` : n;
  };

  const keys = new Set();
  const ctxKeys = new Set();
  /** @type {Map<string, any>} */
  const actions = new Map();
  for (const e of elements) {
    const k = baseKey(e);
    (e.region === 'chrome' ? ctxKeys : keys).add(k + flagsOf(e));
    if (e.disabled || e.covered) continue; // visible but not usable right now
    const a = actions.get(k);
    if (a) a.count++;
    else actions.set(k, { key: k, label: labelOf(e), role: e.role, elIndex: e.i, selector: e.selector, external: !!e.external || !!e.newTab, region: e.region, count: 1 });
  }
  const main = [...keys].sort();
  const ctx = [...ctxKeys].sort();
  const screenId = 's_' + hash([route, snap.dialog || '', ...main].join('\n'));
  const fullId = 's_' + hash([route, snap.dialog || '', ...main, '--', ...ctx].join('\n'));
  const full = cfg.granularity === 'full';
  const id = full ? fullId : screenId;
  const sorted = full ? [...main, ...ctx].sort() : main;
  // Name of the screen, best signal first: its h1; the highlighted item of the site menu
  // ("Budget" is current); the route; the page title (often just the product name).
  const h1 = snap.hasH1 === false ? null : (snap.headings || [])[0];
  const current = elements.find((e) => e.current && e.region === 'chrome' && e.name);
  const pretty = route.replace(/^#?\//, '').replace(/\/:id/g, '').replace(/[-_/]+/g, ' ').trim();
  // "All accounts 1,204.50" is a fine menu item and a poor screen name: drop the figures
  const currentName = current ? normName(current.name).replace(/(\s+[#0][#0.,*\s]*)+$/, '').trim() : '';
  let label = route.includes(':id') && !currentName ? route : (h1 || currentName || (pretty ? pretty[0].toUpperCase() + pretty.slice(1) : '') || snap.title || route);
  if (snap.dialog) label += ' › ' + snap.dialog;

  return {
    id, fullId, screenId, route, label, dialog: snap.dialog || null, vw: snap.vw || null, keys: sorted, actions: [...actions.values()],
    context: { id: hash(ctx.join('\n')), keys: ctx },
    keyOf: (elIndex, el) => {
      const e = elements.find((x) => x.i === elIndex) || el;
      return e ? baseKey(e) : 'unknown|?';
    },
  };
}
