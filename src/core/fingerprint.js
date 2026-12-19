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
  /** controls whose whole name is a figure count as data: one touch point per kind, and never a new state */
  numbersAreData: true,
  chromeSigs: null,
  /** learned like chromeSigs: controls that come and go on the same address (banners, mode toggles, open menus) */
  floatSigs: null,
  /** sources that count as "tested" (crawl only discovers) */
  testedBy: ['manual', 'playwright'],
};

export { hash };

const ID_SEGMENT = /^(\d+|[0-9a-f]{8}-[0-9a-f-]{27}|[0-9a-f]{16,}|[A-Za-z0-9_-]{20,})$/;
// A long page name made of plain words (/authorization-attention, /services-and-categories) is a page, not an id:
// treating every 20+ character segment as an id merged a real app's distinct pages into one /admin/:id.
const WORDS = /^[a-z]+(?:[-_][a-z]+)+$/;
const normPath = (p) => p.split('/').map((s) => (ID_SEGMENT.test(s) && !WORDS.test(s) ? ':id' : s)).join('/') || '/';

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
// Figures are left out: "All accounts 1,204.50" and "All accounts 0.00" are the same menu item.
export const chromeSig = (e) => {
  const words = normName(e.name).replace(/[^\p{L}]+/gu, ' ').trim();
  return words ? `${e.role}|${words}` : `${e.role}||${e.struct}`;
};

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

/**
 * Controls that come and go on the same address, on several addresses: a welcome banner until it is
 * dismissed, "Disable privacy mode" while the mode is on, the items of a menu that happens to be open.
 * They say something about the session, not about which screen this is. Each one doubles the number of
 * states if it is part of a screen's identity, so they are kept as context, like site chrome.
 * @param {any[]} snapshots @param {string[]} chrome sigs already known as chrome @returns {string[]}
 */
/**
 * Dialogs whose title is data: the same controls on the same address under three or more different titles.
 * Two confirm dialogs that happen to share their buttons stay two dialogs.
 * @param {any[]} snapshots @returns {string[]} body ids
 */
export function learnDataDialogs(snapshots, cfg = DEFAULT_CONFIG) {
  const titles = new Map();
  for (const snap of snapshots) {
    if (!snap.dialog) continue;
    const b = /** @type {any} */ (stateOf(snap, { ...cfg, dataDialogs: [] })).bodyId;
    (titles.get(b) || titles.set(b, new Set()).get(b)).add(snap.dialog);
  }
  return [...titles].filter(([, t]) => t.size >= 3).map(([b]) => b).sort();
}

export function learnFloating(snapshots, cfg = DEFAULT_CONFIG, chrome = []) {
  const known = new Set(chrome);
  const perRoute = new Map(); // route -> { n, seen: Map<sig, count> }
  for (const snap of snapshots) {
    if (snap.dialog) continue;
    const r = routeOf(snap.url, cfg);
    const g = perRoute.get(r) || perRoute.set(r, { n: 0, seen: new Map() }).get(r);
    g.n++;
    for (const k of new Set((snap.elements || []).map(chromeSig))) g.seen.set(k, (g.seen.get(k) || 0) + 1);
  }
  if (perRoute.size < 3) return [];
  const flicker = new Map();
  for (const g of perRoute.values()) {
    if (g.n < 3) continue;
    for (const [k, c] of g.seen) if (c < g.n && !known.has(k)) flicker.set(k, (flicker.get(k) || 0) + 1);
  }
  const need = Math.max(3, Math.ceil(perRoute.size * 0.15));
  return [...flicker].filter(([, n]) => n >= need).map(([k]) => k).sort();
}

export const normName = (s) => (s || '').replace(/\d+([.,]\d+)*/g, (m) => (/^[0.,]+$/.test(m) ? '0' : '#')).replace(/\s+/g, ' ').trim().slice(0, 60);

const numeric = (n) => !!n && !/\p{L}/u.test(n);
/** the last three tags of an element's structure, without classes or ids (styling classes follow the data) */
const tagsOf = (struct) => String(struct || '').split('>').slice(-3).map((p) => p.replace(/[.#[].*$/, '')).join('>');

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
  const floating = cfg.floatSigs ? (cfg.floatSigs instanceof Set ? cfg.floatSigs : (cfg.floatSigs = new Set(cfg.floatSigs))) : null;

  // Two different controls can share role+name (a "Sign in" button in the header and one
  // in the form). The first structure seen keeps the plain key; later ones get ~2, ~3.
  const structsByKey = new Map();
  const baseKey = (e) => {
    const gid = e.role + '§' + e.struct;
    if (collapsed.has(gid)) return `${e.role}|*${e.struct.split('>').slice(-2).join('>')}`;
    const n = normName(e.name);
    // A control whose whole name is a figure (a cell in a table of amounts, a page number) is data.
    // How many there are, which are zero or negative, and the styling class a negative one gets must not
    // make a new screen: on a real budget app that alone turned 30 screens into 300.
    if (cfg.numbersAreData !== false && numeric(n)) return `${e.role}|#@${tagsOf(e.struct)}`;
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
    (e.region === 'chrome' || (floating && floating.has(chromeSig(e))) ? ctxKeys : keys).add(k + flagsOf(e));
    if (e.disabled || e.covered) continue; // visible but not usable right now
    const a = actions.get(k);
    if (a) a.count++;
    else actions.set(k, { key: k, label: labelOf(e), role: e.role, elIndex: e.i, selector: e.selector, external: !!e.external || !!e.newTab, region: e.region, count: 1 });
  }
  // several figures of one kind: offered once, like any other repeated row
  for (const a of actions.values()) if (a.key.includes('|#@') && a.count > 1) a.label = `${a.label} (any of ${a.count})`;
  const main = [...keys].sort();
  const ctx = [...ctxKeys].sort();
  // A dialog is told apart by its title, unless the title is data: the same sheet opened for "Food", "Rent" and
  // forty other categories is one dialog (learned from the traces: same controls, three or more titles).
  const bodyId = 'b_' + hash([route, ...main].join('\n'));
  const title = snap.dialog && (cfg.dataDialogs || []).includes(bodyId) ? '*' : snap.dialog || '';
  const screenId = 's_' + hash([route, title, ...main].join('\n'));
  const fullId = 's_' + hash([route, title, ...main, '--', ...ctx].join('\n'));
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
    id, fullId, screenId, bodyId, route, label, dialog: snap.dialog || null, vw: snap.vw || null, keys: sorted, actions: [...actions.values()],
    context: { id: hash(ctx.join('\n')), keys: ctx },
    keyOf: (elIndex, el) => {
      const e = elements.find((x) => x.i === elIndex) || el;
      return e ? baseKey(e) : 'unknown|?';
    },
  };
}
