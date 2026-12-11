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
- "**You are in the middle of**: *Coupon outlives the item it was applied to*, 2/5. Next: press Continue shopping. Why: `removeLine()` nulls `coupon.lineId`… Watch for: a blank cart";
- "**Something went wrong**": the JS error or failed request the moment it happens, with the steps and a copy-ready bug report;
- next to each touch point, **what else it may change** ("May also change: Cart, Checkout"), and a *check the effect* reminder until they have looked;
- **their own path**, step by step: copy exact steps at any point for a ticket, add a note, or **return to any earlier point** (the tool presses their recorded steps again and hands over only for typing);
- **scenarios covered: n/N** for the whole app, a finite list that can reach 100%: every touch point, every cause → effect check, every screen variant, every journey, every risky sequence, counted once per role that can reach it.

TapGraph does not test for anyone and does not decide what is a bug. It makes sure a human tester can cover everything and never loses their place.

Full guide: **[docs/COPILOT.md](docs/COPILOT.md)**.

## See it work (3 minutes)

```bash
npm install
npm test          # 31 tests, including a real-browser run of the side panel on the demo shop
npm run demo      # crawls the demo shop, records a happy-path test, builds map + charters + report
```

The demo shop (`examples/demo-app/`) has two planted flow bugs that its happy-path Playwright test passes straight over. The crawler finds both from the outside. The code model (`examples/demo-app/expected-model.json`) names both as hazards from reading the source, plus two more that never throw an error, so no crawler would report them as bugs. In the side-panel test, a tester who follows the co-pilot's "next" steps hits the first bug and gets the report.

```
screens      7/12 tested (58%)        code model: 6/18 touch points tested
actions      7/96 tested (7%)                     0/3 journeys, 0/4 risky sequences
sequences    6/928 tested (1%)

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

# every session: the co-pilot
npx tapgraph serve --map graph.json --model expected-model.json --traces traces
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

v0.5, working prototype. Everything above runs and is covered by 31 tests on the bundled demo app.

It has been run once, end to end, on a real product it does not control: [Actual Budget](https://github.com/actualbudget/actual), 2.5 lakh lines. Agents read the code and produced 65 screens, 1,795 touch points, 30 journeys and 174 hazards; the crawler mapped the running app; a scripted tester worked in it with the side panel while an agent followed over MCP. Fourteen things broke and were fixed, and nine are still wrong. Both lists, with numbers and the model itself, are in [docs/trials/2026-12-11-actual-budget.md](docs/trials/2026-12-11-actual-budget.md). An earlier check of the scanner and crawler alone is in [the first trial](docs/trials/2026-12-11-real-world-checks.md).

What that trial does **not** show: the hazards are hypotheses from reading code and none was reproduced; the agents skimmed part of the code they were given; the tester was a script. Still never done: a QA person using it for a working session, and Claude Code as the co-pilot. Details: [docs/ROADMAP.md](docs/ROADMAP.md).

## Repository guide

| Path | What |
|---|---|
| `extension/` | Chrome side panel + recorder |
| `agent/` | playbooks for the AI agent: codebase setup, live co-pilot |
| `src/agent/page-agent.js` | runs inside the page: describes touch points, records actions, draws outlines |
| `src/core/` | state identity, graph, coverage, charters, diff, code-model comparison, live advice (runs in Node and in the extension) |
| `src/crawler/`, `src/playwright/` | explorer, Playwright recorder |
| `src/server/` | local hub and MCP server |
| `src/setup/` | codebase inventory and work queue |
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
