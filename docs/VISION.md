# Vision

## The problem

Teams ship flow bugs even with good unit tests, Playwright suites and high code coverage. A flow bug is one where every screen and every control works alone, and a particular *order* of human actions breaks: click Y, land on X, go back, click this, then this. The code that runs and what the human did have drifted apart.

Manual QA keeps finding these after automation passes, because:

- **Code coverage measures lines, not histories.** 100% line coverage says every handler ran once. It says nothing about whether handler B was ever run *after* handler A left some state behind.
- **Scripted E2E tests walk a few straight lines.** They re-walk the same happy paths on every run.
- **Manual testers have no map.** Nobody can say which sequences have been tried, by whom, on which build. Exploration is rediscovered each release.

No common tool shows manual QA the app as a graph of *actions and reactions* and marks what is untested.

## The thesis

1. The right model for this problem is built from the **outside**: what a human can touch on each screen, what they did, what the app did back (where they landed, which requests fired, what errored). Not from source code.
2. Coverage must be measured on that model at the level of **sequences**, not single actions.
3. The model should be fed by **everything that touches the UI**: a crawler for breadth, existing automated tests for what is already covered, and manual testers for what humans did. Same format, one map.
4. The output is for **manual testers**: where to go next, in plain words, as short walks. Plus anything the recordings prove by themselves.
5. **Hidden state is the enemy.** When the same visible screen plus the same action gives two different results, something invisible decided it. That is exactly where flow bugs are, so the tool hunts for it.

## The shape of the product (updated 2026-12-11)

The second brief made the form concrete: **a co-pilot beside the tester during a live session.**

- Before any session, an agent spends as long as it needs (hours on a very large codebase) reading the code, and writes down what exists and which orders of actions look dangerous. This is the *code model*.
- During a session, on any URL, the tester's every action and the app's every reaction is followed. The tester sees, live, what is untested here, which journey or risky sequence they are in the middle of, and what to do next. An agent with the code open can add hints that only the code justifies.
- The tester stays in charge and supplies anything human (credentials, judgement). The agent never sees typed values.

Code and observation have different jobs. **Code tells us what exists and what is risky. Only observation of the running UI tells us what was tested.** Neither the crawler nor the code model ever counts as coverage.

## What the tool is for (sharpened 2026-12-11)

**It does not find bugs for testers. It makes sure they can test everything, and never lose their place.**

- **A finite list of scenarios that can reach 100%.** Software is finite; what runs out is a human's ability to keep track. The list is: every touch point, every *cause → effect check* (each action that changes some state × each other screen that shows that state), every journey, every risky sequence. Each entry says why it exists, and each is ticked off by real tester sessions.
- **"Pressing this may also change…"** Next to each touch point, the other screens its effects reach.
- **A journal.** Every step is noted as it happens. Steps can be copied at any point, so nobody reconstructs a bug from memory, and the tester can return to any earlier point: the tool presses their own steps again and hands over only for typing.
- **Live, on the real URL, for a human who stays in charge.**

Honest limit of "100%": it means 100% of that explicit list, which is as complete as the code model. Chains longer than the listed ones, and each scenario repeated per role and per data variant, are not enumerated yet.

## Who it is for

- Manual QA: a map, a to-do list of untested walks, and credit for what they covered.
- QA leads: a coverage number that reflects flows, per build.
- Developers: reproduction recipes for sequence bugs and a flow diff between builds.

## What it is not

- Not a test runner and not a replacement for Playwright.
- Not an oracle. It cannot know that a total is wrong. It knows about crashes, failed requests and inconsistent outcomes, and it gets humans to the places where their judgement is needed.
- Not a static analyzer. It never reads application code.

## Prior art (know it, borrow from it)

- **Crawljax** — crawls JavaScript web apps into a state-flow graph. Closest ancestor for the crawler; research tool, aimed at automated testing rather than guiding humans.
- **TESTAR** — open-source scriptless GUI testing that infers a state model while exploring. Its literature on state abstraction is directly relevant: choosing the abstraction is the hard part, and state explosion is the standing problem.
- **NaviDroid** (research, Android) — builds a state transition graph and hints manual testers toward unexplored moves. The same idea as our charters, for mobile, not productised.
- **Android App Crawler, Monkey-style tools** — automated exploration without a persistent, shared map.
- **Session-replay and analytics tools** — record real users, but do not model untested sequences or plan tests.
- **Model-based testing** — the theory behind "N-switch coverage" (our sequence coverage). Classic MBT needs a hand-written model; we infer it.

The gap TapGraph aims at: a web-first, inferred, shared map whose main consumer is the manual tester, combining crawl + automation + human traces, with sequence coverage as the headline number.

## North star

A tester opens the map for today's build, sees what changed since last release, picks a charter, walks it with the recorder on, and the map turns green behind them. A developer gets a six-step recipe instead of "checkout is sometimes broken".
