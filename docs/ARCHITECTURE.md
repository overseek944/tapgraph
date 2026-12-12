# Architecture

```
            ┌────────────── capture (all write the same trace format) ──────────────┐
 crawler ───┤ src/crawler/explore.js      drives Chrome, source: "crawl"            │
 tests   ───┤ src/playwright/recorder.js  wraps an existing test, source: "playwright"
 humans  ───┤ extension/                  Chrome recorder, source: "manual"         │
            └───────────────┬────────────────────────────────────────────────────────┘
                            │  all three inject the same  src/agent/page-agent.js
                            ▼
                     trace.json  (raw facts, append-only, source of truth)
                            │
              src/core/fingerprint.js   snapshot → state identity   ← THE tuning knob
              src/core/graph.js         traces → graph.json
                            │
        ┌───────────────────┼─────────────────────┬──────────────────┐
 coverage.js          paths.js               diff.js            viewer/
 numbers + findings   charters for QA        build vs build     HTML map
```

## The page agent (`src/agent/page-agent.js`)

One dependency-free script that runs inside the page under test.

- `snapshot()` lists what a human can touch right now: every visible interactive element (native controls, ARIA roles, `onclick`, and the outermost element with a pointer cursor) with role, accessible name, structural path, a replay selector, flags (disabled/checked/expanded/current), and whether it sits in site chrome (`header`, `nav`, `footer`, toolbars) or the page body. If a modal dialog is open, only the dialog's elements count. Field values are never read.
- Each element is checked for something lying on top of it (`covered`), and a page mostly covered by one element reports a `blocker`. Covered controls are not touch points.
- `settle()` resolves when the DOM and fetch/XHR have been quiet for a moment.
- `start()` records human actions at capture phase (before the app's handlers run), so the `before` snapshot is the state the human acted on.

It reports facts only. It has no notion of "state".

## Trace format (version 1)

```jsonc
{ "version": 1, "id": "manual-abc", "source": "manual|crawl|playwright",
  "startedAt": "ISO", "baseUrl": "https://app/", "meta": { "tester": "...", "build": "..." },
  "events": [
    { "t": "snapshot", "snap": { "url", "title", "dialog", "headings": [], "elements": [ { "i", "role", "name", "struct", "selector", "region", "disabled?", ... } ] } },
    { "t": "action", "type": "click|change|input|back|fill", "el": { ... }, "elIndex": 3, "before": { snapshot } },
    { "t": "request", "method": "POST", "url": "...", "status": 201 },
    { "t": "error", "message": "..." },
    { "t": "dialog", "message": "alert: ..." },
    { "t": "reset" }                      // a fresh start: the crawler began a new session, or the tester pressed Return here
    { "t": "check", "id": "probe:cart:coupon code:apply an unknown code" },   // the tester ticked a probe or a combination
    { "t": "bug", "title": "Total is wrong after removing the coupon" },   // the tester reported a bug from the side panel
  ] }
```

**Stitching rule** (`graph.js`): an action's result is the last state seen before the next action: the next action's own `before` snapshot if there is one, else the last `snapshot` event, else the action was a self-loop. Requests, errors and dialogs between two actions belong to the first.

## State identity (`src/core/fingerprint.js`)

A state is **route + open dialog + the set of touch points**, where:

- route = URL path (and `#/hash` route) with id-like segments replaced by `:id`;
- each touch point is `role|name|flags`; numbers in names become `#`, except zero, which stays (`Cart (0)` vs `Cart (#)`: empty and non-empty are different situations, 3 and 5 are not);
- repeated data rows collapse: when 4+ same-structure elements in the page body have different names, they are one touch point ("Enamel mug (any of 6)");
- two different controls with the same role and name get distinct keys (`Sign in`, `Sign in~2`);
- headings are for labels only.

Two granularities are computed for every snapshot:

- **screen** (default for the graph, coverage and the map): body touch points only. What the site chrome shows (`Sign out`, `Cart (#)`) is recorded as a *context* of the visit, not a separate state. Without this, every global flag doubles the map.
- **full**: chrome included. The crawler explores at this level, charters are planned at this level (`g.fine`), and "varying outcome" is judged at this level, so "same visible situation" really means everything visible.

Too fine → state explosion. Too coarse → different situations merge and the tool reports false "varying outcomes". When output looks wrong on a real app, this file and `docs/CONFIG.md` are where to look first.

## Graph (`graph.json`)

- `states[id]`: route, label, touch points (`actions`), contexts seen, who visited.
- `transitions[id]`: from, to, action key and label, counts per source, `requests`, `httpErrors`, `errors`, `dialogs`, `global` (site-wide navigation), `repro` / `errorRepro` (pointer to the shortest recorded walk that reached it).
- `walks[]`: each session as an ordered list of transition ids. Sequence coverage and repro recipes come from here.
- `fine`: the same edges at full granularity, with counts. Charters are planned on it.
- `variations[]`: same full state + same action → more than one destination.

## Coverage and findings (`coverage.js`)

- Tested = walked by a source in `testedBy` (default `manual`, `playwright`). Crawl never counts.
- Three levels: screens, actions (transitions), sequences (pairs of consecutive transitions; total = every pair the graph allows).
- Findings need no human oracle: `js-error`, `http-error` (status ≥ 400 or network failure), `varying-outcome`. Each carries the shortest recorded path to it.
- `untried`: touch points visible on some screen that no source has ever used.

## Charters (`paths.js`)

Greedy: from the entry state, breadth-first on the fine graph to the nearest step that covers an untested action or sequence (findings weigh more), take it, repeat until the step budget is spent; then start the next charter. Browser Back is only allowed right after a forward step. Where one situation + action has several recorded outcomes, charters rely only on the most frequent one. Charters are plausible, not guaranteed: if a step does not land where the charter says, that is itself worth reporting.

## Crawler (`explore.js`)

- Phase 1: try every touch point of every (full) state once, body touch points before site navigation, filling text inputs with defaults or configured values before pressing buttons.
- Phase 2: with budget left, try actions right after other actions without resetting, so hidden state accumulates.
- To get back to a state it cannot reach on the map, it starts a fresh browser context and replays the exact recorded recipe for that state (hidden state makes "shortest path on the map" unreliable).
- Skips external links and anything matching the deny list (sign out, delete account, …). Accepts dialogs, closes popups, records both.

## Viewer (`src/viewer/template.html`)

One static HTML file with the data embedded. Graph via Cytoscape + dagre (CDN by default, inlined with `--offline`). Site-wide navigation and Back edges are hidden by default; edges with findings are never hidden.

## Code model (`src/core/expected.js`, `src/setup/scan.js`, `agent/SETUP.md`)

Format and matching rules: `docs/EXPECTED-MODEL.md`.

- `tapgraph code-scan` is deterministic and knows nothing about the app: it counts, lists route-looking lines, sets tests and data files aside, and cuts the codebase into units of at most about 4,000 lines (big directories split, small neighbours merged), typed `screens` / `ui` / `logic` / `server` and ordered in that order. Unit ids are stable and each unit carries a content hash, so a re-scan re-queues exactly what changed. Every route gets one agreed screen id. The queue lives under `.tapgraph/setup/`.
- The cross-cutting pass is planned by `tapgraph setup next` once all units are read: one item for journeys, one per piece of shared state (its writers and readers).
- `indexModel` turns the model into **owners**: each screen and each shared component owns its touch points, and a component's control counts once however many screens show it. A modal is a component with a `dialog` title. A control listed both by a screen and by a component on that screen is the component's.
- Matching a recorded action to the model (`touched`) picks the best-fitting name on that screen and in that dialog, never several loose ones. Steps of journeys and hazards resolve to model touch points first (`resolveStep`) and inherit their pattern and dialog.
- Cause → effect scenarios are planned by `effectPlan` under the each-choice rule; `effectCoverage` arms a cause when its action is pressed and completes it when the tester next arrives at a place that shows the state.
- `lintModel` lists what is valid but makes counts unreliable (`tapgraph model check`).
- Scenarios are counted plainly and per role; screen variants are ticked by testers (`variant` events in the trace). Typed fields are kept per walk (`walk.typed`, labels only) so that forms count.
- An agent follows `agent/SETUP.md`: orientation notes, then one part file per unit (screens and touch points), a deterministic merge, then a cross-cutting pass that derives journeys and hazards from who writes and who reads each piece of state.
- `compareExpected(graphs, model)` reports screens/touch points/journeys/hazards as seen and tested or not, plus runtime screens the model does not know.

## Live advice (`src/core/live.js`)

`advise(prepare(map, model), sessionTrace)` is a pure function used by the side panel, the hub and tests. It rebuilds the session graph, finds the current state, and for each touch point computes: done in this session / tested in the map / crawler only / never, whether it is untested *right after the last action* (sequence gap), whether it has misbehaved before, and what the code model says it does. It also places the session inside every journey and hazard (steps matched in order) and lists errors with the steps that led to them.

State ids must be identical in Node and in the browser, so `src/core` uses its own small hash (`hash.js`) and no Node APIs. `extension/core/` is a synced copy (`npm run sync:extension`; a test fails when stale).

## Where next (`src/core/guide.js`)

`nextUp(ctx, cmp, here)` ranks what is still open by how far it is from the tester. Routes come from the team map first (a breadth-first search over recorded transitions from the current state), then from the code model's own navigation (`goesTo` on touch points) for places nobody has reached; the second kind is marked `fromCode`. Open work is gathered per place: untested touch points, things to try, combinations, variants, and controls changed in this build (which come first). Controls of dialogs that open from more than five screens are reported once as `shared`; work that exists only in the other layout as `otherLayout`. `placeName` gives the name a tester reads for a state (no map-internal suffixes; the code model's name where the page has none).

## Scenarios ticked by hand (`manualPlan` in `src/core/expected.js`)

Field values are never recorded, so three kinds of scenario cannot be recognised from a recording and are ticked by the tester (`check` and `variant` events in the trace): screen variants, **probes** (written per control by the setup agent from the code behind it; `repeat` adds "press it twice quickly"), and **combinations** (`allPairs` over the `options` of the controls of one form, greedy, deterministic). A form is a dialog, a shared component, or controls tied with `form`; a loose control on a page gets each value once.

## Layouts and dialogs

Every snapshot carries the window width; a state keeps the width it was first seen at. With `app.narrowBelow` in the model and `when: narrow|wide` on screens, components, touch points or a whole part, `screensFor(state)` and `touched(label, state)` only consider what exists in that layout. While a dialog is open only its controls can match: the dialog is found by title (equal or nearly) or, when the title is not one the model knows, by which dialog's controls cover most of what is on screen (`dialogGroups`). A dialog the model does not have matches nothing.

## Changed in this build (`src/setup/changed.js`)

`tapgraph changed --since <ref>`: `git diff --name-only` → the setup units that contain those files → the screens and components those units' parts describe (only the ones whose `source` cites a changed file, when they name sources) plus every hazard whose `source` cites one. `compareExpected(…, {changed})` then reports those controls as `changed` and `retested` (pressed in a session that started after the list was made), without rewriting ordinary coverage. `signoff` (`src/core/report.js`) turns that, the critical journeys, the high-risk sequences, reported bugs and the list of testers into one sheet and a release gate.

## Side panel (`extension/panel.js`) and hub (`src/server/`)

The hub keeps every session that posts to it. `/team` lists who is testing and where, and for one session the controls on its current screen that teammates already pressed. `/gaps` and `/next` count everyone testing right now. It listens on this machine only, unless started with `--host` and `--token`; then every request needs the token.


- The service worker stores every event under its own key and, if a hub URL is set, mirrors it to `tapgraph serve`.
- The panel re-runs `advise` on every storage change and asks the page agent to outline untested touch points.
- `tapgraph serve` (127.0.0.1 only, extension origins only) keeps the live session, saves it as a trace, serves map and model, and holds hints.
- `tapgraph mcp` is a dependency-free stdio MCP server that proxies to the hub: `live`, `wait_for_activity` (long poll), `history`, `gaps`, `hint`. The agent's behaviour is specified in `agent/COPILOT.md`.

## Known weak points (be honest about these)

- The code-model playbook has only been executed on the 150-line demo. Its quality on a very large codebase is unproven.
- The MCP server is tested with a scripted client, not yet with Claude Code.
- Touch-point matching between model and runtime is by name; renamed or icon-only controls need `pattern` or will show as unmatched.
- State abstraction is heuristic. Real apps will need config (`docs/CONFIG.md`) and better defaults.
- Recipes for findings are recorded walks, not minimal ones. They can be 40 steps. Minimisation is the next roadmap item.
- Server-side state is reset between crawler sessions only if the app offers a reset URL (`resetUrl`).
- Typed URLs and reloads during a manual session are attributed to the previous action.
- iframes, shadow DOM, canvas apps, drag and drop, hover menus and keyboard shortcuts are not captured yet.
