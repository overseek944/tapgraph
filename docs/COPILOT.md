# The co-pilot: tester and agent working together

The tester tests. Beside them, in Chrome's side panel, TapGraph follows every action and what the app did back, and answers three questions all the time:

- **Where am I, and has anyone tested this?** Each touch point on the current screen is marked: never tested, crawler only, tested, done by you, or *try now* (tested, but never right after what you just did). Untested ones are outlined on the page itself.
- **What am I in the middle of?** Journeys and risky scenarios from the code model, every step numbered (done ✓, next ➜), and a checklist of what to look at.
- **Did something just break?** JS errors and failed requests appear at once with the exact steps and a copy-ready bug report.

It also keeps the tester's **journal**:

- **Your path**: every step in order, where it led, which request failed. *Copy* gives the exact steps up to any point, ready to paste into a ticket.
- **Add note** pins a remark to the moment ("total looks wrong").
- **Return here** takes the app back to any earlier point: it reloads the start page and presses the tester's own recorded steps again, visibly. When a step was typing (which is never recorded), it outlines the field and waits for the tester to fill it in and press Continue. An app that remembers what you did (still signed in, the record already exists) will not show the first steps again; the panel then carries on from the latest step whose result is already on screen, and says which steps it skipped. If it cannot find its place, it stops and says where. The restart is noted in the journal.

- **Open a saved path…** loads a trace a teammate exported and offers the same *Return here* on their steps. A bug report with the trace attached is its own reproduction.
- **Which situation is this?** When the code model lists variants of a screen (empty, with data, error, permission-limited), the panel shows them as chips; the tester ticks the one in front of them. Each variant is a scenario.
- If something is **covering the page** (a loader, a cookie wall), the panel says so and does not list what is underneath.

And next to each touch point it says what else that action reaches: **"May also change: Cart, Checkout"**, with a *check the effect* reminder that stays open until the tester has looked.

Since v0.6 it also answers **"what now?"**:

- **Where next.** The nearest places with something untested and the sequences nobody has finished, each with how far away it is. *Guide me* pins one and shows the route as steps (actions somebody really took; where nobody has been, the route the code suggests, marked as such). It un-pins itself on arrival.
- **Try: …** under a control: things worth trying on that one control, written from the code behind it ("enter `1e3` as the balance: the check uses `parseFloat`, the next step strips the `e`"). Includes *press it twice quickly* where the code has no guard against a second press. The tester presses *Tried it*.
- **Combinations to try.** For a form with selects and switches: the fewest rows in which every value meets every value of every other control. The tester sets the form like a row, submits, ticks it.
- **CHANGED IN THIS BUILD** on controls whose code differs from the last tested build (`tapgraph changed`), listed first, and counted separately until someone presses them again.
- **Report a bug.** One line from the tester. The report carries the steps, the requests and errors around the last step, what the code says about the control, a picture of the page and the recorded session, which a colleague can open and replay with *Return here*. The bug also goes into the team map: the next tester on that control sees "bug reported here".
- **Testing right now.** With a shared hub: who else is testing, on which screen, and which controls on your screen a teammate already pressed.
- **Layouts.** When the code model says which controls exist only in the narrow or the wide layout, a click in one no longer counts for the other, and the panel says how much is waiting in the layout you are not in.

An AI agent with the codebase open can follow the same session and send hints that only the code can justify.

```
 one-time, hours            every build, minutes           every test session, live
┌────────────────────┐    ┌───────────────────────┐    ┌──────────────────────────────────┐
│ agent reads the    │    │ crawler + recorded     │    │ tester in Chrome + side panel     │
│ codebase           │    │ Playwright tests       │    │        │  events                  │
│ → expected-model   │    │ → graph.json (the map) │    │        ▼                          │
└────────────────────┘    └───────────────────────┘    │  tapgraph serve  ◄── tapgraph mcp │
          │                          │                  │        ▲   hints      ▲           │
          └──────────────────────────┴──────────────►   │  side panel     Claude Code      │
                                                        │                 (code open)      │
                                                        └──────────────────────────────────┘
```

## Setup, once per application

Anyone on the team can do this. You need Node 20+, Chrome, and the app's repository.

**1. Let an agent read the codebase** (hours to days for a very large codebase; it is resumable and can run in parallel).

```bash
cd your-app
npm i -D github:overseek944/tapgraph        # or clone TapGraph next to the app
npx tapgraph code-scan .                    # inventory + work queue under .tapgraph/setup/
```

Open Claude Code in the app repository (a normal Claude subscription is enough) and give it `agent/SETUP.md` from TapGraph as the task; if you copy `.claude/commands/` from TapGraph into the app repo, that is `/tapgraph-setup`. It works through the queue (screens first, then components, logic, server), then through one small cross-cutting item per piece of shared state, and writes `expected-model.json`. Stop any time; `npx tapgraph setup status` shows progress and the next session continues where it left off. For very large codebases run several sessions at once; units are independent. After code changes, `code-scan` again: only the units whose files changed go back into the queue.

**2. Build the map of the running app** (optional but recommended; repeat per build).

```bash
npx tapgraph login https://staging.your-app.com -o state.json     # sign in by hand once; keep state.json out of git
npx tapgraph crawl https://staging.your-app.com --storage-state state.json --role admin \
     --reset-url https://staging.your-app.com/test/reset --max-actions 600 -o traces/crawl-admin.json
npx tapgraph build traces/*.json -o graph.json
```

**3. Install the side panel.** `chrome://extensions` → Developer mode → Load unpacked → TapGraph's `extension/` folder. Pin it. Clicking its icon opens the side panel.

`--setup file.mjs` runs your own login or seeding script in every fresh crawler session instead of a saved login (example: `examples/demo-app/crawl-setup.mjs`). `--reset-url` is optional; without it, data the crawler creates on the server stays there.

## Every test session

**Tester alone (no agent, no server).** Open the side panel → *Settings* → **Load map…** (`graph.json`) and **Load code model…** (`expected-model.json`) once; they are remembered. Enter the **role** you are signed in as: scenarios are counted once per role that can reach them, so the same button pressed as admin and as member are two ticks. Open the app, press **Start**, test. Press **Export trace** at the end and put the file in the team's `traces/` folder.

**Tester + agent.**

```bash
# terminal 1, in the app repo: the hub. Saves every session to traces/ by itself.
npx tapgraph serve --map graph.json --model expected-model.json --traces traces

# once: tell Claude Code about the MCP server (writes .mcp.json in the app repo)
claude mcp add --scope project tapgraph -- npx tapgraph mcp

# terminal 2, in the app repo: the agent
claude            # then: /tapgraph-copilot   (or paste agent/COPILOT.md)
```

In the side panel: *Settings* → **Connect** (default `http://127.0.0.1:7717`; this also loads the map and model) → **Start**. Hints from the agent appear at the top of the panel as a **Co-pilot suggestion**: numbered steps to do and a checklist of what to look at.

The panel only records the site you pressed **Start** on. Press Start on a tab that is not the site the map was made on and it asks first; a recorded tab that wanders to another site shows *Not recording this page* until it comes back.

After sessions: `npx tapgraph build traces/*.json -o graph.json` folds everyone's sessions into the map; the next tester sees less red.

**A whole team on one hub.**

```bash
# on a machine everyone can reach; the token is the only thing standing between the network and your sessions
npx tapgraph serve --map graph.json --model expected-model.json --traces traces --host 0.0.0.0 --token "$(openssl rand -hex 16)"
```

Each tester enters the server address and the token in the side panel and presses Connect. Everyone's sessions count at once; the panel shows who is where. The agent uses `team` to see all sessions and can send a hint to one tester (`session`) or to all. Without `--token` the hub refuses to listen on anything but this computer.

## Every build

```bash
npx tapgraph changed --since v2.13.0                       # in the app repo: what this build changed, as screens and controls
npx tapgraph serve --map graph.json --model expected-model.json --changed .tapgraph/changed.json
# ... testers test; the panel leads them to what changed first ...
npx tapgraph build traces/*.json -o graph.json
npx tapgraph signoff graph.json --model expected-model.json --changed .tapgraph/changed.json --require changed=100,critical=100 -o signoff.md
```

`signoff` writes the sheet a QA lead is asked for before a release: what changed and was tested again, critical journeys, high-risk sequences, what testers reported, who tested. It exits with 1 when a required percentage is missed, so it can gate a release. It is not a verdict on quality: "done" means exercised, not checked.

The change list is precise where the code model names its files (`source` on screens and components). Where it does not, a changed file marks its whole unit: too many controls, never too few.

## Credentials and private data

- The recorder never captures what is typed into fields. It records element roles and names, URLs, and request method + path.
- The agent cannot see the screen as pixels and cannot type. When a step needs a login, a second account or a test card, it asks in a hint and the tester does it in the page.
- `tapgraph serve` listens on `127.0.0.1` only unless you give it `--host` **and** `--token`, and refuses browser requests that do not come from an extension.
- *Report a bug* takes a picture of the page. That picture can show what is typed in fields. It is taken only when the tester presses *Save report*, goes into a file the tester downloads, and is never part of the recorded session.
- Works on any URL the tester can open, including production. On production, remember that element names and URLs can themselves contain personal data (a customer name in a link); traces stay on the tester's machine unless you share them.

## What works today and what does not

Works (tested in a real browser, see `test/e2e.test.js`): live statuses, on-page outlines, journeys and risky sequences in progress, error detection with steps, Where next and Guide me, things to try, combinations, bug reports with screenshot, Return here, saved paths, the team view against a token-protected hub, map and model loading, hub, MCP tools.

Tried on a real product (`docs/trials/`): the whole chain on Actual Budget, a 2.5-lakh-line app, including code reading by agents. Risky sequences written from its code were then tried in the running app: every one that could be set up behaved as described (`docs/trials/2026-12-12-hazard-check.md`).

Not yet:

- **No QA person has used it for a working session.** The testers so far were scripts.
- **Claude Code has not been the co-pilot.** It could not be signed in where this was built; the MCP link is tested with a scripted client and was driven by hand in the trial.
- The agent cannot act in the tester's browser (no "agent, you try the next five"). This is deliberate for now: see `docs/DECISIONS.md`.
- *Return here* replays in the browser only. It cannot undo what earlier steps did on the server (an order already placed stays placed). When the app is already past the first steps it carries on from there and says so.
- Variants, things to try and combinations are ticked by the tester, not recognised automatically (field values are never recorded).
- A shared hub has a token, not user accounts: anyone with the token sees every session on it.
- One tab per session. iframes, shadow DOM, canvas apps, drag and drop and hover menus are not captured.
- Sessions older than the current one stay in extension storage until cleared; export after each session or use the hub.
