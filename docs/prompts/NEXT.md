# What to do next

*Last updated 2026-12-12, after v0.6.*

State of the project: the tool has been run three times on a real product it does not control, and the question "are the code-derived risky sequences real?" has a first answer: the 11 that could be tried were (`docs/trials/2026-12-12-hazard-check.md`). The live side now also guides (Where next), proposes inputs (things to try, combinations), knows what changed in a build, files bug reports and serves a team.

What has still never happened, in order of how much it matters:

1. **A human tester** using the side panel for a working session. Everything about wording, length and order of the panel is a guess until then. `tasks/04-first-real-session.md` (needs the owner).
2. **Claude Code as the co-pilot** (`/tapgraph-copilot`). Needs a signed-in CLI.
3. **A re-read of a codebase with the current playbook.** The Actual model predates half of what the playbook now asks for.

Without the owner, the most valuable next tasks:

1. `tapgraph minimise` has shortened one real recipe (a request failure, no history needed). It has not met a real error that depends on earlier steps, or one whose replay needs data an earlier run created (`--reset-url` and `--setup` are passed through for that).
2. Read the whole of Actual again with the corrected playbook (three units were re-read as a sample; see the build log) and compare hazards with the first read.
3. Finish `tasks/05-verify-hazards.md` for the medium-risk sample (6 need only a long scripted setup).

**Before the repository is made public**: read "Open questions for the owner" in `docs/ROADMAP.md`. One item there is not optional.

```bash
npm install && npm test        # 42 tests; must be green before you change anything
```

Read `AGENTS.md` for the rules.
