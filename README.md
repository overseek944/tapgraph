# TapGraph

**A map of your app built from its touch points, not its code, that tells manual QA which action sequences nobody has tested.**

Flow bugs ("click Y, land on X, click this, then this, and it breaks") survive unit tests, Playwright suites and 90% code coverage, because every line and every button works on its own. What breaks is a *sequence*. Code coverage cannot see sequences. Manual testers find these bugs by wandering, with no map and no record of where they have already been.

TapGraph gives them the map:

1. **Capture** what the UI does from the outside: a crawler clicks through the running app, a Chrome extension records manual testers, and a small helper records what your existing Playwright tests walk. All three write the same trace format.
2. **Build** one graph: nodes are screens, edges are user actions, and each edge carries what happened behind the scenes (requests, errors, where you landed).
3. **Show** coverage at three levels: screens, single actions, and *sequences* (one action right after another). The third number is where flow bugs live.
4. **Point** testers at the gaps: findings the recordings already prove (JS errors, failed requests, the same action leading to different places) and short test charters through untested sequences.

## See it work (2 minutes)

```bash
npm install
npm run demo      # crawls the bundled demo shop, records a Playwright happy path, builds everything
```

Open `examples/demo-app/out/report.html`. The demo shop has two planted flow bugs that its happy-path test passes straight over. TapGraph's crawler finds both:

```
screens      7/12 tested (58%)
actions      7/96 tested (7%)
sequences    6/928 tested (1%)

[high] JS error: Cannot read properties of undefined (reading 'price')
[high] Request failed after “Place order” on Checkout — POST /api/orders → 400
[medium] “Sign in” on Sign in does not always lead to the same place
```

A pre-built copy of that report is in `examples/demo-app/sample/`.

## Use it on your app

```bash
# 1. Let the crawler discover the app (staging, never production)
npx tapgraph crawl https://staging.example.com --max-actions 400 -o traces/crawl.json

# 2. Add what people and tests actually walked
#    - manual: load extension/ as an unpacked Chrome extension, Start, test, Export trace
#    - Playwright: see "Record your Playwright tests" below

# 3. Build, read, plan
npx tapgraph build traces/*.json -o graph.json      # prints coverage + findings
npx tapgraph suggest graph.json -o charters.md      # walks for manual QA
npx tapgraph view graph.json -o report.html         # interactive map (add --offline to inline libs)

# 4. Compare builds
npx tapgraph diff last-release/graph.json graph.json
```

Needs Node 20+ and Chrome or Chromium (`npx playwright install chromium`, an installed Chrome, or `TAPGRAPH_CHROME=/path/to/chrome`).

### Record your Playwright tests

```js
import { attachRecorder } from 'tapgraph/playwright';

const rec = await attachRecorder(context, { baseUrl });   // before the first page.goto
// ... the test, unchanged ...
await rec.save('traces/checkout.spec.json', page);
```

### Record manual testers

`chrome://extensions` → Developer mode → Load unpacked → pick `extension/`. Open the app, press **Start recording this tab**, test as usual, press **Export trace**. The recorder stores element roles and names, URLs and request paths. It never stores what is typed into fields. Nothing leaves the browser.

## What the numbers mean

| Level | Question it answers | Typical blind spot |
|---|---|---|
| Screens | Has anyone seen this screen? | — |
| Actions | Has each button been pressed at least once from each screen? | what unit/E2E coverage roughly equals |
| Sequences | Has each action been tried right after each other action? | **flow bugs** |

Only traces from people and tests count as *tested*. The crawler only *discovers*: it has no idea what correct looks like, so a path it walked is still untested. It does report the things that need no judgement: thrown errors, failed requests, and actions whose result varies.

## Status

Working prototype, v0.1. The whole pipeline runs end to end and is covered by tests (`npm test`, 16 tests including a real-browser crawl and the extension). It has been exercised on the demo app only. Known limits and the plan are in [docs/ROADMAP.md](docs/ROADMAP.md).

## Repository guide

| Path | What |
|---|---|
| `src/agent/page-agent.js` | runs inside the page: describes touch points, records actions |
| `src/core/` | fingerprint (snapshot → state), graph, coverage, charters, diff |
| `src/crawler/explore.js` | the explorer |
| `src/playwright/recorder.js` | records existing Playwright tests |
| `src/viewer/` | the HTML map |
| `extension/` | Chrome recorder for manual testers |
| `examples/demo-app/` | demo shop with planted flow bugs |
| `docs/` | [vision](docs/VISION.md), [architecture](docs/ARCHITECTURE.md), [config](docs/CONFIG.md), [roadmap](docs/ROADMAP.md), [decisions](docs/DECISIONS.md) |
| `docs/prompts/` | the original brief and ready-to-paste prompts to continue the build with an AI agent, with no other context needed |
| `AGENTS.md` | rules for any agent (or person) changing this repo |

## License

Not chosen yet. The repo is private; pick a license (Apache-2.0 or MIT are the usual choices) before publishing.
