# Build log

Append-only. One section per working session: what was asked, what was built, what went wrong, what was learned.

## Session 1 — 2026-12-11 — v0.1 from nothing

**Asked**: see `00-original-brief.md`.

**Built, in this order**

1. Page agent (`src/agent/page-agent.js`): snapshot of touch points, settle, recording.
2. Fingerprint, graph builder, coverage, charters, diff, report (`src/core/`).
3. Crawler (`src/crawler/explore.js`), Playwright recorder, CLI, viewer.
4. Demo shop with two planted flow bugs (`examples/demo-app/`), demo runner.
5. Chrome extension recorder.
6. Tests, docs, prompts.

**What the first demo runs showed, and the fixes** (each is also in `docs/DECISIONS.md`)

| Symptom | Cause | Fix |
|---|---|---|
| Crawler never got past the sign-in page | Header button and form button were both `button|Sign in`; the crawler kept pressing the header one | Same role+name in a different structure gets its own key (`~2`) |
| Two "Products" states | `/` and `/#/` were different routes | An empty hash route is the same route |
| Playwright trace had actions "leading" to the screen they started on | Test clicked again before the settle timer emitted a snapshot | Next action's `before` snapshot is the previous action's result |
| "Cart link leads to different places" on every screen | All numbers were normalised to `#`, merging empty and non-empty cart | Zero stays `0` |
| 29 states for a 9-screen app, budget exhausted before checkout | Site chrome (signed in/out, cart count) multiplied every screen | Screen/context split; crawler keeps the full identity |
| Charters started with "click Cart (1)" on an empty cart, or with Back | Planned on the screen graph, which forgets context | Plan on the fine graph; Back only after a forward step; only the usual outcome of ambiguous actions |
| Crawler "gave up" on the signed-in cart | Map-based path back to it did not work because of hidden state | Fresh session + replay the recorded recipe |
| Eight copies of the same JS error finding | One finding per transition | Group by error message |
| Failed request reported twice | Chrome logs a console error for every 4xx | Drop "Failed to load resource" console lines; the request event covers it |
| Map unreadable | Every header link and every Back was an edge | Hide site-wide navigation and Back by default; never hide edges with findings |

**Result on the demo** (600-action crawl + one happy-path test): 12 screens, 96 actions, 928 sequences; the happy path covers 7 actions and 6 sequences; the crawler finds both planted bugs (JS error reading `price`; `POST /api/orders → 400` after Place order → Back → Place order).

**Not done / known weak**

- Recipes are long (27–43 steps). Minimisation is roadmap item 1.
- Only ever run against the demo app.
- The viewer was checked in a headless screenshot with libraries inlined (the build sandbox blocks CDNs); the CDN build is the same file with script tags.
- The extension was tested by driving its service worker from Playwright in Chrome for Testing 158, not by a human clicking the popup.

**Environment notes for agents**

- The sandbox had Chrome for Testing at `/usr/bin/google-chrome`; `launchBrowser()` falls back to it. Elsewhere use `npx playwright install chromium`.
- CDNs were blocked in the sandbox; use `tapgraph view --offline` to look at reports there.
- `npm run demo` takes about 2.5 minutes at 600 actions.
