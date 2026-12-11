# What to do next

*Last updated 2026-12-11, after v0.2 (the co-pilot).*

State of the project: the full loop works on the bundled demo and is tested: code model → map → live side panel → hub → MCP tools. Nothing has been run on a real application or with a real agent in the loop yet. That is now the only thing that matters.

**Next task: `tasks/04-first-real-session.md`.** It needs the owner: a real app repository, a staging URL, and a tester for an hour.

If no real app is available yet, do `tasks/01-minimise-recipes.md` (shorter reproduction recipes) or `tasks/03-session-setup.md` (crawler login).

Before starting any task:

```bash
npm install && npm test        # must be green before you change anything
```

Read `AGENTS.md` for the rules.
