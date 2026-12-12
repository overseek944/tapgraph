# Task 01 — Minimise repro recipes (done in 0.7)

**Done on 2026-12-12**: `src/crawler/minimise.js`, `tapgraph minimise`, test in `test/e2e.test.js`. Differences from the text below: results are stored in the graph as `minimal` keyed by what the error is; the replay is a mode of `explore()` instead of an extracted module; the demo's error ends at 11 steps, not 7 (the search stops at a recipe from which no single step can be dropped).

Paste everything below into a fresh agent session opened at the repo root.

---

You are continuing TapGraph, a tool that maps an app's UI flows from the outside to help manual QA find order-dependent bugs. Read `AGENTS.md`, then `docs/ARCHITECTURE.md`, then `src/crawler/explore.js` and `src/core/coverage.js` before writing code.

**Problem.** Findings (`analyze().findings`) carry `repro`: the shortest *recorded* walk that reached the finding. Crawler walks are long and mostly irrelevant, so recipes are 25–45 steps. A tester needs the 5–8 steps that matter.

**Build** `tapgraph minimise <graph.json> <trace.json...> --url <app> [-o findings.json]` and a function `minimise()` in a new `src/crawler/minimise.js`:

1. For each `js-error` and `http-error` finding, take its recipe as a list of action keys starting from a fresh session. The keys are in the trace: re-derive them from the trace events for the walk the `errorRepro` pointer names (walk index + step count), using `stateOf(before, {granularity:'full'}).keyOf(...)` exactly as the crawler does. Extract the shared replay code from `explore.js` (fresh context, `perform(key)`, autofill, settle) into a small reusable module rather than copying it.
2. Define "reproduces" as: after replaying the candidate list in a fresh browser context, the last action produced the same error message (js-error) or the same failing request signature (http-error).
3. Run delta debugging (ddmin): try removing chunks, halving chunk size down to single steps, keeping any removal after which the finding still reproduces. A candidate where some key does not exist on the current screen is simply a failed candidate.
4. Confirm the final recipe twice. If it does not reproduce twice, mark the finding `flaky: true` and keep the original recipe.
5. Write results back as `finding.minimal = { steps: [{label, expect}], verifiedRuns: 2 }`; show the minimal recipe in `summaryText`, in `chartersMarkdown` (a "Reproduce" section) and in the viewer's finding cards in place of the long one.

**Verify.**

- Add a test in `test/e2e.test.js`: crawl the demo with a fixed budget that finds the `price` error (see `npm run demo`), minimise, assert the minimal recipe has at most 9 steps and reproduces.
- `npm test` passes; `npm run demo` still reports both planted bugs.
- Expected minimal recipe for the demo's JS error is about 7 actions: Add to cart → Cart → Apply coupon → Remove → Continue shopping → Add to cart → Cart.

**Constraints.** No new dependencies. Budget the minimiser (`--max-replays`, default 150) and log progress. Do not change the trace format.

**When done.** Tick the item in `docs/ROADMAP.md`, add a `docs/DECISIONS.md` entry for anything non-obvious, append a session to `docs/prompts/01-build-log.md`, and rewrite `docs/prompts/NEXT.md` to point at task 02.
