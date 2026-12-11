// @ts-check
/**
 * `tapgraph code-scan`: the deterministic first step of codebase setup.
 *
 * It does NOT understand the app. It makes the long agent job tractable and resumable:
 *   - inventory: size, languages, frameworks, every route-looking and endpoint-looking line
 *   - units: the codebase cut into pieces small enough for an agent to read completely
 *   - queue: one entry per unit with a status, so the job can stop and resume for hours or days
 * The agent then works through the queue following agent/SETUP.md.
 */
import { readdirSync, readFileSync, statSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, relative, extname, sep } from 'node:path';
import { hash } from '../core/hash.js';

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', '.nuxt', '.svelte-kit', 'coverage', 'vendor', 'target', '__pycache__', '.venv', 'venv', '.tapgraph', '.idea', '.vscode', 'tmp', 'logs', 'public/build']);
// Tests are not app code, but they describe journeys; they are listed for the cross-cutting pass, not read unit by unit.
const TEST_DIRS = new Set(['__tests__', '__mocks__', '__checks__', 'tests', 'test', 'e2e', 'playwright', 'cypress', 'spec', 'specs', 'fixtures', '.storybook', 'storybook', 'stories', 'mocks']);
// Generated icon components are thousands of lines of SVG path data with no behaviour.
const ASSET_DIRS = new Set(['icons', 'icon', 'svg', 'svgs', 'illustrations', 'assets', 'locales', 'locale', 'i18n', 'translations']);
const TEST_FILE = /\.(test|spec|e2e|stories|check|mock)\.[a-z]+$|\.d\.ts$|\.min\./;
const UI_EXT = new Set(['.jsx', '.tsx', '.vue', '.svelte', '.html', '.erb', '.blade.php', '.dart', '.swift']);
const SERVER_FILE = /controller|\.module\.|\.service\.|\.resolver\.|(^|[\\/])(api|server|backend|trpc|prisma|migrations?)([\\/]|$)/i;
const CODE = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.vue', '.svelte', '.py', '.rb', '.php', '.java', '.kt', '.go', '.cs', '.html', '.erb', '.blade.php', '.dart', '.swift']);
const FRAMEWORKS = { next: 'Next.js', 'react-router': 'React Router', 'react-router-dom': 'React Router', '@remix-run/react': 'Remix', 'vue-router': 'Vue Router', nuxt: 'Nuxt', '@angular/router': 'Angular', '@sveltejs/kit': 'SvelteKit', 'expo-router': 'Expo Router', '@react-navigation/native': 'React Navigation', '@tanstack/react-router': 'TanStack Router', express: 'Express', fastify: 'Fastify', '@nestjs/core': 'NestJS', redux: 'Redux', '@reduxjs/toolkit': 'Redux Toolkit', zustand: 'Zustand', pinia: 'Pinia', vuex: 'Vuex', mobx: 'MobX', '@tanstack/react-query': 'TanStack Query', swr: 'SWR' };

const ROUTE_PATTERNS = [
  { kind: 'route', re: /<Route\b[^>]*?\bpath\s*=\s*\{?\s*["'`]([^"'`]*)["'`]/g },
  { kind: 'route', re: /\bpath\s*:\s*["'`]([^"'`]*)["'`]/g },
  { kind: 'route', re: /\b(?:re_)?path\(\s*r?["']([^"']*)["']/g },                                  // Django
  { kind: 'route', re: /^\s*(?:get|post|put|patch|delete|resources?|root)\s+["':]([\w/:#.-]+)/gm }, // Rails
  { kind: 'route', re: /Route::(?:get|post|put|patch|delete|view|resource)\(\s*["']([^"']*)["']/g }, // Laravel
  { kind: 'endpoint', re: /\b(?:app|router|api|server)\.(?:get|post|put|patch|delete)\(\s*["'`]([^"'`]+)["'`]/g },
  { kind: 'endpoint', re: /@(?:Get|Post|Put|Patch|Delete|Request)Mapping\(\s*(?:value\s*=\s*)?["']([^"']+)["']/g },
  { kind: 'endpoint', re: /@(?:Controller|Get|Post|Put|Patch|Delete)\(\s*(?:\{\s*path\s*:\s*)?["'`]([^"'`]+)["'`]/g },          // NestJS
  { kind: 'endpoint', re: /@(?:app|bp|blueprint|router)\.(?:route|get|post|put|delete)\(\s*["']([^"']+)["']/g },
  { kind: 'call', re: /\bfetch\(\s*["'`]([^"'`]+)["'`]/g },
  { kind: 'call', re: /\baxios\.(?:get|post|put|patch|delete)\(\s*["'`]([^"'`]+)["'`]/g },
];

/** Routes that come from the file system layout (Next, Nuxt, SvelteKit, Remix). */
function fileRoute(rel) {
  const p = rel.split(sep).join('/');
  let m;
  if ((m = p.match(/(?:^|\/)app\/(.*?)\/?page\.(?:tsx|jsx|ts|js)$/))) return '/' + m[1].split('/').filter((s) => s && !/^\(.*\)$/.test(s) && !s.startsWith('@')).join('/');
  if ((m = p.match(/(?:^|\/)pages\/(?!api\/)(.*)\.(?:tsx|jsx|ts|js|vue)$/)) && !/^_/.test(m[1].split('/').pop())) return '/' + m[1].replace(/(^|\/)index$/, '');
  if ((m = p.match(/(?:^|\/)src\/routes\/(.*?)\/?\+page\.svelte$/))) return '/' + m[1];
  if ((m = p.match(/(?:^|\/)app\/routes\/(.+)\.(?:tsx|jsx)$/))) return '/' + m[1].replace(/\./g, '/').replace(/\$/g, ':').replace(/(^|\/)_index$/, '');
  return null;
}

/** @param {string} root @param {{maxUnitLoc?:number}} [opts] */
export function scan(root, opts = {}) {
  const maxUnitLoc = opts.maxUnitLoc ?? 4000;
  /** @type {Array<{rel:string, loc:number, ext:string}>} */ const files = [];
  const routes = []; const frameworks = new Set();
  const tests = []; const dataFiles = [];
  const byExt = {};

  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      let st;
      try { st = statSync(full); } catch { continue; }
      const rel = relative(root, full);
      if (st.isDirectory()) {
        if (SKIP_DIRS.has(name) || name.startsWith('.')) continue;
        if (TEST_DIRS.has(name)) { tests.push(rel + sep); continue; }
        if (ASSET_DIRS.has(name)) { dataFiles.push({ rel: rel + sep, loc: 0 }); continue; }
        walk(full); continue;
      }
      if (name === 'package.json') {
        try { const pkg = JSON.parse(readFileSync(full, 'utf8')); for (const d of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })) if (FRAMEWORKS[d]) frameworks.add(FRAMEWORKS[d]); } catch { /* ignore */ }
      }
      if (name === 'manage.py') frameworks.add('Django');
      if (rel === join('config', 'routes.rb')) frameworks.add('Rails');
      if (name === 'artisan') frameworks.add('Laravel');
      const ext = extname(name);
      if (!CODE.has(ext) || st.size > 1_500_000) continue;
      if (TEST_FILE.test(name)) { if (!/\.d\.ts$|\.min\./.test(name)) tests.push(rel); continue; }
      const text = readFileSync(full, 'utf8');
      const lines = text.split('\n').filter((l) => l.trim());
      const loc = lines.length;
      // big files that are mostly literals (word lists, fixtures, generated tables) are data, not behaviour
      if (loc > 800 && lines.filter((l) => /^\s*(["'`][^"'`]*["'`]|[\w$"'-]+\s*:\s*(["'`][^"'`]*["'`]|[\d.]+|true|false|null))\s*,?\s*$/.test(l)).length / loc > 0.7) { dataFiles.push({ rel, loc }); continue; }
      files.push({ rel, loc, ext, sum: hash(text) });
      byExt[ext] = (byExt[ext] || 0) + loc;
      const fr = fileRoute(rel);
      if (fr !== null) routes.push({ kind: 'route', route: fr || '/', file: rel, line: 1, via: 'file layout' });
      for (const { kind, re } of ROUTE_PATTERNS) {
        re.lastIndex = 0;
        let m;
        while ((m = re.exec(text))) {
          if (kind === 'route' && (!/^[/#:*\w[\]{}().-]*$/.test(m[1]) || /\.[a-z0-9]{2,5}$/i.test(m[1]))) continue; // not a URL shape, or a file name
          // a "path:" inside server code is an endpoint, not a screen
          routes.push({ kind: kind === 'route' && SERVER_FILE.test(rel) ? 'endpoint' : kind, route: m[1], file: rel, line: text.slice(0, m.index).split('\n').length });
        }
      }
    }
  };
  walk(root);

  // Cut into units an agent can read whole. Big directories are split by subdirectory; small
  // sibling directories are packed together so a tree of tiny folders does not become 300 units.
  const units = [];
  const sum = (list) => list.reduce((a, f) => a + f.loc, 0);
  const slice = (path, list, label) => {
    const sorted = [...list].sort((a, b) => a.rel.localeCompare(b.rel));
    const split = sum(sorted) > maxUnitLoc;
    let part = []; let n = 0;
    const push = () => { if (part.length) units.push({ path: path || '.', label, part: split ? ++n : 0, files: part.map((f) => f.rel), sums: part.map((f) => f.sum), loc: sum(part) }); part = []; };
    for (const f of sorted) { if (part.length && sum(part) + f.loc > maxUnitLoc) push(); part.push(f); }
    push();
  };
  const cut = (prefix, list) => {
    const rest = (f) => (prefix ? f.rel.slice(prefix.length + 1) : f.rel);
    const direct = list.filter((f) => !rest(f).includes(sep));
    const nested = list.filter((f) => rest(f).includes(sep));
    if (sum(list) <= maxUnitLoc || !nested.length) return slice(prefix, list);
    if (direct.length) slice(prefix, direct, '(files directly here)');
    const groups = new Map();
    for (const f of nested) { const head = rest(f).split(sep)[0]; groups.set(head, [...(groups.get(head) || []), f]); }
    let bin = []; let heads = [];
    const flush = () => { if (bin.length) slice(prefix, bin, heads.join(', ')); bin = []; heads = []; };
    for (const [head, sub] of [...groups].sort((a, b) => a[0].localeCompare(b[0]))) {
      if (sum(sub) > maxUnitLoc) { flush(); cut(prefix ? prefix + sep + head : head, sub); continue; }
      if (sum(bin) + sum(sub) > maxUnitLoc) flush();
      bin.push(...sub); heads.push(head);
    }
    flush();
  };
  cut('', files);

  // Merge runs of tiny neighbours in the same area, so nobody spends a pass on 40 lines.
  const area = (u) => u.path.split(sep).slice(0, 3).join(sep);
  for (let i = units.length - 1; i > 0; i--) {
    const a = units[i - 1]; const b = units[i];
    if ((a.loc < 600 || b.loc < 600) && a.loc + b.loc <= maxUnitLoc && area(a) === area(b)) {
      a.files.push(...b.files); a.sums.push(...b.sums); a.loc += b.loc; a.part = 0;
      a.label = [a.label, b.path !== a.path ? b.path.slice(area(a).length + 1) || b.label : b.label].filter(Boolean).join(', ').slice(0, 200);
      units.splice(i, 1);
    }
  }
  // What kind of reading each unit needs, and the order to do them in: screens first.
  const routeFiles = new Set(routes.filter((r) => r.kind === 'route').map((r) => r.file));
  for (const u of units) {
    const ui = u.files.filter((f) => UI_EXT.has(extname(f))).length;
    const server = u.files.filter((f) => SERVER_FILE.test(f)).length;
    u.kind = u.files.some((f) => routeFiles.has(f)) ? 'screens' : ui / u.files.length >= 0.3 ? 'ui' : server / u.files.length >= 0.5 ? 'server' : 'logic';
  }
  const order = { screens: 0, ui: 1, logic: 2, server: 3 };
  units.sort((a, b) => order[a.kind] - order[b.kind]);
  // Ids depend on where a unit is, never on its position in the list, so a re-scan after code
  // changes keeps ids (and the part files named after them) stable. `hash` tells whether it changed.
  const seenIds = new Set();
  units.forEach((u) => {
    const slug = (u.path === '.' ? 'root' : u.path.split(sep).join('_')).replace(/[^\w.-]/g, '_').slice(-40);
    let id = slug + '-' + hash(u.path + '|' + u.files[0]).slice(0, 5);
    while (seenIds.has(id)) id += 'x';
    seenIds.add(id);
    u.id = id;
    u.hash = hash([...u.sums].sort().join(''));
    delete u.sums;
    u.routes = routes.filter((r) => r.kind === 'route' && u.files.includes(r.file)).length;
  });

  // One agreed screen id per route, so that units read hours apart (the route file here, the view
  // component there) attach their findings to the same screen.
  const taken = new Map();
  for (const r of routes) {
    if (r.kind !== 'route') continue;
    const shape = r.route.replace(/\[\[?\.{0,3}([^\]]+)\]\]?|[:{$]([\w-]+)\}?/g, (_m, a, b) => a || b).replace(/[^\w]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'home';
    const owner = taken.get(shape);
    if (owner === undefined || owner === r.route) { taken.set(shape, r.route); r.screenId = shape; continue; }
    let n = 2; while (taken.has(`${shape}-${n}`) && taken.get(`${shape}-${n}`) !== r.route) n++;
    taken.set(`${shape}-${n}`, r.route); r.screenId = `${shape}-${n}`;
  }
  const totalLoc = files.reduce((a, f) => a + f.loc, 0);
  return {
    version: 1, root, scannedAt: new Date().toISOString(),
    totals: { files: files.length, loc: totalLoc, byExt, units: units.length, unitsByKind: units.reduce((a, u) => ({ ...a, [u.kind]: (a[u.kind] || 0) + 1 }), {}) },
    tests, dataFiles,
    frameworks: [...frameworks].sort(),
    routes: routes.filter((r) => r.kind === 'route'),
    endpoints: routes.filter((r) => r.kind === 'endpoint'),
    calls: routes.filter((r) => r.kind === 'call'),
    units,
  };
}

/** Write inventory + queue under <root>/.tapgraph/setup. Keeps the status of units already done unless reset. */
export function writeSetup(root, inv, { reset = false } = {}) {
  const dir = join(root, '.tapgraph', 'setup');
  mkdirSync(join(dir, 'parts'), { recursive: true });
  const qFile = join(dir, 'queue.json');
  const old = !reset && existsSync(qFile) ? JSON.parse(readFileSync(qFile, 'utf8')) : { units: [] };
  const queue = {
    version: 1,
    // a unit stays done only if its content is byte-for-byte what was read
    units: inv.units.map((u) => ({ id: u.id, kind: u.kind, path: u.path, loc: u.loc, files: u.files.length, routes: u.routes, hash: u.hash, status: old.units.find((o) => o.id === u.id && o.hash === u.hash)?.status || 'pending' })),
    cross: Array.isArray(old.cross) ? old.cross : undefined,
  };
  writeFileSync(join(dir, 'inventory.json'), JSON.stringify(inv, null, 1));
  writeFileSync(qFile, JSON.stringify(queue, null, 1));
  return { dir, queue };
}
