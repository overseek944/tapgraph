# Task 04 — First real session: code model, map and co-pilot on a real app

Fill in before starting:

- App repository (local path): `__________`
- Staging URL: `__________`
- How the tester logs in (they will do it themselves): `__________`

Paste everything below into a fresh agent session opened at the TapGraph repo root.

---

You are continuing TapGraph, a co-pilot for manual QA. Read `AGENTS.md`, `README.md`, `docs/COPILOT.md` and `docs/ARCHITECTURE.md` first. So far everything has run only against the 9-screen demo. Your job is to take it through one real application end to end and fix the tool wherever reality disagrees with it.

**Part A — Code model.**

1. In the app repo: `npx tapgraph code-scan .` Record totals and how long each later stage takes.
2. Follow `agent/SETUP.md` yourself for the first five units. Then stop and review: were the part files good? Was anything in the playbook unclear, missing or wrong for this framework? Fix `agent/SETUP.md` and `src/setup/scan.js` (route patterns for this stack) before continuing.
3. Finish the queue (use sub-agents per unit if available), merge, do the cross-cutting pass.
4. Spot-check: 10 random screens and 10 random hazards against the code. Report the error rate honestly.

**Part B — Map.** Crawl staging with a small budget, then a large one. Safety first: extend `deny` for anything destructive or externally visible. Note every state-abstraction problem (see `docs/CONFIG.md`) and fix defaults where they are wrong.

**Part C — Live session with a human.** Start `tapgraph serve`, register `tapgraph mcp` with Claude Code, run `agent/COPILOT.md`. Ask the tester to test for 30–60 minutes with the side panel. Afterwards collect, from the tester: which hints helped, which were noise, what they wanted and did not get, anything the panel got wrong about where they were. From the traces: how many model touch points matched runtime labels, how many did not and why.

**Deliver.**

- `docs/trials/<app-name>.md`: numbers, timings, every problem, every fix, tester feedback verbatim, what is still wrong. No credentials, no personal data.
- Fixes in the tool, each with a synthetic test in `test/core.test.js`.
- Updated `agent/SETUP.md`, `agent/COPILOT.md`, `docs/COPILOT.md` where they were wrong.

**When done.** Update `docs/ROADMAP.md` (re-order by what hurt most), `docs/DECISIONS.md`, `docs/prompts/01-build-log.md`, and rewrite `docs/prompts/NEXT.md`.
