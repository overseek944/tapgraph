# What to do next

*Last updated 2026-12-11, after v0.4.*

State of the project: every part works and is tested on the bundled demo; the scanner and the crawler have each been checked once against real third-party software and reworked (`docs/trials/`). Two things have still never happened and nothing else matters as much:

1. An AI agent reading a large real codebase with `agent/SETUP.md`.
2. A human tester using the side panel on a real product, with Claude Code following through `tapgraph mcp`.

**Next task: `tasks/04-first-real-session.md`.** It needs the owner: the app repository, a staging URL, a tester for an hour, and a signed-in Claude Code.

If that is not available yet, the open items in `docs/ROADMAP.md` under "Next" are independent of it.

```bash
npm install && npm test        # 28 tests; must be green before you change anything
```

Read `AGENTS.md` for the rules.
