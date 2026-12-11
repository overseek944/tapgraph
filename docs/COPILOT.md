# The co-pilot: tester and agent working together

The tester tests. Beside them, in Chrome's side panel, TapGraph follows every action and what the app did back, and answers three questions all the time:

- **Where am I, and has anyone tested this?** Each touch point on the current screen is marked: never tested, crawler only, tested, done by you, or *try now* (tested, but never right after what you just did). Untested ones are outlined on the page itself.
- **What am I in the middle of?** Journeys and risky sequences from the code model, with the next step and what to watch for.
- **Did something just break?** JS errors and failed requests appear at once with the exact steps and a copy-ready bug report.

It also keeps the tester's **journal**:

- **Your path**: every step in order, where it led, which request failed. *Copy* gives the exact steps up to any point, ready to paste into a ticket.
- **Add note** pins a remark to the moment ("total looks wrong").
- **Return here** takes the app back to any earlier point: it reloads the start page and presses the tester's own recorded steps again, visibly. When a step was typing (which is never recorded), it outlines the field and waits for the tester to fill it in and press Continue. An app that remembers what you did (still signed in, the record already exists) will not show the first steps again; the panel then carries on from the latest step whose result is already on screen, and says which steps it skipped. If it cannot find its place, it stops and says where. The restart is noted in the journal.

- **Open a saved path…** loads a trace a teammate exported and offers the same *Return here* on their steps. A bug report with the trace attached is its own reproduction.
- **Which situation is this?** When the code model lists variants of a screen (empty, with data, error, permission-limited), the panel shows them as chips; the tester ticks the one in front of them. Each variant is a scenario.
- If something is **covering the page** (a loader, a cookie wall), the panel says so and does not list what is underneath.

And next to each touch point it says what else that action reaches: **"May also change: Cart, Checkout"**, with a *check the effect* reminder that stays open until the tester has looked.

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

**Tester alone (no agent, no server).** Open the side panel → *Session, map and export* → **Load map…** (`graph.json`) and **Load code model…** (`expected-model.json`) once; they are remembered. Enter the **role** you are signed in as: scenarios are counted once per role that can reach them, so the same button pressed as admin and as member are two ticks. Open the app, press **Start**, test. Press **Export trace** at the end and put the file in the team's `traces/` folder.

**Tester + agent.**

```bash
# terminal 1, in the app repo: the hub. Saves every session to traces/ by itself.
npx tapgraph serve --map graph.json --model expected-model.json --traces traces

# once: tell Claude Code about the MCP server (writes .mcp.json in the app repo)
claude mcp add --scope project tapgraph -- npx tapgraph mcp

# terminal 2, in the app repo: the agent
claude            # then: /tapgraph-copilot   (or paste agent/COPILOT.md)
```

In the side panel: *Session, map and export* → **Connect** (default `http://127.0.0.1:7717`; this also loads the map and model) → **Start**. Hints from the agent appear in the panel under "Agent".

After sessions: `npx tapgraph build traces/*.json -o graph.json` folds everyone's sessions into the map; the next tester sees less red.

## Credentials and private data

- The recorder never captures what is typed into fields. It records element roles and names, URLs, and request method + path.
- The agent cannot see the screen as pixels and cannot type. When a step needs a login, a second account or a test card, it asks in a hint and the tester does it in the page.
- `tapgraph serve` listens on `127.0.0.1` only and refuses browser requests that do not come from an extension.
- Works on any URL the tester can open, including production. On production, remember that element names and URLs can themselves contain personal data (a customer name in a link); traces stay on the tester's machine unless you share them.

## What works today and what does not

Works (tested in a real browser, see `test/e2e.test.js`): live statuses, on-page outlines, journeys/hazards in progress, error detection with steps, map and model loading, hub, MCP tools.

Not yet:

- **The MCP link has been tested at protocol level only**, with a scripted client. It has not yet been run with Claude Code itself.
- **No agent has yet read a large codebase with the setup playbook.** The scanner and queue were run on a real 3.4-lakh-line product and reworked from what that showed (`docs/trials/`), but the reading itself has only been done on the demo. Expect to refine `agent/SETUP.md`.
- Claude Code could not be signed in where this was built, so the agent side has only been exercised with a scripted MCP client.
- The agent cannot act in the tester's browser (no "agent, you try the next five").
- *Return here* replays in the browser only. It cannot undo what earlier steps did on the server (an order already placed stays placed), and it starts from the session's first URL with whatever login the browser still has.
- Variants are ticked by the tester, not recognised automatically. Chains longer than the listed scenarios are not enumerated.
- One tab per session. iframes, shadow DOM, canvas apps, drag and drop and hover menus are not captured.
- Sessions older than the current one stay in extension storage until cleared; export after each session or use the hub.
