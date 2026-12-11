# Trial: the whole pipeline on a real product (Actual Budget)

Date: 2026-12-11. TapGraph v0.5 (this commit). Nobody from the Actual project was involved, nothing was changed in their repo, and no issue or PR was opened there.

**Result in one paragraph.** The whole chain ran on a real 2.5-lakh-line product: agents read the code and produced a model (65 screens, 1,795 touch points, 30 journeys, 174 hazards with file:line reasons), the crawler mapped the running app, a scripted tester worked in the real UI with the side panel, and an agent followed over MCP and sent a hint grounded in the code. It did not work the first time. Fourteen things broke on the way and were fixed in the tool (listed below); nine are still wrong and are listed at the end. The hazards are hypotheses from reading code. **None of them was confirmed by running it.**

## The product

[actualbudget/actual](https://github.com/actualbudget/actual) at commit `b1bbf13` (2026-12-10): a personal-finance app, React front end, a backend that runs in a web worker (no HTTP API for most actions), a separate sync server, an Electron shell, a mobile layout on the same URLs. Chosen because it is large, has UI and backend in one repo, and is awkward in ways the demo shop is not: no landmarks in the markup, a constant page title, about ninety modals, layout that changes with width.

The UI under test was the published build `@actual-app/web@26.12.0`, served locally ([serve-ui.mjs](actual-budget/serve-ui.mjs)), without a sync server.

## What was run, and what came out

| Step | Command or actor | Result |
| --- | --- | --- |
| Scan | `tapgraph code-scan` | 1,943 source files, 253,409 lines, 95 units to read (6 screens, 48 ui, 27 logic, 14 server); 407 test files set aside. Under a second. |
| Stage 0 | one agent | [NOTES.md](actual-budget/NOTES.md): routing, 48 state ids, a canonical table of screen ids. About 245k tokens. |
| Stage 1 | 37 agents in parallel (up to 20 at once), 95 units | 95 part files, all valid. Each agent used roughly 100k to 200k tokens and 0.5 to 3.5 minutes. Brief: [stage1-brief.md](actual-budget/stage1-brief.md). |
| Merge | `tapgraph model merge` | 65 screens, 191 shared components (most are modals), 82 state ids. |
| Stage 3 | 1 journeys agent + 14 hazard agents, 53 items | 30 journeys (6 critical, 14 high, 10 normal), 174 hazards (11 high, 95 medium, 68 low). About 2.2M tokens for the 13 agents that reported usage; 1.5 to 10 minutes each. Brief: [stage3-brief.md](actual-budget/stage3-brief.md). |
| Check | `tapgraph model check` | valid, 7 warnings ([model-check-warnings.txt](actual-budget/model-check-warnings.txt)). |
| Crawl | `tapgraph crawl`, 500 actions | 33 screens, 177 states, 151 transitions, 1,220 sequences. It reached 9 of the model's 65 screens. |
| Scenarios | `tapgraph gaps` (0.14 s) | 4,932 scenarios: 1,795 touch points, 2,422 cause→effect checks (out of 35,180 possible action × place pairs), 511 screen variants, 30 journeys, 174 hazards. |
| Tester session | scripted "tester" in Chrome with the extension, hub connected ([simulated-tester.mjs](actual-budget/simulated-tester.mjs)) | 13 steps: start a budget, add an account (typing name and balance), budget, reports, back to the account, reconcile, all accounts, back. |
| Agent | me, through `tapgraph mcp` ([mcp-call.mjs](actual-budget/mcp-call.mjs)): `live`, read `CreateLocalAccountModal.tsx`, `hint` | The hint appeared in the tester's panel within a second. |
| Return here | button in the panel, on step 3 | The app had kept its data, so step 1 ("Start budgeting") no longer existed. The panel carried on from where the app already was, pressed step 2, and handed over for typing. |
| After the session | `tapgraph gaps` | 34/4,932 scenarios: 5 screens, 14 touch points, 18 cause→effect checks, 1 journey (start a budget and add the first account, 8/8 steps), 1 hazard walked ("Reconciling state silently dropped when switching accounts"). [gaps-after-one-session.md](actual-budget/gaps-after-one-session.md) |

Token counts for stage 1 were not recorded per agent; the total for setup is somewhere between 6 and 10 million tokens. Wall-clock time was a few minutes per stage for the agents and several hours overall, most of it spent fixing the tool between stages.

The model itself is in [expected-model.json.gz](actual-budget/expected-model.json.gz) (775 KB unpacked).

![The side panel during the session](actual-budget/panel-agent-hint-and-journey.png)

## What a tester saw

- On the account page: the agent's hint, the screen's name from the code ("Account", the page has no heading), a journey in progress with its next step, and hazards that can be started from that screen, each with the code reason and what to watch for.
- A sample hazard, as written by the agent that read the code: *"Close account fails on a stale balance but the bank link is already gone. The Close Account dialog gets `balance` and `canDelete` once, when it opens (modalsSlice.ts:772-796) and submits with that snapshot (CloseAccountModal.tsx:87-100). The handler calls unlinkAccount() first, outside withUndo (accounts/app.ts:616-630)…"*
- The hint the agent sent after reading the modal's code: the balance field is checked with `parseFloat` (so `12abc` passes) and saved through a different parser.

## What broke, and what was changed

Each of these is now covered by a test in `test/core.test.js` or `test/e2e.test.js`.

1. **No landmarks.** Actual has no `<nav>`, `<header>` or `<main>`, so the sidebar counted as page content and every screen split into dozens. Site chrome is now learned from what repeats across routes (49 screens → 14 on the first crawl).
2. **Constant page title, no `<h1>`.** Screens are now named by the highlighted menu item, then by the route, and in the panel by the code model's name.
3. **Loading screen with no controls** stranded the crawler. It now waits up to 10 s for the first control.
4. **Shared components were copied onto every screen** at merge: 14,529 touch points and 71,590 cause→effect pairs. A component's control now counts once, and cause→effect is counted "each choice" (every state-changing action followed once by a look at a place that shows it, and every such place looked at once): 2,422 checks, with the full pair count shown as a number only.
5. **Ninety modals with the same button names** (Save, Cancel, Delete). A modal is now a component with a `dialog` title; its controls match only while that dialog is open.
6. **Literal URLs** (`/accounts/onbudget`) did not match `/accounts/:id`. They do now, and a screen can list several URLs.
7. **One click ticked many touch points.** Name matching was "one contains the other": clicking "Budget" also ticked "Rename budget", "On budget", "Search budget". 7 clicks ticked 60 touch points. Now only the best-fitting name counts, on whole words: the same 7 clicks tick 11.
8. **`.+` patterns.** Agents wrote `"pattern": ".+"` for 84 data-driven controls, which matched every click on the screen. A pattern that matches anything now only matches repeated rows, only when one such control is on the screen, and `model check` reports it.
9. **The same control described twice**, once by the agent that read the screen file and once by the agent that read the component. Counted once now (1,941 → 1,795).
10. **Standing on a screen "started" hazards.** A sequence whose first step is "arrive on X" showed as in progress for everyone on X. Something must have been pressed.
11. **"Press X, then arrive on Y" needed two actions.** One action now meets both, so journeys written the natural way can complete.
12. **Typing was invisible to coverage.** Typing that changes nothing on screen is not a transition, so form fields never counted and a journey step "fill in Name" could not be met. Walks now remember typed fields (never the values).
13. **A step named a control but not its pattern**, so "Budgeted amount" could not match a recorded "1,250.00". Steps now inherit pattern and dialog from the model's touch point; a modal's control is recognised on every screen that can open it.
14. **Return here on an app that keeps its data.** The first recorded step no longer existed after the restart. The panel now carries on from where the app already is, says which steps it skipped, and warns that earlier data is still there. The restart is written into the trace, so the page that loads next is no longer blamed on the tester's last click.

Also changed from the agents' feedback: `setup show <id>` for agents working in parallel, per-item hazard briefs that list components with the screens they appear on, a step check at `setup done`, `model check` warnings, at most six variant chips in the panel with the rest folded away, and the playbook (`agent/SETUP.md`) rewritten in eight places.

## What is still wrong

1. **The agents did not read everything they were asked to.** Several stage 1 agents said they skimmed logic and server units. Stage 3 agents opened a fraction of the writers and readers (one item had 236 writers; the agent read seven files). The playbook now asks for a `notRead` list instead of pretending; this run does not have one. Coverage of the code by the model is therefore unknown, and "100% of scenarios" means 100% of what the model lists.
2. **Hazards are unverified.** 174 hypotheses with code references; not one was reproduced. One agent found another agent's note to be wrong on checking the code (a transfer-ownership check that does exist). Expect a real share of false alarms.
3. **69 touch points still have a catch-all pattern** and can only be ticked through repeated rows. Single data-driven controls (an account name, a card title) are never ticked.
4. **151 names exist in two places on one screen** (old and new sidebar, wide and narrow menus). One click ticks each of them, so touch-point coverage is overstated there. The model has no way yet to say "these are alternatives".
5. **Three URLs are claimed by two screen ids each** (`/payees`, `/rules`, `/tags`: desktop and mobile pages modelled as separate screens). A tester on that URL counts for both.
6. **511 screen variants** is far too many to tick by hand, and many are the same situation in different words.
7. **8 generic components are attached to no screen** and are left out; 31 places are marked UNCLEAR.
8. **Not exercised at all:** the mobile layout, the sync server and therefore both roles (admin, file owner), bank sync, Electron. The crawler reached 9 of 65 screens in 500 actions because most of the app needs data that only a person or a setup script creates.
9. **The tester was a script and the agent was the author of the tool.** No QA person has used this on Actual, and the co-pilot ran through a hand-written MCP client rather than a Claude Code session (the CLI in the build sandbox was not signed in). Labels such as "Budget [0]" (a screen told apart by the first control that differs) still read badly.

## Reproducing

```bash
git clone https://github.com/actualbudget/actual && cd actual && git checkout b1bbf13
npx tapgraph code-scan .          # then follow agent/SETUP.md with an agent (or unpack expected-model.json.gz)
# serve the UI (docs/trials/actual-budget/serve-ui.mjs), then:
npx tapgraph crawl http://localhost:5006/ --max-actions 500 -o traces/crawl.json
npx tapgraph build traces/*.json -o graph.json
npx tapgraph serve --map graph.json --model expected-model.json --traces traces
# load extension/ in Chrome, open the app, press Connect and Start in the side panel
npx tapgraph gaps graph.json --model expected-model.json
```
