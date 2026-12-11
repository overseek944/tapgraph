# The co-pilot: tester and agent working together

The tester tests. Beside them, in Chrome's side panel, TapGraph follows every action and what the app did back, and answers three questions all the time:

- **Where am I, and has anyone tested this?** Each touch point on the current screen is marked: never tested, crawler only, tested, done by you, or *try now* (tested, but never right after what you just did). Untested ones are outlined on the page itself.
- **What am I in the middle of?** Journeys and risky sequences from the code model, with the next step and what to watch for.
- **Did something just break?** JS errors and failed requests appear at once with the exact steps and a copy-ready bug report.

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

**1. Let an agent read the codebase** (hours for a large codebase; it is resumable).

```bash
cd your-app
npm i -D github:overseek944/tapgraph        # or clone TapGraph next to the app
npx tapgraph code-scan .                    # inventory + work queue under .tapgraph/setup/
```

Open Claude Code in the app repository (a normal Claude subscription is enough) and give it `agent/SETUP.md` from TapGraph as the task; if you copy `.claude/commands/` from TapGraph into the app repo, that is `/tapgraph-setup`. It works through the queue and writes `expected-model.json`. Stop any time; `npx tapgraph setup status` shows progress and the next session continues where it left off. For very large codebases run several sessions on different units.

**2. Build the map of the running app** (optional but recommended; repeat per build).

```bash
npx tapgraph crawl https://staging.your-app.com --max-actions 600 -o traces/crawl.json
npx tapgraph build traces/*.json -o graph.json
```

**3. Install the side panel.** `chrome://extensions` → Developer mode → Load unpacked → TapGraph's `extension/` folder. Pin it. Clicking its icon opens the side panel.

## Every test session

**Tester alone (no agent, no server).** Open the side panel → *Session, map and export* → **Load map…** (`graph.json`) and **Load code model…** (`expected-model.json`) once; they are remembered. Open the app, press **Start**, test. Press **Export trace** at the end and put the file in the team's `traces/` folder.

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
- **The setup playbook has been run only on the 150-line demo app.** How good the model is on a huge codebase is unproven; expect to refine `agent/SETUP.md`.
- The agent cannot act in the tester's browser (no "agent, you try the next five"). The crawler can explore on its own but cannot log in yet.
- One tab per session. iframes, shadow DOM, canvas apps, drag and drop and hover menus are not captured.
- Sessions older than the current one stay in extension storage until cleared; export after each session or use the hub.
