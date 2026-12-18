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

### 2026-12-11 — A touch point has one owner; cause → effect is "each choice"
Seen on Actual Budget: copying a sidebar's 40 controls onto 65 screens gave 14,529 touch points, and writer × reader gave 71,590 checks. Nobody finishes that list, and a list nobody can finish is not what "100%" was meant to be. A control now belongs to one owner (a screen, or a shared component) and counts once. Cause → effect follows the each-choice rule: every state-changing action followed once by a look at a place that shows the change, and every such place looked at once after a change. The full pair count stays visible as a number so the reduction is not hidden.

### 2026-12-11 — One click ticks one control
Loose matching ("one name contains the other") ticked five touch points per click on a model with 1,800 names. Coverage that overstates is worse than no coverage: it tells a tester they are done. Only the best-fitting name counts, exact first, then whole-word containment of at least half. Where the model itself is ambiguous (the same name in two components on one screen) both are ticked and `model check` reports how many such names there are.

### 2026-12-11 — A pattern that matches anything is not a pattern
Agents wrote `.+` for 84 data-driven controls. Honouring it ticks the control on every click; rejecting the model would throw away a day of reading. Such a pattern is accepted but only matches repeated rows, and only when one such control is on the screen. Under-counting here is deliberate: an unticked control costs a tester a second look, a falsely ticked one hides a gap.

### 2026-12-11 — Typing is remembered, not turned into a transition
Typing that changes nothing visible is still not a transition (it would multiply sequences without adding any). But a form field the tester filled was used, and journeys contain "fill in Name". The walk keeps a side list of typed fields, labels only. Values stay unrecorded.

### 2026-12-11 — Return here does not pretend the app was reset
A real product keeps what the tester did (the budget exists, the user is signed in), so the first recorded steps may be gone after a restart. Return here now skips to the latest step whose result the app already shows (same screen, or same address with no dialog), says which steps it skipped and that earlier data is still there. A restart is written into the trace as `reset`, so the graph does not blame the reloaded page on the last click.

### 2026-12-11 — Warnings instead of rejection for a model written by agents
A merged model from fifty agents is never clean. Errors are kept for what makes the model unusable (unknown screen ids, missing steps). Everything that only makes counts less reliable (shared URLs, duplicate names, catch-all patterns, steps that match nothing) is a warning in `model check`, and belongs in the hand-over report.

### 2026-12-11 — MIT licence, chosen without asking
The owner said to keep the repository ready to be made public and not to ask questions. MIT is the least surprising choice for a developer tool and the easiest to change before the first public release. Listed under open questions in the roadmap.

### 2026-12-12 — Things only a person can tick are scenarios too
Probes, combinations and variants cannot be recognised from a recording, because field values are never recorded and never will be. They count toward "scenarios covered" anyway, ticked by the tester. The alternative, leaving them out of the number, would make 100% reachable without anyone having typed a wrong value into a form.

### 2026-12-12 — Combinations are all pairs within a form, nothing wider
"All permutations and combinations" was the owner's phrase. Exhaustive combinations double with every switch. All-pairs is the standard cut, and it is applied only where controls are submitted together (a dialog, a component, a declared form). Fourteen settings on one page are not a form; pairing them produced a 36-row table nobody could use, seen on the real product within an hour of building it.

### 2026-12-12 — A dialog the model does not know matches nothing
On the real product a dialog's title changed with the mode, nothing in it matched, and a field called "Balance:" was credited to the budget table behind the dialog. Recognising the dialog by its contents fixes the common case. For the rest: no credit. Wrong credit tells a tester something is done; no credit only costs a second look.

### 2026-12-12 — "Changed in this build" does not rewrite coverage
A control tested last month and changed today is both: tested, and owed a re-test. Two numbers, side by side. Folding them into one would either hide the regression risk or throw away history.

### 2026-12-12 — The hub can serve a team, but only with a token
A hub on the network carries everyone's sessions: screens, control names, request paths. It refuses to listen beyond this machine without a shared token. A token is not user accounts; anyone holding it sees everything on that hub, and the guide says so.

### 2026-12-12 — A security-relevant finding in someone else's product is not written up here
The hazard check reproduced one. The repository may become public at any time, so its description was removed from the current tree and handed to the owner privately, with a note that the history still has the original hazard text. Reporting upstream is the owner's decision; this project sent nothing.

### 2026-12-12 — Testers see screen names, the map keeps its own
The map needs "Budget #31" to tell states apart. A person needs "Budget". The two are separate fields now; nothing in the panel, the guide or a bug report shows the map's suffix.

### 2026-12-12 — What comes and goes is context, and figures are data
A real budget app turned 40 screens into 309 states. Not because of anything exotic: amounts in cells, balances in the menu, a banner, a mode toggle. Asking every team to tune `ignore` and `collapse` for that would mean nobody gets a usable map on day one. Three rules now hold without configuration: a control whose whole name is a figure is data; site chrome is recognised without the figures in its labels; a control that is sometimes there and sometimes not on the same address, on several addresses, is context. The cost: at screen level, two states that differ only by such a control are one screen (they remain distinct for the crawler and in the fine graph). `floatSigs` and `numbersAreData` switch it off.

### 2026-12-12 — Short recipes are found by replaying, and only kept if they hold twice
`tapgraph minimise` replays an error's recipe from a fresh session with pieces left out (delta debugging) and keeps what still ends in the same error. The last press always stays: it is the one that shows the error. A shortened recipe is confirmed twice; if it fails either time the long recorded one is kept and nothing is shown as "shortest". The result lives in the graph file (`minimal`, keyed by what the error is, not by transition ids) so it survives a rebuild from the same traces. It is a crawler feature: it presses things, so it never runs in a tester's browser.

### 2026-12-12 — What the recorder cannot see, the tester ticks
A shortcut, a drag, a swipe and a hover leave no press to record, so such a touch point could never become "tested" and the total could never reach 100%. Touch points of those kinds now get a "Use it" tick box next to the things to try, and count once ticked. A tick is the tester's word; the report says so by listing them among the hand-ticked scenarios.

### 2026-12-12 — The map's own shortest route is tried before any searching
On the real product one crawler session is 300 to 500 presses, so the recorded recipe of the only request failure was 496 steps. Delta debugging on that would mean dozens of replays of hundreds of presses. `minimise` first asks the map for the shortest recorded route from where the session started to where the error happened and replays that once; only an error that needs history falls through to the search. 496 steps became 4 after 8 replays. A replay also waits for the network to go quiet at the end: a request to a host that never answers fails seconds later, and without the wait the shortened recipe looked unstable.

### 2026-12-12 — With addresses to open, the crawler shares its budget
A real app is never "finished" from its start page, so "open the model's addresses when there is nothing left to try" meant they were opened after the budget was gone: looked at, never used. With `--model` or `--deep-links` every address now gets a share of the presses (at least 8).

### 2026-12-12 — A dialog under three titles is one dialog
The phone layout of the trial product opens a sheet per category, titled with the category. Dialog identity included the title, so one sheet became forty states (67 dialog states in one crawl). Titles are now treated as data when the same controls on the same address appear under three or more titles; that kind of dialog is one state. Two confirm dialogs with the same two buttons stay apart (two titles, not three). The cost is real: three different confirmations with identical buttons on one address become one state at screen level; `dataDialogs: []` switches the rule off.

### 2026-12-16 — A long page name made of words is a page, not an id
Any path segment of 20 or more letters, digits, `-` or `_` counted as an id, so a real app's `/admin/notification-preferences`, `/admin/integration-settings` and a dozen more became one route, `/admin/:id`; the map undercounted the screens reached and the live panel would have mixed them up. A segment that is only lowercase words joined by `-` or `_` is now never an id, however long. Long ids with a digit, a capital or no separator (nanoid, hex, base64) still are. Rejected: raising the length limit, which only moves the problem to longer page names. Old traces rebuild with the new routes; nothing is stored in a graph that a rebuild would not redo.

### 2026-12-18 — The side panel is a checklist, not prose
The first QA person to use the panel on a real product could not tell what to do: a scenario showed its next press only, hints arrived as paragraphs with file names and line numbers in them, and the labels were ours ("touch point", "situation", "risky sequence"). Now a scenario shows every step, numbered, done ones ticked and the next one marked, with "What to check" as points and the technical reason folded away; text written for agents has its code references removed before a tester sees it; hints are written as `Do:` / `Check:` / `Why:` lines (agent/COPILOT.md) and drawn as numbered steps and a checklist; a "How to use" drawer and a legend of the labels sit under the header. Labels a tester reads: controls, page states, inputs to try, risky scenarios, key journeys. Rejected: a separate help page, which nobody opens mid-session.

### 2026-12-18 — Only the site recording started on is recorded
The same tester pressed Start with a calendar in the tab, and the panel tried to match it against the app's model ("Page not found", "new to the map"). Start now asks first when the tab is not the site the map was made on, and the recorder drops events from any other origin, so a tester who opens their mail in the recorded tab adds nothing; the panel says "Not recording this page" until they come back.

### 2026-12-18 — The agent's live view is cut to what it thinks with
`live` and `wait_for_activity` returned the panel's whole advice: on a real product 175,000 to 440,000 characters a call, more than an agent can read, so every call failed. The hub now sends untested controls (at most 40, without page-matching details), the tested ones by name, the scenarios in progress or starting here with their steps, and the rest as counts: about 7,000 characters. The panel computes its own advice and is unaffected.

