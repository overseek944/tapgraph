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

const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', '.nuxt', '.svelte-kit', 'coverage', 'vendor', 'target', '__pycache__', '.venv', 'venv', '.tapgraph', '.idea', '.vscode', 'tmp', 'logs', 'public/build']);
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
  const byExt = {};

  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      let st;
      try { st = statSync(full); } catch { continue; }
      if (st.isDirectory()) { if (!SKIP_DIRS.has(name) && !name.startsWith('.')) walk(full); continue; }
      const rel = relative(root, full);
      if (name === 'package.json') {
        try { const pkg = JSON.parse(readFileSync(full, 'utf8')); for (const d of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })) if (FRAMEWORKS[d]) frameworks.add(FRAMEWORKS[d]); } catch { /* ignore */ }
      }
      if (name === 'manage.py') frameworks.add('Django');
      if (rel === join('config', 'routes.rb')) frameworks.add('Rails');
      if (name === 'artisan') frameworks.add('Laravel');
      const ext = extname(name);
      if (!CODE.has(ext) || /\.min\.|\.d\.ts$|\.test\.|\.spec\.|\.stories\./.test(name) || st.size > 1_500_000) continue;
      const text = readFileSync(full, 'utf8');
      const loc = text.split('\n').filter((l) => l.trim()).length;
      files.push({ rel, loc, ext });
      byExt[ext] = (byExt[ext] || 0) + loc;
      const fr = fileRoute(rel);
      if (fr !== null) routes.push({ kind: 'route', route: fr || '/', file: rel, line: 1, via: 'file layout' });
      for (const { kind, re } of ROUTE_PATTERNS) {
        re.lastIndex = 0;
        let m;
        while ((m = re.exec(text))) {
          if (kind === 'route' && !/^[/#:*\w[\]{}().-]*$/.test(m[1])) continue;
          routes.push({ kind, route: m[1], file: rel, line: text.slice(0, m.index).split('\n').length });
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
    const push = () => { if (part.length) units.push({ path: path || '.', label, part: split ? ++n : 0, files: part.map((f) => f.rel), loc: sum(part) }); part = []; };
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
  units.forEach((u, i) => {
    u.id = String(i + 1).padStart(3, '0') + '-' + (u.path === '.' ? 'root' : u.path.split(sep).join('_')).replace(/[^\w.-]/g, '_').slice(-40);
    u.routes = routes.filter((r) => r.kind === 'route' && u.files.includes(r.file)).length;
  });

  const totalLoc = files.reduce((a, f) => a + f.loc, 0);
  return {
    version: 1, root, scannedAt: new Date().toISOString(),
    totals: { files: files.length, loc: totalLoc, byExt, units: units.length },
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
    units: inv.units.map((u) => ({ id: u.id, path: u.path, loc: u.loc, files: u.files.length, routes: u.routes, status: old.units.find((o) => o.id === u.id && o.loc === u.loc)?.status || 'pending' })),
    cross: old.cross || 'pending',
  };
  writeFileSync(join(dir, 'inventory.json'), JSON.stringify(inv, null, 1));
  writeFileSync(qFile, JSON.stringify(queue, null, 1));
  return { dir, queue };
}
