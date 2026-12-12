# Contributing to TapGraph

Thanks for looking. TapGraph is a co-pilot for manual QA; read the [README](README.md) and [docs/VISION.md](docs/VISION.md) first so changes pull in the same direction.

## Getting set up

```bash
git clone <this repo> && cd tapgraph
npm install
npm test            # 43 tests; browser tests need Chrome or `npx playwright-core install chromium`
npm run demo        # full pipeline on the bundled demo shop (about 2.5 minutes)
```

Node 20 or newer. No build step: plain ESM JavaScript with JSDoc types.

## Ground rules

They are in [AGENTS.md](AGENTS.md) and apply to people and AI agents alike. The ones that most often decide a review:

- **Traces are the source of truth; everything else is derived.** Old traces must keep building.
- **Only what a person or a test did in a running browser counts as tested.** The crawler and the code model never add to coverage.
- **Never capture what is typed into fields.** Nothing may click in a tester's browser unless they asked for it.
- **`src/core` runs in Node and in the extension.** No Node or browser APIs there; run `npm run sync:extension` after touching it or the page agent.
- **Every behaviour change gets a test** (`test/core.test.js` for logic with synthetic traces, `test/e2e.test.js` when a browser is involved).
- **After changes to fingerprinting, crawling or charters, run `npm run demo`** and check both planted bugs are still found.
- **Words a tester reads are plain**: screen, action, sequence, scenario. No graph theory in the UI.

## What helps most right now

1. **Trials on real applications.** Run it on your app and write up what broke, in the style of [docs/trials/](docs/trials/). Sanitise first: no credentials, customer data or private URLs.
2. **State recognition** (`src/core/fingerprint.js`): cases where one screen becomes many, or different situations merge. A failing synthetic test is the ideal report.
3. **Framework coverage in the scanner** (`src/setup/scan.js`): route patterns for stacks we miss.
4. **The playbooks** (`agent/SETUP.md`, `agent/COPILOT.md`): they are product. If an agent misread them, say how.

The ordered plan is [docs/ROADMAP.md](docs/ROADMAP.md).

## Pull requests

- One topic per PR. Say what a tester or a team gains.
- Update `docs/DECISIONS.md` for any non-obvious choice, and `docs/ROADMAP.md` if you finish or re-order something.
- `npm test` green. CI runs the same.

## Reporting bugs and ideas

Use the issue templates. For anything security-related, see [SECURITY.md](SECURITY.md) instead of a public issue.

## License

By contributing you agree that your contributions are licensed under the [MIT License](LICENSE).
