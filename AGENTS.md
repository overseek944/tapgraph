# Working on TapGraph

Read this first, whether you are a person or an AI agent. `CLAUDE.md` points here.

## Orientation (5 minutes)

1. `README.md` — what the product is.
2. `docs/VISION.md` — the problem and the thesis. Do not drift from it.
3. `docs/ARCHITECTURE.md` — data flow, trace format, state identity. Read before touching `src/core`.
4. `docs/ROADMAP.md` — what is done, what is next, in order.
5. `docs/COPILOT.md` — how a team sets up and uses it. `docs/trials/` — what happened when parts met real software.
6. `docs/prompts/NEXT.md` — a paste-ready prompt for the next piece of work.

## Commands

```bash
npm install
npm test                 # 31 tests; the browser ones need Chrome/Chromium (they skip if none)
npm run demo             # full pipeline on the demo shop, ~2.5 min, writes examples/demo-app/out/
npm run demo:app         # just the demo shop on http://localhost:4173
npm run sync:extension   # REQUIRED after editing src/agent/page-agent.js or anything in src/core
node bin/tapgraph.js help
```

## Rules

- **Traces are the source of truth; graphs are derived.** Never put information only in the graph. If a new fact is needed, the page agent records it in the trace, and `src/core/graph.js` derives from it. Old traces must keep building.
- **The page agent reports facts, the core decides meaning.** `src/agent/page-agent.js` must not decide what a "state" is. All abstraction lives in `src/core/fingerprint.js`.
- **The crawler never counts as tested.** It has no oracle. Do not blur this in coverage, wording or UI.
- **Never capture field values.** Roles, accessible names, URLs, request method+path only.
- **No build step.** Plain ESM JavaScript with JSDoc types and `// @ts-check`. One runtime dependency family (playwright-core, cytoscape for the offline viewer). Ask before adding more.
- **One page agent, one core.** `extension/page-agent.js` and `extension/core/` are copies of `src/agent/page-agent.js` and `src/core/`; a test fails if they differ. `src/core` must not use Node or browser APIs.
- **Code tells what exists and what is risky; only observation counts as tested.** The code model and the crawler never add to coverage.
- **We do not find bugs for testers; we show them every scenario and keep their place.** Features are judged by whether they make a human tester faster or more complete, never by whether they replace a tester's judgement.
- **The agent advises, the tester drives.** No tool may expose typed values, and nothing may click in a tester's browser without their explicit action.
- **Playbooks are product.** `agent/SETUP.md` and `agent/COPILOT.md` are what the AI agent actually does; change them with the same care as code, and record why in `docs/DECISIONS.md`.
- **Every behaviour change gets a test** in `test/core.test.js` (pure, fast, synthetic traces) and, when it touches the browser, in `test/e2e.test.js`.
- **Verify with the demo.** After changing fingerprinting, crawling or charters, run `npm run demo` and check that both planted bugs are still found (a JS error reading `price`, and `POST /api/orders → 400`). If one disappears, the change made the tool worse.
- **Plain words in anything a tester reads.** Testers see "screen", "action", "sequence", "charter". Not "node", "edge", "1-switch".

## Keeping the project resumable

This project is meant to be continued by people and agents with no memory of earlier sessions. When you finish a piece of work:

1. Update `docs/ROADMAP.md` (tick, add what you learned, re-order if needed).
2. Record any non-obvious choice in `docs/DECISIONS.md` (date, decision, why, what was rejected).
3. Rewrite `docs/prompts/NEXT.md` so it describes the next task for someone starting cold.
4. If the user gave new direction in conversation, append it to `docs/prompts/00-original-brief.md` under a dated heading, verbatim.
