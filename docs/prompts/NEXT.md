# What to do next

*Last updated 2026-12-11, after session 1 (v0.1).*

State of the project: the full pipeline works on the bundled demo and is tested. It has never been run on a real app. Recipes for findings are too long to hand to a developer.

**Next task: `tasks/01-minimise-recipes.md`.** Open a fresh agent session in the repo root and paste that file.

If the owner has a real staging app available now, do `tasks/02-real-app-trial.md` first instead: real-world feedback outranks everything else on the roadmap.

Before starting any task:

```bash
npm install && npm test        # must be green before you change anything
```

Read `AGENTS.md` for the rules, especially: traces are the source of truth, the crawler never counts as tested, and after any change to fingerprinting or crawling the demo must still find both planted bugs.
