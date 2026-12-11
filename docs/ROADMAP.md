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

## Next

1. [ ] **Minimise repro recipes** (`tasks/01-minimise-recipes.md`). Findings carry the shortest *recorded* path, often 25–45 steps. Replay with steps removed (delta debugging) until the finding still reproduces: the demo's `price` error should come out at about 7 steps. Highest value per effort; it turns a crawl finding into a bug report.
2. [ ] **Try it on a real app and fix what breaks** (`tasks/02-real-app-trial.md`). Everything so far is validated on a 9-screen demo. Expect to adjust state abstraction defaults, login handling, and crawl budget. Write down every tuning step.
3. [ ] **Auth and setup hooks** (`tasks/03-session-setup.md`). Start crawls logged in (Playwright `storageState`), run a reset hook between sessions (URL or script) so server state does not leak, per-role crawls.
4. [ ] **Manual-session quality**: detect typed URLs and reloads as their own actions; pause/resume; show the tester live "new ground covered" feedback in the extension popup; label a trace with a ticket.
5. [ ] **Charter runner mode in the extension**: load `charters.json`, show the next step as an overlay, tick steps as the tester performs them, flag "did not land where expected" in one click.
6. [ ] **Diff in the viewer**: load a baseline graph, colour new/changed/removed screens and actions, and rank charters toward what changed in this build.
7. [ ] **CI**: `tapgraph crawl` + `build` + `diff` against the main-branch graph on every PR; fail on new JS-error or failed-request findings; publish the HTML map as an artifact.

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

- License (Apache-2.0 vs MIT) and the public name; `tapgraph` should be checked against npm and trademarks before publishing.
- Is the first real target app a SPA, server-rendered, or both? It changes priorities 2–4.
- Should manual traces be attributable to individual testers in reports, or anonymous?
