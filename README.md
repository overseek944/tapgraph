# TapGraph

**A co-pilot for manual QA.** It sits beside the tester in Chrome, follows every action and what the app does back, and shows live what is untested on this screen and which sequence of actions to try next. An AI agent that has read your codebase tells it which sequences are risky.

Flow bugs ("click Y, land on X, click this, then this, and it breaks") survive unit tests, Playwright suites and 90% code coverage, because every line and every button works on its own. What breaks is a *sequence*. Manual testers find these bugs by wandering, with no map, no record of where anyone has been, and no idea which of ten thousand possible sequences the code makes dangerous. TapGraph gives them all three.

## The three parts

| | What | Who runs it | When |
|---|---|---|---|
| **Code model** | An agent reads the whole codebase and writes down every screen, every touch point and what it does, the important journeys, and *hazards*: orders of actions the code suggests could break | Claude Code (or any coding agent) following [`agent/SETUP.md`](agent/SETUP.md) | Once per app, hours for a large codebase, resumable |
| **Map** | A graph of the running app built from the outside: screens, actions, the requests behind each action. Fed by a crawler, by your existing Playwright tests, and by every tester session | `tapgraph crawl` / `build` | Per build, minutes |
| **Co-pilot** | Chrome side panel for the tester, plus an optional AI agent that follows the session with the code open and sends hints | Tester + [`agent/COPILOT.md`](agent/COPILOT.md) | Every session, live, on any URL |

What the tester sees while testing:

- every touch point on the current screen marked **never tested / crawler only / tested / done by you / try now** (tested, but never right after what you just did), and outlined on the page;
- "**Scenarios in progress**: *Coupon outlives the item it was applied to*, 2 of 5 steps done: ✓ Press Apply coupon, ✓ Press Remove, ➜ Open Continue shopping, 4 Press Add to cart, 5 Open Cart. Why: `removeLine()` nulls `coupon.lineId`… Watch for: a blank cart";
- "**Something went wrong**": the JS error or failed request the moment it happens, with the steps and a copy-ready bug report;
- next to each touch point, **what else it may change** ("May also change: Cart, Checkout"), and a *check the effect* reminder until they have looked;
- **their own path**, step by step: copy exact steps at any point for a ticket, add a note, or **return to any earlier point** (the tool presses their recorded steps again and hands over only for typing);
- **where next**: the nearest places with something untested and the sequences nobody has finished, with the way there, and *Guide me*;
- **things to try** on single controls, written from the code behind them ("enter `1e3` as the balance: the check lets it through, the next step reads 13"), including *press it twice quickly* where nothing blocks a second press;
- **combinations** for forms: every value with every value of every other control, in the fewest rows;
- **changed in this build**: the controls whose code differs from the last tested build, first;
- **report a bug** with one line: steps, requests, errors, what the code says, a picture and a replayable session come with it, and the next tester on that control is warned;
- **who else is testing right now**, and what they already pressed on this screen;
- **scenarios covered: n/N** for the whole app, a finite list that can reach 100%: every touch point, every cause → effect check, every screen variant, every thing to try, every combination, every journey, every risky sequence, counted once per role that can reach it.

TapGraph does not test for anyone and does not decide what is a bug. It makes sure a human tester can cover everything and never loses their place.

Full guide: **[docs/COPILOT.md](docs/COPILOT.md)**.

## See it work (3 minutes)

```bash
npm install
npm test          # 43 tests, including a real-browser run of the side panel on the demo shop
npm run demo      # crawls the demo shop, records a happy-path test, builds map + charters + report
```

The demo shop (`examples/demo-app/`) has two planted flow bugs that its happy-path Playwright test passes straight over. The crawler finds both from the outside. The code model (`examples/demo-app/expected-model.json`) names both as hazards from reading the source, plus two more that never throw an error, so no crawler would report them as bugs. In the side-panel test, a tester who follows the co-pilot's "next" steps hits the first bug and gets the report.

```
screens      7/13 tested (54%)        code model: 16/62 scenarios covered
actions      7/102 tested (7%)                    9/23 touch points, 0/3 journeys, 0/4 risky sequences
sequences    6/986 tested (1%)                    0/3 things to try, 0/6 combinations

[high] JS error: Cannot read properties of undefined (reading 'price')
[high] Request failed after “Place order” on Checkout — POST /api/orders → 400
```

## Use it on your app

```bash
# once: the agent reads the code (see docs/COPILOT.md for the Claude Code steps)
npx tapgraph code-scan .                       # inventory + resumable work queue
#   ... agent follows agent/SETUP.md ...       → expected-model.json

# per build: the map
npx tapgraph login https://staging.example.com -o state.json          # sign in by hand once
npx tapgraph crawl https://staging.example.com --storage-state state.json --max-actions 600 -o traces/crawl.json
npx tapgraph build traces/*.json -o graph.json
npx tapgraph minimise graph.json --url https://staging.example.com     # errors the crawler hit: 40 recorded steps become the few that matter

# every build: what changed, in testers' terms; and the sign-off sheet afterwards
npx tapgraph changed --since v2.13.0
npx tapgraph signoff graph.json --model expected-model.json --changed .tapgraph/changed.json --require changed=100,critical=100

# every session: the co-pilot (add --host 0.0.0.0 --token <secret> for a whole team on one hub)
npx tapgraph serve --map graph.json --model expected-model.json --changed .tapgraph/changed.json --traces traces
#   Chrome: load extension/ unpacked → side panel → Connect → Start
#   optional agent: claude mcp add --scope project tapgraph -- npx tapgraph mcp ; then /tapgraph-copilot

# reports
npx tapgraph gaps graph.json --model expected-model.json     # code vs covered
npx tapgraph suggest graph.json -o charters.md               # walks for manual QA
npx tapgraph view graph.json --model expected-model.json -o report.html   # map + Scenarios tab (--offline to inline libs)
npx tapgraph diff last-release/graph.json graph.json         # flow changes between builds
```

Needs Node 20+ and Chrome or Chromium (`npx playwright install chromium`, an installed Chrome, or `TAPGRAPH_CHROME=/path/to/chrome`).

Record what your existing Playwright tests cover, so testers do not redo it:

```js
import { attachRecorder } from 'tapgraph/playwright';
const rec = await attachRecorder(context, { baseUrl });   // before the first page.goto
// ... the test, unchanged ...
await rec.save('traces/checkout.spec.json', page);
```

## What the numbers mean

| Level | Question | Blind spot it removes |
|---|---|---|
| Screens | Has a tester seen this screen? | — |
| Actions | Has each touch point been used from each screen? | roughly what E2E coverage tells you |
| Sequences | Has each action been tried right after each other action? | **flow bugs** |
| Risky sequences | Have the orders the code flags as dangerous been walked? | flow bugs, prioritised |

Only people and tests count as *tested*. The crawler and the code model never do: one has no idea what correct looks like, the other never ran anything.

## Privacy

The recorder stores element roles and names, URLs, and request method + path. It never stores what is typed into fields. The agent sees that structured view only, never pixels or keystrokes; when it needs a login it asks the tester. The hub listens on `127.0.0.1` only.

## Status

v0.7, working prototype. Everything above runs and is covered by 43 tests on the bundled demo app, 7 of them in a real browser.

It has been run on a real product it does not control, [Actual Budget](https://github.com/actualbudget/actual) (2.5 lakh lines), three times over:

1. **The whole chain** ([trial](docs/trials/2026-12-11-actual-budget.md)): agents read the code (65 screens, about 1,850 touch points, 30 journeys, 174 risky sequences), the crawler mapped the running app, a scripted tester worked in it with the side panel, an agent followed over MCP.
2. **Are the risky sequences real?** ([hazard check](docs/trials/2026-12-12-hazard-check.md)) Eleven were tried in the running app with scripts. All eleven behaved as the code-reading pass said; nine look like defects. Seven "things to try" were tried too: five did exactly what was predicted, the other two exposed a different flaw.
3. **v0.6 on the server-backed app** ([second run](docs/trials/2026-12-12-v06-on-actual.md)): sign-in, probes in a dialog, a bug filed from the panel, Guide me, the sign-off sheet.

Each run broke things, and each write-up lists what was fixed and what is still wrong.

What none of this shows: only 26 of the 174 risky sequences were looked at and 11 tried; the agents skimmed part of the code they were given; **the testers were scripts**. Still never done: a QA person using it for a working session, and Claude Code as the co-pilot. Details: [docs/ROADMAP.md](docs/ROADMAP.md).

## Repository guide

| Path | What |
|---|---|
| `extension/` | Chrome side panel + recorder |
| `agent/` | playbooks for the AI agent: codebase setup, live co-pilot |
| `src/agent/page-agent.js` | runs inside the page: describes touch points, records actions, draws outlines |
| `src/core/` | state identity, graph, coverage, charters, diff, code-model comparison, live advice, where-next guide, sign-off (runs in Node and in the extension) |
| `src/crawler/`, `src/playwright/` | explorer, Playwright recorder |
| `src/server/` | local hub and MCP server |
| `src/setup/` | codebase inventory and work queue; changed files → changed screens |
| `src/viewer/` | HTML map |
| `examples/demo-app/` | demo shop with planted flow bugs and its code model |
| `docs/` | [co-pilot guide](docs/COPILOT.md), [vision](docs/VISION.md), [architecture](docs/ARCHITECTURE.md), [code model format](docs/EXPECTED-MODEL.md), [config](docs/CONFIG.md), [roadmap](docs/ROADMAP.md), [decisions](docs/DECISIONS.md) |
| `docs/trials/` | what happened when the tool met real software, including what is still wrong |
| `docs/prompts/` | the owner's briefs verbatim, the build log, and paste-ready prompts to continue the build with no other context |
| `AGENTS.md` | rules for anyone (person or agent) changing this repo |

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md), the [code of conduct](CODE_OF_CONDUCT.md) and [SECURITY.md](SECURITY.md). Trials on real applications are the most useful contribution right now.

## License

[MIT](LICENSE).
