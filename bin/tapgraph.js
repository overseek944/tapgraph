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
      Explore the running app in a real browser and write a trace.
  tapgraph build <trace.json...> [-o graph.json]
      Merge traces (crawl, manual recordings, Playwright runs) into one graph.
  tapgraph report <graph.json>
      Coverage numbers and findings.
  tapgraph suggest <graph.json> [-n 8] [--max-steps 12] [-o charters.md]
      Test charters for manual QA: shortest walks through untested actions and sequences.
  tapgraph view <graph.json> [-o report.html] [--title "My app"] [--offline]
      Self-contained interactive HTML map. --offline inlines the graph library (no CDN needed).
  tapgraph diff <base-graph.json> <head-graph.json> [-o diff.md]
      Flow changes between two builds.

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
      if (next === undefined || next.startsWith('-') || k === 'headed' || k === 'offline') flags[k] = true; else { flags[k] = next; i++; }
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
    });
    write(flags.o || 'traces/crawl.json', JSON.stringify(trace));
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
    write(flags.o || 'report.html', buildViewer({ graph: g, analysis: a, charters: suggest(g, a), title: flags.title === true ? '' : flags.title || '', offline: !!flags.offline }));
  } else if (cmd === 'diff') {
    const md = diffMarkdown(diffGraphs(readJson(pos[0]), readJson(pos[1])));
    if (flags.o) write(flags.o, md); else console.log(md);
  } else {
    console.log(HELP);
    process.exit(cmd && cmd !== 'help' && cmd !== '--help' ? 1 : 0);
  }
} catch (e) {
  console.error('tapgraph: ' + (e && e.message ? e.message : e));
  process.exit(1);
}
