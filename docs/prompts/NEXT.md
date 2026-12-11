# What to do next

*Last updated 2026-12-11, after v0.5.*

State of the project: the whole pipeline has run once on a real product that this project does not control (`docs/trials/2026-12-11-actual-budget.md`), with agents doing the code reading, and the tool was reworked from what broke. What has still never happened:

1. **A human tester** using the side panel for a working session, and saying what helped and what was noise.
2. **Claude Code as the co-pilot** (`/tapgraph-copilot`). The MCP link is tested with a scripted client and was driven by hand in the trial.
3. **Anyone checking a hazard.** 174 were written for Actual; none was tried.

**Next task: `tasks/04-first-real-session.md`** (needs the owner: an application, a staging URL, a tester for an hour, a signed-in Claude Code).

If that is not available, these do not need the owner and are the most valuable, in order:

1. `tasks/05-verify-hazards.md`: take the 11 high-risk hazards from the Actual trial, try each by hand or with a script, and record how many are real. This is the number that says whether stage 3 is worth its tokens.
2. Alternatives in the model (a wide and a narrow menu, an old and a new sidebar) so that one click does not tick both. See "What is still wrong" 4 and 5 in the trial.
3. A `notRead` report: `tapgraph setup status` should say how much of the code the agents admit they did not read.

```bash
npm install && npm test        # 31 tests; must be green before you change anything
```

Read `AGENTS.md` for the rules.
