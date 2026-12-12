# Build log

Append-only. One section per working session: what was asked, what was built, what went wrong, what was learned.

## Session 1 — 2026-12-11 — v0.1 from nothing

**Asked**: see `00-original-brief.md`.

**Built, in this order**

1. Page agent (`src/agent/page-agent.js`): snapshot of touch points, settle, recording.
2. Fingerprint, graph builder, coverage, charters, diff, report (`src/core/`).
3. Crawler (`src/crawler/explore.js`), Playwright recorder, CLI, viewer.
4. Demo shop with two planted flow bugs (`examples/demo-app/`), demo runner.
5. Chrome extension recorder.
6. Tests, docs, prompts.

**What the first demo runs showed, and the fixes** (each is also in `docs/DECISIONS.md`)

| Symptom | Cause | Fix |
|---|---|---|
| Crawler never got past the sign-in page | Header button and form button were both `button|Sign in`; the crawler kept pressing the header one | Same role+name in a different structure gets its own key (`~2`) |
| Two "Products" states | `/` and `/#/` were different routes | An empty hash route is the same route |
| Playwright trace had actions "leading" to the screen they started on | Test clicked again before the settle timer emitted a snapshot | Next action's `before` snapshot is the previous action's result |
| "Cart link leads to different places" on every screen | All numbers were normalised to `#`, merging empty and non-empty cart | Zero stays `0` |
| 29 states for a 9-screen app, budget exhausted before checkout | Site chrome (signed in/out, cart count) multiplied every screen | Screen/context split; crawler keeps the full identity |
| Charters started with "click Cart (1)" on an empty cart, or with Back | Planned on the screen graph, which forgets context | Plan on the fine graph; Back only after a forward step; only the usual outcome of ambiguous actions |
| Crawler "gave up" on the signed-in cart | Map-based path back to it did not work because of hidden state | Fresh session + replay the recorded recipe |
| Eight copies of the same JS error finding | One finding per transition | Group by error message |
| Failed request reported twice | Chrome logs a console error for every 4xx | Drop "Failed to load resource" console lines; the request event covers it |
| Map unreadable | Every header link and every Back was an edge | Hide site-wide navigation and Back by default; never hide edges with findings |

**Result on the demo** (600-action crawl + one happy-path test): 12 screens, 96 actions, 928 sequences; the happy path covers 7 actions and 6 sequences; the crawler finds both planted bugs (JS error reading `price`; `POST /api/orders → 400` after Place order → Back → Place order).

**Not done / known weak**

- Recipes are long (27–43 steps). Minimisation is roadmap item 1.
- Only ever run against the demo app.
- The viewer was checked in a headless screenshot with libraries inlined (the build sandbox blocks CDNs); the CDN build is the same file with script tags.
- The extension was tested by driving its service worker from Playwright in Chrome for Testing 158, not by a human clicking the popup.

**Environment notes for agents**

- The sandbox had Chrome for Testing at `/usr/bin/google-chrome`; `launchBrowser()` falls back to it. Elsewhere use `npx playwright install chromium`.
- CDNs were blocked in the sandbox; use `tapgraph view --offline` to look at reports there.
- `npm run demo` takes about 2.5 minutes at 600 actions.

## Session 1, part 2 — 2026-12-11 — v0.2, the co-pilot

**Asked**: second message in `00-original-brief.md`.

**Built**

1. Browser-safe core (`src/core/hash.js`), synced into `extension/core/`.
2. Code model: format, validation, merge, comparison with the map (`src/core/expected.js`, `docs/EXPECTED-MODEL.md`).
3. Live advice engine (`src/core/live.js`).
4. Chrome side panel replacing the popup; on-page outlines drawn by the page agent.
5. `tapgraph serve` hub and `tapgraph mcp` (stdio MCP: live, wait_for_activity, history, gaps, hint).
6. `tapgraph code-scan`, `setup status|next|done`, `model merge|check`, `gaps`.
7. Playbooks `agent/SETUP.md` and `agent/COPILOT.md`, Claude Code command wrappers in `.claude/commands/`.
8. Demo code model `examples/demo-app/expected-model.json`, written by the agent in this session by reading the demo's two source files as the playbook prescribes.

**Verified**: 21 tests. The side-panel test loads the map and model, records a tester applying a coupon and removing the item, checks that the panel says "in the middle of: Coupon outlives the item", follows its next steps, and checks that the panel reports the JS error with a bug report.

**Not verified** (say so to anyone who asks)

- The MCP server with Claude Code itself; only a scripted JSON-RPC client.
- `agent/SETUP.md` on anything larger than the demo.
- The side panel opened as a real side panel by a human; the test opens `panel.html` as a tab.

**Things that surprised us**

- Site-wide menu links dominate "to try" on every screen; they are now listed after page-body touch points and tagged.
- The demo model found two hazards (sticky return target, orders after sign out) that never throw an error. The crawler flags the first only as "Sign in does not always lead to the same place" and cannot reach the second at all (it never presses Sign out).

## Session 1, part 3 — 2026-12-11 — v0.3, scenarios and the journal

**Asked**: third and fourth messages in `00-original-brief.md`.

**Built**: cause → effect scenarios generated from `writes`/`reads` (`effectScenarios`), a single "scenarios covered n/N" number in `tapgraph gaps` and the side panel, "May also change" next to touch points, the journal (`timeline`, `stepsText`): copy steps to any point, notes, and *Return here* (replay with pauses for typing).

**Verified**: 23 tests. The side-panel browser test now also returns to step 4 of an 8-step session, checks that the app was driven back through the first steps, fills the coupon when asked, and checks the coupon is applied again.

**Wrong turn**: the first replay navigated with `tabs.update` followed by `tabs.reload`; the reload raced the navigation and reloaded the old hash URL. Fixed by loading `about:blank` first and waiting for each load to complete.

**Not verified**: replay on an app with server-side state, logins that expire, or steps that depend on data created earlier in the session.

## Session 1, part 4 — 2026-12-11 — v0.4, hardening against real things

**Asked**: "keep building… complete everything e2e, test everything and only then notify me."

**Reading taken**: work through every roadmap item that does not need the owner's own application or a signed-in Claude Code, test in a real browser, and check the two riskiest assumptions against software this project did not write.

**Built**

1. Real-world checks (`docs/trials/2026-12-11-real-world-checks.md`): scanner on cal.com (3.4 lakh lines), crawler on AdminLTE. Fixes that came out of them: unit merging/typing/ordering, tests and data set aside, endpoint classification, agreed screen ids, shared components, per-state cross-cutting items, covered-control and blocker detection, download handling, styled checkboxes, icon-only names, variant names, snapshot de-duplication.
2. Scenarios per role; screen variants ticked by the tester.
3. Crawler session setup: `tapgraph login`, `--storage-state`, `--setup`, `--reset-url`, `--role`.
4. Saved paths: open a teammate's trace in the side panel and Return here.
5. Stable unit ids + content hashes: a re-scan re-queues exactly the changed units.
6. Scenarios tab in the HTML report (`tapgraph view --model`).
7. Side-panel speed: event cache in the service worker; a test holds live advice under 1.5 s for a 1,500-step session against a 300-screen map.
8. CI workflow.

**Verified**: 28 tests; full demo run still finds both planted bugs.

**Could not be done here**

- `claude` exists in the build sandbox but is not signed in, so neither playbook was run by Claude Code. The MCP link remains tested with a scripted client.
- No real application with a login, server state and a human tester.
- The sandbox blocks most hosts, so the crawler was tried on a locally served real UI, not on a live site.

## Session 1, part 5 — 2026-12-11 — v0.5, the whole pipeline on a real product

**Asked**: "you can pick up any github project that has very large and has UI and code both of it.. and then try to do it yourself... dont ask me for anything... dont make repo public as of now.. else keep everything like a open source project."

**Reading taken**: run everything, end to end, on Actual Budget (2.5 lakh lines, React UI, backend in a web worker, about ninety modals); fix the tool where it breaks; keep the repository private and open-source-ready.

**Done** (full account with numbers: `docs/trials/2026-12-11-actual-budget.md`)

1. Setup by agents, exactly as `agent/SETUP.md` says: one orientation agent, 37 agents for the 95 units, 15 agents for the 53 cross-cutting items. Result: 65 screens, 191 components, 1,795 touch points, 30 journeys, 174 hazards.
2. Crawl of the running app (500 actions), a scripted tester session with the extension and the hub, and the author acting as the co-pilot agent over `tapgraph mcp`.
3. Fourteen fixes in the tool that came out of it. The ones that changed how things are counted: shared components count once; cause→effect is counted "each choice"; one click ticks only the best-fitting touch point; a catch-all pattern is not a pattern; typed fields count; "press X, arrive on Y" is one action; Return here carries on from where the app already is.
4. Open-source housekeeping: MIT licence, CONTRIBUTING, CODE_OF_CONDUCT, SECURITY, issue and PR templates.

**Wrong turns**

- Spreading a component's touch points onto every screen that uses it looked right on the demo (one header) and produced 14,529 touch points on Actual. Counting had to be redesigned around "owners".
- Loose name matching ("one contains the other") was written for `Cart` vs `Cart (3)`. On a model with 1,800 names it ticked five touch points per click. The first real session showed 60 touch points "tested" after 7 clicks; the honest number was 11.
- Letting a step inherit the model's pattern made every hazard on the budget screen "in progress", because the patterns were `.+`. Two bugs hid each other.

**Verified**: 31 tests (25 core, 6 in a real browser); the demo still finds both planted bugs; on Actual, a 13-step session completes one 8-step journey and one hazard, and Return here works with data that survives the restart.

**Not verified**

- That the model covers the code. Agents skimmed part of what they were given and this run has no record of which parts.
- Any hazard. All 174 are hypotheses from reading.
- A human tester, a Claude Code session as the co-pilot, the mobile layout, roles, a sync server.

## Session 2 — 2026-12-12 — v0.6, proof and guidance

**Asked**: "can you make it more advanced... work till 10 more hours..."

**Reading taken**: see `00-original-brief.md`, message 7.

**Done**

1. **Hazard check** (`docs/trials/2026-12-12-hazard-check.md`). Wrote Playwright scripts against the published build of Actual Budget and its own sync server. 11 hazards tried, 11 as described, 9 look like defects, one security-relevant (withheld from the repository, handed to the owner). 7 probes tried, 5 as predicted.
2. **New scenario kinds**: probes, `repeat`, all-pairs combinations, `needs`.
3. **Where next / Guide me** (`src/core/guide.js`), MCP `next`.
4. **Layouts and dialogs**: `when`, `app.narrowBelow`, window width in snapshots; dialogs by content.
5. **Per build**: `tapgraph changed`, re-test accounting, `tapgraph signoff`.
6. **Bug reports from the panel**, and reported bugs in the team map.
7. **Team hub** with a token; MCP `team`.
8. **Crawler deep links** from the model.
9. **Second pass by agents** over 12 units of Actual (573 probes, 151 combinations) and a second full session on the server-backed app (`docs/trials/2026-12-12-v06-on-actual.md`).

**Wrong turns**

- Dialog titles compared by "one contains the other": a picker titled "Account" claimed the "Create Local Account" dialog. Found only on the real product.
- The first combination grouping (everything optioned on one screen) was right for the demo's checkout form and absurd for a settings page.
- Letting the hub's live result spread the advice over a field called `session` silently replaced the session identity. An old bug, found when a second tester was added.
- The panel had grown to 7,400 px on the real model. Every feature added a section; nobody had looked at the whole thing on real data until the screenshot.

**Verified**: 38 tests (32 core, 6 browser). The demo still finds both planted bugs. On Actual: the session in the second-run write-up.

**Not verified**

- A human tester. Claude Code as the co-pilot.
- 163 of the 174 hazards. 566 of the 573 probes.
- `tapgraph changed --since` against real git history on a large repo (the Actual clone is shallow; `--files` was used).
- The team hub with real people on a real network; the token is the only protection and was tested on loopback.

## Session 2, continued: after v0.6.0 (2026-12-12)

Same brief ("make it more advanced"), same rule: let the real product say what is wrong.

- **Data multiplied screens** (309 states for about 40 screens on Actual). Three general rules in `fingerprint.js`, no per-app settings: figures are data, chrome is recognised without its figures, controls that come and go are context. 309 → 55.
- **Short recipes** (`tapgraph minimise`, task 01, open since v0.1). Replay mode in the crawler (`replay`, shared `browser`), `ddmin` in `src/crawler/minimise.js`. Demo: 43 steps → 11, about 80 replays, 2.5 minutes.
- **Three units read again from scratch with the current playbook** (mobile budget, tags and tour, 17 modals), by fresh agents that were told not to look at the old parts. Old → new: touch points 38/42/89 → 32/40/62; with `options` 0 → 2/2/5; with things to try 0 → 6/9/15; `repeat` 0 → 0/0/2 (both with a file:line reason, and with reasons given for the controls that did not get it); `source` and `notRead` on everything. The drop in touch points is placeholders that the old read invented for controls whose code lives in another unit. Not one of the three agents set `when`: the playbook never mentioned it (it was only in `docs/EXPECTED-MODEL.md`). Their lists of what was unclear went into `agent/SETUP.md` as a section of cases: menus opened by a button, dialogs titled with data, controls drawn by a child from another unit, openers, rows, `when`, `kind`.
- **Shortcuts, drags, swipes, hovers** (68 in the Actual model) could never be counted. They are now ticked by hand.

- **Blank addresses.** The second crawl of Actual (300 actions, 44 sessions, with the lazy-page wait) still recorded 11 report pages with nothing on them. Checked by hand: they spin forever when opened without a widget id. New finding kind `blank-screen` reports any address that shows only the site menu.

- **Minimise on the real product**: the one request failure on Actual's map had a 496-step recipe (one crawler session there is 300-500 presses). Added: try the map's shortest route first; wait for slow failures at the end of a replay. 496 → 4 steps in 8 replays.
- **Crawler budget**: addresses from the model were only opened after the budget was gone. Now every address gets a share. On Actual: 99 → 255 distinct actions (300 vs 400 presses), 1 → 46 sessions that pressed something.

- **Phone-width crawl** (`crawl --width`): screens seen 30 → 37 of 65 on Actual. It exposed dialogs titled with data (a sheet per category): now learned and merged (`dataDialogs`).

**Verified**: 43 tests (36 core, 7 browser). Demo unchanged: 13 screens, both planted bugs. Version 0.7.0. Maps built before 0.7 must be rebuilt from their traces (`tapgraph build`): state ids changed.

**Not done**: the three new parts were not merged into the Actual model (a full re-read with the corrected playbook is the honest next step, not a patchwork); `minimise` on a real product; whether the 11 report addresses that never load are reachable from the product's own links.

