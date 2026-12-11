# Original brief

The owner's words, verbatim (typos included), from the session that created this repo on 2026-12-11. This is the reference for intent. When later instructions arrive, append them below under a dated heading, verbatim.

---

> There is problem I am facing a lot of times for my team -
>
> Not UI, but the flow-related bugs: let's say if I click a button Y, then it goes to the page X, and then again, if I click this and then I click this, the scenario is not working as expected. The code that is written and the things that are happening after the human activity, both are not in sync.
>
> Can we build something that creates a graph, not from the code, but from the UI touch points? Let's say if I am a human, I am opening one site. I will press comething or click something then certains are perfomred behind the scenes then I will again do some action and then I will again do some interactions.. so chain of action and interaction -- manual QA keeps finding the bugs even after playwright testing and evene after code covergage because that is nature of code.. we are bound to get those error.. and they are spotted manually.. becuase there is no system or product or tool  that is helping manual QA to show the flows of UI and or action and interaction graphs of the entire codebase ... so I am exploring something on that part that speeds up the manual QA prpoject...
>
> ʼf you build this kind of project.. it can be mega project... it will be probably open source... so keep the repo private as of now.. then we will decide..
>
> you have the access of chrome and also the access of guthub so build everything end to end also maintain the promtps and everything in the repo itself so that anyone can build from any point of time.. without context from this session...

---

## How the brief was read

- **Goal**: speed up manual QA at finding flow bugs (order-dependent bugs) that pass Playwright and code coverage.
- **Method**: a graph built from UI touch points and the action → behind-the-scenes reaction → next action chain, not from source code.
- **Audience**: manual testers first.
- **Constraints**: private repo for now, probably open source later; everything needed to continue (prompts, decisions, plan) lives in the repo; no reliance on the original session.
