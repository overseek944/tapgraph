#!/usr/bin/env node
// @ts-check
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { buildGraph } from '../src/core/graph.js';
import { analyze } from '../src/core/coverage.js';
import { suggest } from '../src/core/paths.js';
import { diffGraphs, diffMarkdown } from '../src/core/diff.js';
import { chartersMarkdown, summaryText } from '../src/core/report.js';
import { buildViewer } from '../src/viewer/build.js';

const HELP = `tapgraph — map an app's UI flows from the outside and show QA what is untested

  tapgraph crawl <url> [-o traces/crawl.json] [--max-actions 150] [--no-pairs] [--no-back] [--headed]
                 [--storage-state state.json] [--setup setup.mjs] [--reset-url URL] [--role admin]
      Explore the running app in a real browser and write a trace. Start signed in with a saved
      login (--storage-state), a login script (--setup), and a clean backend per session (--reset-url).
  tapgraph login <url> [-o state.json]
      Opens a browser window; sign in by hand, close the window, and the login is saved for crawls.
  tapgraph build <trace.json...> [-o graph.json]
      Merge traces (crawl, manual recordings, Playwright runs) into one graph.
  tapgraph report <graph.json>
      Coverage numbers and findings.
  tapgraph suggest <graph.json> [-n 8] [--max-steps 12] [-o charters.md]
      Test charters for manual QA: shortest walks through untested actions and sequences.
  tapgraph view <graph.json> [-o report.html] [--title "My app"] [--offline] [--model expected-model.json]
      Self-contained interactive HTML map. --offline inlines the graph library (no CDN needed).
  tapgraph diff <base-graph.json> <head-graph.json> [-o diff.md]
      Flow changes between two builds.

  Live co-pilot (see docs/COPILOT.md)
  tapgraph serve [--map graph.json] [--model expected-model.json] [--traces traces/] [--port 7717]
      Local hub: the Chrome side panel streams the tester's session here, an AI agent follows it.
  tapgraph mcp [--server http://127.0.0.1:7717]
      MCP server (stdio) for Claude Code or any MCP client: live, wait_for_activity, history, gaps, hint.

  Codebase setup (see agent/SETUP.md)
  tapgraph code-scan <repo-dir> [--max-unit-loc 4000] [--reset]
      Inventory the codebase and cut it into units an agent can read; writes <repo>/.tapgraph/setup/.
  tapgraph setup status|next|done <unit-id>|screens [filter] [--dir <repo-dir>]
      Work queue for the setup agent. Resumable: stop and continue any time.
  tapgraph model merge <part.json...> -o expected-model.json
  tapgraph model check <expected-model.json>
  tapgraph gaps <graph.json> --model expected-model.json [-o gaps.md]
      What the code says exists vs what testers have covered.

  Common: --config tapgraph.config.json   (state rules, input values, deny list; see docs/CONFIG.md)
          --tested-by manual,playwright   (which trace sources count as tested)`;

function parse(argv) {
  const pos = []; const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--no-')) flags[a.slice(5)] = false;
    else if (a.startsWith('-')) {
      const k = a.replace(/^-+/, '');
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('-') || ['headed', 'offline', 'reset'].includes(k)) flags[k] = true; else { flags[k] = next; i++; }
    } else pos.push(a);
  }
  return { pos, flags };
}
const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'));
const write = (f, s) => { mkdirSync(dirname(f) || '.', { recursive: true }); writeFileSync(f, s); console.error('wrote ' + f); };

const [cmd, ...rest] = process.argv.slice(2);
const { pos, flags } = parse(rest);
const cfgFile = flags.config || (existsSync('tapgraph.config.json') ? 'tapgraph.config.json' : null);
const config = cfgFile ? readJson(cfgFile) : {};
const testedBy = flags['tested-by'] ? String(flags['tested-by']).split(',') : config.testedBy;

try {
  if (cmd === 'crawl') {
    if (!pos[0]) throw new Error('crawl needs a URL');
    const { explore } = await import('../src/crawler/explore.js');
    const trace = await explore({
      url: pos[0], maxActions: Number(flags['max-actions'] || 150), pairs: flags.pairs !== false, back: flags.back !== false,
      headless: !flags.headed, config, inputs: config.inputs || {}, deny: config.deny, log: (s) => console.error(s),
      storageState: flags['storage-state'] || config.storageState, setup: flags.setup || config.setup, resetUrl: flags['reset-url'] || config.resetUrl, role: flags.role,
    });
    write(flags.o || 'traces/crawl.json', JSON.stringify(trace));
  } else if (cmd === 'login') {
    if (!pos[0]) throw new Error('login needs a URL');
    const { saveLogin } = await import('../src/crawler/login.js');
    const out = flags.o || 'state.json';
    console.error('A browser window is opening. Sign in, then close the window.');
    await saveLogin({ url: pos[0], out });
    console.error(`saved ${out}. Keep it out of git: it holds your session. Use it with: tapgraph crawl <url> --storage-state ${out}`);
  } else if (cmd === 'build') {
    if (!pos.length) throw new Error('build needs at least one trace file');
    const g = buildGraph(pos.map(readJson), config);
    write(flags.o || 'graph.json', JSON.stringify(g));
    console.log(summaryText(g, analyze(g, { testedBy })));
  } else if (cmd === 'report') {
    const g = readJson(pos[0]);
    console.log(summaryText(g, analyze(g, { testedBy })));
  } else if (cmd === 'suggest') {
    const g = readJson(pos[0]);
    const md = chartersMarkdown(g, suggest(g, analyze(g, { testedBy }), { max: Number(flags.n || 8), maxSteps: Number(flags['max-steps'] || 12) }));
    if (flags.o) write(flags.o, md); else console.log(md);
  } else if (cmd === 'view') {
    const g = readJson(pos[0]);
    const a = analyze(g, { testedBy });
    const { compareExpected } = await import('../src/core/expected.js');
    const expected = flags.model ? compareExpected([g], readJson(flags.model), { testedBy }) : null;
    write(flags.o || 'report.html', buildViewer({ graph: g, analysis: a, charters: suggest(g, a), title: flags.title === true ? '' : flags.title || '', offline: !!flags.offline, expected }));
  } else if (cmd === 'diff') {
    const md = diffMarkdown(diffGraphs(readJson(pos[0]), readJson(pos[1])));
    if (flags.o) write(flags.o, md); else console.log(md);
  } else if (cmd === 'serve') {
    const { startServer } = await import('../src/server/serve.js');
    const hub = await startServer({
      port: Number(flags.port || 7717), map: flags.map ? readJson(flags.map) : null, model: flags.model ? readJson(flags.model) : null,
      tracesDir: flags.traces || 'traces', log: (m) => console.error(m),
    });
    console.error(`TapGraph hub on ${hub.url}  (map: ${flags.map || 'none'}, code model: ${flags.model || 'none'})\nIn the side panel: open "Session, map and export" and press Connect. Ctrl+C to stop.`);
    process.on('SIGINT', () => { hub.close(); process.exit(0); });
  } else if (cmd === 'mcp') {
    const { runMcp } = await import('../src/server/mcp.js');
    runMcp({ server: flags.server === true ? undefined : flags.server });
  } else if (cmd === 'code-scan') {
    const { scan, writeSetup } = await import('../src/setup/scan.js');
    const root = pos[0] || '.';
    const inv = scan(root, { maxUnitLoc: Number(flags['max-unit-loc'] || 4000) });
    const { dir, queue } = writeSetup(root, inv, { reset: !!flags.reset });
    const t = inv.totals;
    console.log(`${t.files} source files, ${t.loc.toLocaleString()} lines; frameworks: ${inv.frameworks.join(', ') || 'none detected'}`);
    console.log(`${inv.routes.length} route candidates, ${inv.endpoints.length} endpoint candidates, ${inv.calls.length} request call sites`);
    console.log(`units by kind: ${Object.entries(t.unitsByKind).map(([k, n]) => `${k} ${n}`).join(', ')}; ${inv.tests.length} test files/folders and ${inv.dataFiles.length} data files set aside`);
    console.log(`${queue.units.length} units to read (${queue.units.filter((u) => u.status === 'done').length} already done) -> ${dir}`);
    console.log('Next: open an agent session in that repo and follow agent/SETUP.md (or run /tapgraph-setup in Claude Code).');
  } else if (cmd === 'setup') {
    const { join } = await import('node:path');
    const { readdirSync } = await import('node:fs');
    const { validateModel, mergeModels } = await import('../src/core/expected.js');
    const dir = join(flags.dir || '.', '.tapgraph', 'setup');
    const qf = join(dir, 'queue.json');
    if (!existsSync(qf)) throw new Error(`no ${qf}; run \`tapgraph code-scan <repo-dir>\` first`);
    const q = readJson(qf); const inv = readJson(join(dir, 'inventory.json'));
    const save = () => writeFileSync(qf, JSON.stringify(q, null, 1));
    const parts = () => readdirSync(join(dir, 'parts')).filter((f) => f.endsWith('.json')).sort().map((f) => readJson(join(dir, 'parts', f)));
    const left = q.units.filter((u) => u.status !== 'done');
    // Once every unit is read, the cross-cutting pass is cut into pieces too: one per piece of shared
    // state (who writes it, who reads it), plus one for journeys. No pass ever needs the whole model.
    const planCross = () => {
      const m = mergeModels(parts());
      const safe = (x) => x.replace(/[^\w.-]/g, '_');
      const items = [{ id: '_cross-journeys', kind: 'journeys', status: 'pending' }];
      const ids = new Set([...(m.state || []).map((x) => x.id), ...m.screens.flatMap((x) => [...(x.reads || []), ...(x.touchpoints || []).flatMap((t) => t.writes || [])])]);
      for (const st of [...ids].sort()) {
        const writers = m.screens.flatMap((sc) => (sc.touchpoints || []).filter((t) => (t.writes || []).includes(st)).map(() => sc.id));
        const readers = m.screens.filter((sc) => (sc.reads || []).includes(st)).map((sc) => sc.id);
        if (writers.length && (new Set([...writers, ...readers]).size > 1 || writers.length > 1)) items.push({ id: '_cross-' + safe(st), kind: 'state', state: st, status: 'pending' });
      }
      const old = Array.isArray(q.cross) ? q.cross : [];
      q.cross = items.map((it) => ({ ...it, status: old.find((o) => o.id === it.id)?.status || 'pending' }));
      save();
      return m;
    };
    if (pos[0] === 'screens') {
      // the agreed screen ids: `tapgraph setup screens bookings` filters by route or file
      const f = (pos[1] || '').toLowerCase();
      for (const r of inv.routes) if (r.screenId && (!f || (r.route + ' ' + r.file).toLowerCase().includes(f))) console.log(`${r.screenId}\t${r.route}\t${r.file}:${r.line}`);
    } else if (pos[0] === 'next') {
      const u = left[0];
      if (u) {
        const full = inv.units.find((x) => x.id === u.id);
        console.log(JSON.stringify({ stage: 1, unit: u.id, kind: u.kind, path: u.path, loc: u.loc, remaining: left.length, writePartTo: `.tapgraph/setup/parts/${u.id}.json`, files: full.files, routeCandidates: inv.routes.filter((r) => full.files.includes(r.file)) }, null, 1));
      } else {
        const m = planCross();
        const it = q.cross.find((x) => x.status !== 'done');
        const remaining = q.cross.filter((x) => x.status !== 'done').length;
        if (!it) console.log('ALL DONE. Run: tapgraph model merge .tapgraph/setup/parts/*.json -o expected-model.json && tapgraph model check expected-model.json');
        else if (it.kind === 'journeys') {
          console.log(JSON.stringify({ stage: 3, item: it.id, task: 'Write the journeys the business depends on (agent/SETUP.md, stage 3). Steps must use screen ids and touch-point names from the list below.', remaining, writePartTo: `.tapgraph/setup/parts/${it.id}.json`, screens: m.screens.map((sc) => ({ id: sc.id, name: sc.name, route: sc.route, touchpoints: (sc.touchpoints || []).map((t) => t.name) })), testsToConsult: (inv.tests || []).slice(0, 150) }, null, 1));
        } else {
          const writers = m.screens.flatMap((sc) => (sc.touchpoints || []).filter((t) => (t.writes || []).includes(it.state)).map((t) => ({ screen: sc.id, touch: t.name, does: t.does, condition: t.condition, source: sc.source })));
          const readers = m.screens.filter((sc) => (sc.reads || []).includes(it.state)).map((sc) => ({ screen: sc.id, name: sc.name, guards: sc.guards, variants: sc.variants, source: sc.source }));
          console.log(JSON.stringify({ stage: 3, item: it.id, task: 'Hazards for ONE piece of state (agent/SETUP.md, stage 3). Open the source of every writer and reader below. Write only hazards you can justify from code; an empty list is a valid answer.', remaining, writePartTo: `.tapgraph/setup/parts/${it.id}.json`, state: (m.state || []).find((x) => x.id === it.state) || { id: it.state }, writers, readers }, null, 1));
        }
      }
    } else if (pos[0] === 'done') {
      const id = pos[1];
      const part = join(dir, 'parts', `${id}.json`);
      if (!existsSync(part)) throw new Error(`missing ${part}`);
      const errs = validateModel(readJson(part), { partial: true });
      if (errs.length) throw new Error('part file is invalid:\n  ' + errs.join('\n  '));
      const target = q.units.find((x) => x.id === id) || (Array.isArray(q.cross) ? q.cross : []).find((x) => x.id === id);
      if (!target) throw new Error('unknown unit or item ' + id);
      target.status = 'done';
      save();
      const c = Array.isArray(q.cross) ? q.cross.filter((x) => x.status !== 'done').length : null;
      console.log(`ok. ${q.units.filter((u) => u.status !== 'done').length} units left${c === null ? '' : `, ${c} cross-cutting items left`}.`);
    } else {
      const done = q.units.filter((u) => u.status === 'done');
      console.log(`stage 1: ${done.length}/${q.units.length} units read (${done.reduce((a, u) => a + u.loc, 0).toLocaleString()} of ${q.units.reduce((a, u) => a + u.loc, 0).toLocaleString()} lines)`);
      console.log(Array.isArray(q.cross) ? `stage 3: ${q.cross.filter((x) => x.status === 'done').length}/${q.cross.length} cross-cutting items done` : 'stage 3: planned automatically when stage 1 is finished');
    }
  } else if (cmd === 'model') {
    const { validateModel, mergeModels } = await import('../src/core/expected.js');
    if (pos[0] === 'merge') {
      const m = mergeModels(pos.slice(1).map(readJson));
      const errs = validateModel(m);
      write(flags.o || 'expected-model.json', JSON.stringify(m, null, 1));
      console.log(`${m.screens.length} screens, ${m.screens.reduce((a, x) => a + (x.touchpoints || []).length, 0)} touch points, ${m.journeys.length} journeys, ${m.hazards.length} hazards`);
      if (errs.length) { console.error('Problems to fix:\n  ' + errs.join('\n  ')); process.exit(1); }
    } else {
      const errs = validateModel(readJson(pos[1] || pos[0]));
      if (errs.length) { console.error(errs.join('\n')); process.exit(1); }
      console.log('model is valid');
    }
  } else if (cmd === 'gaps') {
    const { compareExpected, gapsMarkdown } = await import('../src/core/expected.js');
    if (!flags.model) throw new Error('gaps needs --model expected-model.json');
    const md = gapsMarkdown(compareExpected([readJson(pos[0])], readJson(flags.model), { testedBy }));
    if (flags.o) write(flags.o, md); else console.log(md);
  } else {
    console.log(HELP);
    process.exit(cmd && cmd !== 'help' && cmd !== '--help' ? 1 : 0);
  }
} catch (e) {
  console.error('tapgraph: ' + (e && e.message ? e.message : e));
  process.exit(1);
}
