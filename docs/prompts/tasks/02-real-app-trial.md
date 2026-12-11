# Task 02 — First trial on a real app

Paste everything below into a fresh agent session opened at the repo root. Fill in the two blanks first.

- App under test (staging URL): `__________`
- How to log in (test account, or "no login"): `__________`

---

You are continuing TapGraph. Read `AGENTS.md`, `docs/ARCHITECTURE.md` and `docs/CONFIG.md` first. So far the tool has only been run against the 9-screen demo in `examples/demo-app/`. Your job is to run it against the real app named above, find where it falls short, and fix the tool (not just the config) wherever the default behaviour is unreasonable.

**Safety.** Staging only. Before crawling, read the app's visible labels on the first few screens and extend `deny` in a `tapgraph.config.json` for anything destructive or externally visible (delete, pay, send, invite, publish). If you are unsure whether an action is safe, deny it and list it in your report.

**Steps.**

1. Crawl with a small budget first (`--max-actions 80 --headed` if you can watch). Then 400+.
2. `tapgraph build`, `report`, `view`. Look at the states. For each of these, write down what you saw and what you changed:
   - Are there many states that a human would call the same screen? (state explosion → `ignore`, `collapse`, or a fix in `src/core/fingerprint.js`)
   - Are there states that merge clearly different situations? (too coarse)
   - Are state labels understandable?
   - Did the crawler get stuck (login, required form values, cookie banner, modal)?
   - Are "varying outcome" findings real, or artefacts of the abstraction?
3. Record one real Playwright test with `attachRecorder` and one manual session with the extension; confirm both show up as tested on the map and that their actions line up with the crawler's (same state ids).
4. Fix what is broken in the tool. Every fix gets a synthetic test in `test/core.test.js` that reproduces the situation without the real app.

**Deliver.**

- `docs/trials/<app-name>.md`: app type (SPA/server-rendered, framework if visible), numbers (states, actions, crawl time), every problem found, what fixed it, what is still wrong. No credentials, no personal data, no screenshots of real user data.
- The app's `tapgraph.config.json` under `docs/trials/` as an example.
- Updated defaults and docs where a default was wrong.

**When done.** Update `docs/ROADMAP.md` (re-order "Next" based on what hurt most), `docs/DECISIONS.md`, `docs/prompts/01-build-log.md`, and `docs/prompts/NEXT.md`.
