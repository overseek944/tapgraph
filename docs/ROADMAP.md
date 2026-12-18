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

## Done (v0.6, 2026-12-12): proof on the real product, and guidance

- [x] Hazard check: 11 risky sequences written from code tried in the running Actual Budget, all 11 as described (`docs/trials/2026-12-12-hazard-check.md`)
- [x] Things to try on single controls (`probes`, `repeat`) and all-pairs value combinations (`options`, `form`), ticked by the tester
- [x] Where next: nearest untested ground and unfinished sequences with routes; Guide me; MCP `next`
- [x] Layouts (`when`, `app.narrowBelow`, window width in snapshots); dialogs recognised by content when the title differs
- [x] Changed in this build (`tapgraph changed`), re-test accounting, sign-off sheet and release gate (`tapgraph signoff`)
- [x] Report a bug from the panel: steps, requests, errors, code facts, screenshot, replayable session; reported bugs warn the next tester
- [x] Team hub: several testers on one hub, who is where, per-tester hints, token for network use; MCP `team`
- [x] Crawler opens the model's addresses directly (`--model`, `--deep-links`)
- [x] `needs` on journeys and hazards; `notRead` accounting (`setup status`, `setup notread`)
- [x] Matching 20x faster; panel shortened; plain screen names for testers; 38 tests

## Next


00. [x] **Find out how many hazards are real** (`tasks/05-verify-hazards.md`). Done in v0.6 for 11 of the 26 sampled; all 11 real. The 15 not tried need two users, a linked bank, the desktop build or long scripted setups.
00a. [x] **Data that changes between sessions blows up the map** (`tasks/06-stable-states.md`). Done after v0.6 without per-app tuning: figures are data, menu items are compared without their figures, controls that come and go are learned as context. Actual's map went from 309 states to 55.
00b. [ ] **Re-read with the current playbook.** The Actual model predates `source`, `when`, `needs`, `notRead` and probes (12 of 95 units have probes). A full re-read would show what the playbook produces today.

0. [ ] **First real session** (`tasks/04-first-real-session.md`). Run the code setup on a real, large codebase; crawl its staging; one tester + Claude Code for an hour. Everything else is guesswork until this is done. Needs the owner.

0a. [~] **Second real product (2026-12-16).** Code setup on a 432k-line, four-portal web app (174 units, 285 cross items, 40 journeys, 483 hazards) and a crawl of its shared staging as two roles. Learned: (a) long page names (`notification-preferences`) were read as ids and merged distinct pages into one `/:id` (fixed); (b) a label deny list is not enough on a shared environment: the crawler pressed a real "Cancel session" and "Set up 2-step" whose requests only a network guard stopped; (c) that guard's stopped requests show up as false "request failed" findings unless they are left out of the trace; (d) `--model` opens every portal's addresses, so a one-role session visits pages it is refused on, and some apps write each refusal to an audit log. See item 0b.
0c. [x] **First feedback from a QA person (2026-12-18).** The panel read as prose and jargon, scenarios showed only the next press, and Start recorded whatever site was in the tab. Now: every step numbered with done/next, What to check as points, Do/Check hints, How to use and a label legend in the panel, plain labels, recording limited to the app's site, and an agent view small enough to read. Still to learn: whether a tester can run a session from the panel alone.
0b. [ ] **Read-only crawl as a flag.** Build what the trial did by hand into `crawl --read-only`: stop every request but GET/HEAD/OPTIONS in the browser (allow-list for reads sent as POST and the session keep-alive), answer telemetry with 204, record stopped requests as their own event (not a failed request), and limit model addresses to the start URL's base path.

1. [x] **Minimise repro recipes** (`tasks/01-minimise-recipes.md`). `tapgraph minimise`: delta debugging by replay. The demo's planted error went from a 43-step recipe to 11 steps; on Actual a 496-step recipe became 4 (the map's shortest route is tried first).
2. [ ] *(superseded by item 0)* **Try it on a real app and fix what breaks** (`tasks/02-real-app-trial.md`). Everything so far is validated on a 9-screen demo. Expect to adjust state abstraction defaults, login handling, and crawl budget. Write down every tuning step.
3. [x] **Auth and setup hooks** (`tasks/03-session-setup.md`). Done in v0.4, except per-role identity in the fine graph. Start crawls logged in (Playwright `storageState`), run a reset hook between sessions (URL or script) so server state does not leak, per-role crawls.
4. [ ] **Manual-session quality**: detect typed URLs and reloads as their own actions; pause/resume; show the tester live "new ground covered" feedback in the extension popup; label a trace with a ticket.
5. [x] *(done differently in v0.6: Where next and Guide me)* **Charter runner mode in the extension**: load `charters.json`, show the next step as an overlay, tick steps as the tester performs them, flag "did not land where expected" in one click.
6. [ ] **Diff in the viewer**: load a baseline graph, colour new/changed/removed screens and actions, and rank charters toward what changed in this build.
7. [~] **CI**: this repo's own tests run in GitHub Actions (v0.4). Still open for adopters: `tapgraph crawl` + `build` + `diff` against the main-branch graph on every PR; fail on new JS-error or failed-request findings; publish the HTML map as an artifact.

7a. [x] **Scenarios per role and per data variant.** Done in v0.4 (variants are ticked by hand).
7b. [ ] **Three-step chains for shared state**: writer → writer → reader for state with more than one writer.
7c. [x] **Saved points across sessions.** Done in v0.4 as "Open a saved path".
8. [ ] **Agent turns**: let the agent (or the built-in explorer) take the next N untested actions in the tester's own tab, visibly, pausable, stopping whenever a login or a judgement is needed. Deny list and tester confirmation required.
9. [x] **Code model in the HTML report.** Done in v0.4 (`tapgraph view --model`).
10. [~] **Model refresh after code changes.** Re-queueing only changed units is done. Still open: show testers "changed in this build" first.
11. [ ] **Session list in the side panel** (a shared hub now keeps every session; the panel itself still shows one) (today only the current session is shown; older ones stay in storage until cleared).

12. [~] **Alternatives in the model**: layouts are done in v0.6 (`when`, window width). Still open: alternatives behind a feature flag (old/new sidebar), which the recorder cannot see.
13. [x] **`notRead` accounting.** Done in v0.6 (entries, not lines).
14. [ ] **Fewer, better variants**: merge variants that are the same situation in different words; cap per screen at setup.
15. [x] **Readable state labels.** Done in v0.6: testers see the screen's name; a distinguishing control must have a real name.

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

- **A security-relevant defect in Actual Budget was reproduced** during the hazard check. Its details are not in this repository's current tree; they were handed over separately. Report it to the maintainers privately, or rewrite this repository's history (commit `b4399be` contains the original text), **before making this repository public**.
- Whether to report the other confirmed defects upstream. Nothing was sent from this project.
- When to make the repository public. It is ready for it otherwise (licence, contributor files, CI).
- The licence was set to MIT without asking. Say so if Apache-2.0 is preferred.
- The public name: `tapgraph` should be checked against npm and trademarks before publishing.
- Should manual traces be attributable to individual testers in reports? The sign-off sheet now names testers when they enter a name.
