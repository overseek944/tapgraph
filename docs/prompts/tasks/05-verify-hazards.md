# Task 05: find out how many hazards are real

**Why**: the code-reading pass wrote 174 hazards for Actual Budget (`docs/trials/actual-budget/expected-model.json.gz`). Each cites code and reads convincingly. None has been tried. If most are false alarms, testers will learn to ignore the panel, and stage 3 of the setup is not worth its cost. Nobody knows the ratio yet.

**Do**

1. Set up the trial as in `docs/trials/2026-12-11-actual-budget.md` ("Reproducing"). Use the pinned commit and UI build.
2. Take the 11 hazards with `"risk": "high"`, then a random 15 of the 95 medium ones.
3. For each: open the cited code and confirm the `why` says what the code does. Then follow `steps` in the running app and look for what `watch` describes.
4. Record one line per hazard in `docs/trials/<date>-hazard-check.md`: `real bug` / `real behaviour, arguably intended` / `cannot be reached from the UI` / `the code does not do what the hazard says` / `could not set up` (say what was missing).
5. Do not open issues or PRs on the Actual repository from this project. If a real bug is found, note it in the trial file; reporting it upstream is the owner's decision.

**Then change the playbook** (`agent/SETUP.md`, stage 3) according to what the wrong ones have in common, and say in the trial file what you changed.

**Done when** the file exists with all 26 lines and a ratio, and `npm test` is green.
