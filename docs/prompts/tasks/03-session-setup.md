# Task 03 — Auth and session setup for the crawler

Paste everything below into a fresh agent session opened at the repo root.

---

You are continuing TapGraph. Read `AGENTS.md`, `docs/ARCHITECTURE.md`, and `src/crawler/explore.js`.

**Problem.** The crawler always starts logged out in an empty browser context, and it cannot reset server-side state between sessions. Real apps need a logged-in start, sometimes several roles, and a clean backend per session, otherwise recipes stop being reproducible.

**Build.**

1. Config keys (document them in `docs/CONFIG.md`):
   - `storageState`: path to a Playwright storage-state file; every fresh context starts from it.
   - `setup`: path to an ES module exporting `async function setup({ context, page, baseUrl })`, run after each fresh context is created and before the first navigation (log in through the UI, seed data, dismiss a cookie banner). Its actions are not recorded.
   - `resetUrl`: a URL the crawler requests (POST) before each fresh session to reset backend state. Optional `resetScript` as a module alternative.
   - `roles`: `{ "admin": { storageState, setup }, "member": { ... } }`. `tapgraph crawl --role admin` crawls as one role; the trace's `meta.role` records it.
2. A helper command `tapgraph login <url> -o state.json` that opens a headed browser, lets a person log in by hand, and saves the storage state when they close the window.
3. The graph keeps roles apart where it matters: add `meta.role` to the fine-state identity (not to the screen identity), and show per-role coverage in `summaryText` when more than one role is present.
4. Add a login to the demo shop that survives reloads (cookie or localStorage) and a reset endpoint, so this can be tested.

**Verify.** New e2e tests: crawl the demo starting signed in via `storageState`; crawl with a `setup` module; confirm `resetUrl` is hit once per session. `npm test` and `npm run demo` still pass and the demo still finds both planted bugs.

**When done.** Update `docs/ROADMAP.md`, `docs/DECISIONS.md`, `docs/prompts/01-build-log.md`, `docs/prompts/NEXT.md`.
