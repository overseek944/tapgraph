# Roadmap

Ordered. Do the top unchecked item unless the owner says otherwise. Each open item in "Next" has a paste-ready prompt in `docs/prompts/tasks/`.

## Done (v0.1, 2026-12-11)

- [x] Page agent: touch-point snapshots, settle detection, action recording, fetch/XHR and error taps
- [x] Trace format v1 shared by crawler, Playwright recorder and Chrome extension
- [x] State identity: routes, repeated-row collapse, zero vs non-zero counts, screen/context split
- [x] Graph builder with effects per action, walks, fine graph, variations, repro pointers
- [x] Coverage at three levels; findings: JS errors, failed requests, varying outcomes
- [x] Test charters planned on the fine graph
- [x] Crawler: single actions, then sequences; recipe replay to revisit states; autofill; deny list
- [x] Flow diff between two graphs
- [x] HTML map (filters, charters and findings highlighted on the graph, offline option)
- [x] Chrome MV3 recorder for manual testers
- [x] Demo shop with two planted flow bugs; both are found by `npm run demo`
- [x] 16 tests, including real-browser crawl, Playwright recorder and the extension

## Done (v0.2, 2026-12-11): the co-pilot

- [x] Core runs unchanged in Node and in the extension
- [x] Code model: format, validation, merge, comparison with the map, `tapgraph gaps`
- [x] `tapgraph code-scan` + resumable setup queue; playbook `agent/SETUP.md`
- [x] Live advice engine; Chrome side panel with on-page outlines, journeys/hazards in progress, live error reports
- [x] `tapgraph serve` hub and `tapgraph mcp`; playbook `agent/COPILOT.md`
- [x] Demo code model with four hazards; 21 tests including the side panel in a real browser

## Done (v0.3, 2026-12-11): scenarios and the journal

- [x] Cause → effect scenarios generated from the code model; one "scenarios covered n/N" number
- [x] "May also change" next to each touch point
- [x] Journal: copy steps to any point, notes, Return here (replay with pauses for typing)

## Done (v0.4, 2026-12-11): hardening

- [x] Scanner and crawler checked against real third-party software and reworked (`docs/trials/`)
- [x] Scenarios per role; screen variants ticked by the tester
- [x] Crawler login and session setup (`login`, `--storage-state`, `--setup`, `--reset-url`, `--role`)
- [x] Saved paths: open a teammate's trace and Return here
- [x] Stable unit ids and content hashes: re-scan re-queues only what changed
- [x] Cross-cutting pass cut into one item per piece of shared state; agreed screen ids; shared components
- [x] Covered controls and page blockers; icon-only names; snapshot de-duplication
- [x] Scenarios tab in the HTML report; CI workflow; 28 tests

## Done (v0.5, 2026-12-11): the whole pipeline on a real product

- [x] Code setup run by agents on a 2.5-lakh-line product; crawl; scripted tester with the side panel; agent over MCP (`docs/trials/2026-12-11-actual-budget.md`)
- [x] Apps without landmarks or headings: site chrome learned from what repeats; screens named by the menu, then by the code model
- [x] Owners: a shared component's control counts once; modals are components with a `dialog`; several URLs per screen
- [x] Cause → effect counted "each choice", with the full pair count shown as a number
- [x] One click ticks one control (best-fitting name); catch-all patterns only match repeated rows; typed fields count
- [x] Steps inherit the model's pattern and dialog; "press X, arrive on Y" is one action; standing on a screen does not start a sequence
- [x] Return here carries on from where the app already is; a restart is written into the trace
- [x] `model check` warnings; step check at `setup done`; `setup show` / `setup list` for agents in parallel
- [x] Licence (MIT), contributing guide, code of conduct, security policy, issue and PR templates; 31 tests

## Next

00. [ ] **Find out how many hazards are real** (`tasks/05-verify-hazards.md`). 174 were written for Actual Budget and none was tried. Does not need the owner.

0. [ ] **First real session** (`tasks/04-first-real-session.md`). Run the code setup on a real, large codebase; crawl its staging; one tester + Claude Code for an hour. Everything else is guesswork until this is done. Needs the owner.

1. [ ] **Minimise repro recipes** (`tasks/01-minimise-recipes.md`). Findings carry the shortest *recorded* path, often 25–45 steps. Replay with steps removed (delta debugging) until the finding still reproduces: the demo's `price` error should come out at about 7 steps. Highest value per effort; it turns a crawl finding into a bug report.
2. [ ] *(superseded by item 0)* **Try it on a real app and fix what breaks** (`tasks/02-real-app-trial.md`). Everything so far is validated on a 9-screen demo. Expect to adjust state abstraction defaults, login handling, and crawl budget. Write down every tuning step.
3. [x] **Auth and setup hooks** (`tasks/03-session-setup.md`). Done in v0.4, except per-role identity in the fine graph. Start crawls logged in (Playwright `storageState`), run a reset hook between sessions (URL or script) so server state does not leak, per-role crawls.
4. [ ] **Manual-session quality**: detect typed URLs and reloads as their own actions; pause/resume; show the tester live "new ground covered" feedback in the extension popup; label a trace with a ticket.
5. [ ] **Charter runner mode in the extension**: load `charters.json`, show the next step as an overlay, tick steps as the tester performs them, flag "did not land where expected" in one click.
6. [ ] **Diff in the viewer**: load a baseline graph, colour new/changed/removed screens and actions, and rank charters toward what changed in this build.
7. [~] **CI**: this repo's own tests run in GitHub Actions (v0.4). Still open for adopters: `tapgraph crawl` + `build` + `diff` against the main-branch graph on every PR; fail on new JS-error or failed-request findings; publish the HTML map as an artifact.

7a. [x] **Scenarios per role and per data variant.** Done in v0.4 (variants are ticked by hand).
7b. [ ] **Three-step chains for shared state**: writer → writer → reader for state with more than one writer.
7c. [x] **Saved points across sessions.** Done in v0.4 as "Open a saved path".
8. [ ] **Agent turns**: let the agent (or the built-in explorer) take the next N untested actions in the tester's own tab, visibly, pausable, stopping whenever a login or a judgement is needed. Deny list and tester confirmation required.
9. [x] **Code model in the HTML report.** Done in v0.4 (`tapgraph view --model`).
10. [~] **Model refresh after code changes.** Re-queueing only changed units is done. Still open: show testers "changed in this build" first.
11. [ ] **Session list in the side panel** (today only the current session is shown; older ones stay in storage until cleared).

12. [ ] **Alternatives in the model**: say that two components are the same controls in another layout or behind a flag (wide/narrow, old/new sidebar), so one click does not tick both, and let the tester's window width pick. Today `model check` only counts them.
13. [ ] **`notRead` accounting**: `setup status` should total what the agents admit they did not read, by unit and by lines.
14. [ ] **Fewer, better variants**: merge variants that are the same situation in different words; cap per screen at setup.
15. [ ] **Readable state labels** when two states of one screen differ only by data ("Budget [0]").

## Later

- Input variants: empty, invalid and boundary submissions as separate actions (today forms are always filled validly).
- More gestures: hover menus, keyboard, drag and drop, file upload, select options.
- iframes and shadow DOM.
- Named states: let a tester rename a screen; persist names across builds; optional LLM naming and charter wording.
- Storage for teams: a small server or a git-friendly trace store, per-build history, per-tester coverage.
- Three-step sequences (2-switch) for flagged hot spots only.
- Oracles from data: flag an action whose requests differ from the usual set, or whose destination is rare.
- Mobile (Appium / accessibility tree) with the same trace format.
- TypeScript types published for the trace and graph formats.

## Open questions for the owner

- When to make the repository public. It is ready for it (licence, contributor files, CI); it stays private until the owner says so.
- The licence was set to MIT without asking, as the most common choice for developer tools. Say so if Apache-2.0 is preferred; nothing depends on it yet.
- The public name: `tapgraph` should be checked against npm and trademarks before publishing.
- Whether to report upstream anything that `tasks/05` confirms as a real bug in Actual Budget. This project has opened no issue or PR there.
- Should manual traces be attributable to individual testers in reports, or anonymous?
