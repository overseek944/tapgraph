# Decisions

Newest last. Add an entry for every choice a newcomer would otherwise question.

### 2026-12-11 — Model the UI from the outside, never from code
The brief is explicit: the graph comes from touch points and what happens after them. Static analysis was rejected: it describes what could run, and the bugs in question are about what a human sequence actually causes.

### 2026-12-11 — Traces are the source of truth, the graph is derived
State abstraction will keep changing. Raw traces (full snapshots at every step) let us rebuild every graph with new rules. Cost: traces are large (the demo crawl is about 2 MB). Accepted.

### 2026-12-11 — One in-page agent for crawler, Playwright and extension
Three capture paths that disagree about what an element is would make coverage meaningless. Cost: the extension needs a synced copy of the file (guarded by a test).

### 2026-12-11 — Crawling never counts as tested
A crawler has no idea what correct looks like. Counting its walks as coverage would recreate the false comfort of code coverage. It only discovers and reports what needs no judgement.

### 2026-12-11 — Sequence coverage means pairs of consecutive actions
Pairs (1-switch) are the cheapest level that sees order dependence, and the total stays computable. Longer chains explode; they are left for targeted use on hot spots.

### 2026-12-11 — "Zero stays zero" when normalising numbers in names
First version turned every number into `#`. Result: `Cart (0)` and `Cart (2)` merged, and the cart link was reported as "leading to different places" everywhere. Keeping zero distinct separates empty from non-empty, which is the distinction that matters, without one state per count.

### 2026-12-11 — Screen/context split
With site chrome in the state identity the 9-screen demo produced 29 states (signed in/out × cart empty/not × page). The map was unreadable and crawl budget ran out before checkout. Now the map and coverage use screens; chrome is context. The crawler, charter planning and varying-outcome detection still use the full identity, because there the context decides what is possible.

### 2026-12-11 — The next action's `before` snapshot beats the settle timer
Playwright clicks faster than the agent's settle timer, so "last snapshot before the next action" attributed wrong destinations. What the actor saw when acting is the truth about where the previous action led.

### 2026-12-11 — The crawler returns to states by replaying recorded recipes
Shortest-path planning on the inferred graph failed whenever hidden state was involved (the path existed on the map and did not work in the browser), and the crawler gave up on the signed-in checkout. Fresh session + exact recorded key sequence is slower and reliable.

### 2026-12-11 — Charters use only the usual outcome of an ambiguous action
A charter that assumes the rare outcome is usually infeasible from a fresh session. Rare outcomes are reported as findings with their recorded recipe instead.

### 2026-12-11 — Plain JavaScript, no build step
Lower barrier for contributors and agents; the extension and page agent must be plain scripts anyway. JSDoc + `// @ts-check` for editor safety. Revisit when the public API stabilises.

### 2026-12-11 — Name
Working name `TapGraph` (tap = touch point). Not checked against npm or trademarks.
