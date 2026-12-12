# Task 06: keep data from multiplying states

**Why**: on Actual Budget's demo data, a 350-action crawl produced 309 screen-level states for about 30 real screens (`docs/trials/2026-12-12-v06-on-actual.md`, "Still wrong" 1). The demo budget is generated anew in every crawler session, so balances, payees and the number of rows differ, and each difference is a new state. Testers now see plain screen names, so this no longer hurts the panel's wording, but it thins out "tested before" (a state seen with other data is a different state) and makes the HTML map unreadable.

`docs/CONFIG.md` already has `ignore`, `collapse`, `collapseThreshold` and `neverCollapse`. Nobody should have to find the right values by hand.

**Do**

1. Add `tapgraph tune <trace.json...>`: group states by route (and dialog), and for each group with many members report which element keys differ between members. Classify the differing keys: numbers only (already normalised: why do they still differ?), same structure with different names (candidates for `collapse`), present in some members only (candidates for `ignore`, or genuinely different states: show two examples and say which).
2. Print a suggested `tapgraph.config.json` fragment and the state count before and after applying it (rebuild the graph in memory with the suggestion).
3. Never apply it silently. A wrongly ignored element merges states that differ; the report must show what would merge.
4. Try it on `examples/demo-app` (should suggest nothing) and on the Actual traces if you have them (the trial directory explains how to regenerate them).

**Done when** `tapgraph tune` exists with a test, and the write-up says what it suggested for a real trace and what the state count became.
