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

### 2026-12-11 — The codebase is now an input (second brief)
The owner wants the agent to know every screen in advance from the code, and accepts a setup of hours. The first brief said "not from the code". Resolution: code supplies the *inventory and the risk ranking* (the code model); the running UI supplies *everything that counts as tested*. The two are never mixed in a coverage number. Without the code there is no denominator and no way to choose among ~1,000 sequences on even a tiny app.

### 2026-12-11 — Hazards are the bridge between code and manual testing
Sequence coverage alone gives a tester 928 untested pairs on the demo. Reading the code for "who writes this state, who reads it later" gives four sequences worth walking, each with a reason and something to watch. That is the unit the co-pilot talks in.

### 2026-12-11 — The long setup is a queue, not one giant prompt
No agent session reads 5–10 lakh lines at once. `code-scan` cuts the code into units and keeps a status per unit; the agent writes one small part file per unit; a deterministic merge builds the model. Stop, resume and parallelise freely. Journeys and hazards are derived afterwards from the merged model.

### 2026-12-11 — The agent advises; the tester drives
The agent gets a structured view (touch points, requests, errors) through MCP and can only send short hints. It does not click and never sees typed values, so credentials stay with the tester. An agent acting in the tester's browser was left out for now: on a live URL a wrong click is expensive, and the advisory loop already delivers the main value.

### 2026-12-11 — Core runs in the browser unchanged
Live advice needs the same state ids in the side panel as in `graph.json`. The core dropped `node:crypto` for a small pure-JS hash and is copied into the extension. This changed all state ids once; graphs are derived, so nothing was lost.

### 2026-12-11 — Hand-rolled MCP server
The MCP surface needed is three methods. Writing it directly keeps the project dependency-free and readable. Revisit if resources/prompts or HTTP transport are needed.

### 2026-12-11 — "100%" is a finite, explicit list of scenarios
The owner wants complete coverage of permutations and combinations, on the grounds that software is finite. Literal permutations of every length are not a list anyone can finish, so 100% is defined as: every touch point + every cause → effect check (writer × reader of the same state, generated mechanically from the model) + every journey + every risky sequence. Every entry has a reason, the list is countable, and tester sessions tick it off. Known holes, stated in the docs: no per-role or per-data-variant repetition yet, no chains beyond the listed ones, and it is only as complete as the model's `writes`/`reads`.

### 2026-12-11 — Not a bug finder
Third brief: "we don't have to find the bugs for them". Error detection stays because it is free and feeds the journal, but nothing is prioritised or worded as the tool judging correctness. The crawler's findings are secondary to scenarios.

### 2026-12-11 — "Return here" replays the tester's own steps and pauses for typing
Restoring arbitrary app state is impossible from outside; replaying the recorded steps from the session's first URL is possible and honest. Typed values are never recorded (privacy rule), so replay stops at typing steps and asks the tester. It reloads through a blank page so in-memory state is really reset, stops with a message when a step's control is not there, and cannot undo server-side effects. It only ever runs when the tester presses the button.

### 2026-12-11 — Scenarios are owed once per role; variants are ticked by a human
"All permutations and combinations" in practice means role × scenario and data situation × screen. Roles come from the model and from what the tester says they are signed in as; a scenario done as admin is still owed as member. Variants (empty, error, permission-limited) cannot be recognised reliably from the DOM, so the tester ticks the one in front of them rather than the tool guessing.

### 2026-12-11 — One agreed screen id per route, and shared components
Seen on a real monorepo: route files are thin and the controls live in components in other units, read hours apart, possibly by another agent. The scanner assigns the id; parts attach to it; merge unites. Shared UI is modelled once as a component with `usedBy`.

### 2026-12-11 — The hazard pass is per piece of state
A merged model of a large product does not fit one prompt. Each shared state id becomes one small item listing its writers and readers. This also makes "an empty list of hazards" a normal, checkable answer per item.

### 2026-12-11 — Covered controls are not touch points
Seen on a real admin template: a loader left on top of the page made every control "available" and unclickable. The page agent now asks the browser what is on top of each control. Controls outside the viewport are assumed reachable, because that cannot be decided without scrolling the tester's page.

### 2026-12-11 — Snapshots are not sent twice
An action used to carry a full copy of the snapshot that had just been sent. Traces of a real admin UI were 40 KB per step. The action now omits `before` when it equals the last snapshot; readers fall back to the last snapshot. Old traces still build.

### 2026-12-11 — Agent turns were not built
Letting the tool press untested controls in the tester's own tab would cover the list faster, but the owner's direction is that the tester tests and the tool assists; on a live URL an unintended click is costly; and presses made by the tool should not count as tested. It stays on the roadmap behind an explicit owner decision.
