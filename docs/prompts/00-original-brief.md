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

---

## 2026-12-11, second message (after seeing v0.1)

> yes add it in github repo you have access to chrom so fdo it..
>
> i was thinking of somewhere agent picks over the screen of QA and QA keeps providing credentials at the pace whever needed and agent and QA both do a collective work of doing manual QA insteaad of just agent or just QA doing thungs at a time.. they can use their claude subsscirpiton .. for that.. so i thought you will build something on that note...
>
> and agent will find all the possible touch points show the journeys that agent figured out andalso show what sjourney QA is missing during the runtime in live when the QA is doing a QA on live URL anda not just localhost url... it should be possible in both URLs but baiscally it should be done in any URL and the setup should be something like agent will have the whole complex code base access so that agent knows priorly that there will be thesxe manty scsreens so maybe agent setup can take 3 or 4 hours or more to do for complex codebase that has 5 to 10 lakh lines of code.. and is very complex and  once th setup is done and agent is ready to do all the stuff and whenerv QA starts they hav the chrome extension so that they can test it in aand startthe chrome extension and this also strats and it keeps helping QA in all kinds of manner.., you ahve to understand this problem in tterms of that way that I told you and you have to build something like that.. which can make the life easier of QA...
>
> every single action and interactions hsould be in radar of agent so that our goal is that software is tested by manual QA with 100% effective quality..
>
> whatever is needed to prioerly setup is fine.. anyone can do it...  always assume that the codebase would be extrememly deep and very very complex... so build something meaningulf ... also dump it i github so that anyone can access...

### How this was read

- The product is a **live collaboration** between a tester and an agent during a manual session, not an offline report. v0.1's map becomes one input to it.
- **The agent gets the codebase.** A long one-time setup (hours, for 5–10 lakh lines) is acceptable, so that the agent knows in advance every screen and touch point. This reverses the first brief's "not from the code" for the *inventory*; observation of the running UI stays the only thing that counts as tested.
- **Live, on any URL** (production or localhost), through the Chrome extension: show all touch points, the journeys the agent worked out, and what the tester is missing, while they test.
- **The tester supplies credentials when needed**; the agent never handles them.
- **It runs on the team's own Claude subscription** (Claude Code), with a setup anyone can follow.
- **Every action and interaction is on the agent's radar.** The goal is manual testing that is fully effective.
- "dump it in github so that anyone can access": pushed to the private repo. Whether "anyone" means making the repo public was left as a question for the owner, because the first brief said to keep it private until decided.

---

## 2026-12-11, third and fourth messages

Asked whether it will work smoothly on 5 to 10 lakh lines of very complicated enterprise code, the answer given was: not yet, with the expected failure points listed, and that no tool can promise "100% effective". The owner replied:

> i dont weant 100% efeective tool i want to a tool that covers 100% QA with all permutations and combinations , it never be like the software has infinite bugs there are always finite bugs its just that humans have limitations..
>
> and we dont have to find the bugs for them.. we have to show them the sscenarios and ways to test everything while they are testing manually in the platform URL live ... that pressing this button might also cuase something... and our tool should note down the journeys the user takes so taht user can switch back to state and also note dow what steps they followed so they dont have reproduce the bugs again...
>
> we have to make something that work LIVE with mnnual QA and helps them makes and testing faster and easuer ... and we dont have to replace them...

### How this was read

- **The tool's job is scenarios, not bug finding.** Show the tester, live, every scenario and way to test; the tester judges. Error detection stays as a by-product, not the purpose.
- **Coverage must be a finite list that can reach 100%**, because the software is finite; the limit is human bookkeeping, which is the tool's job.
- **"Pressing this button might also cause something"**: for each touch point, say what else it affects.
- **Journal**: note every step the tester takes, so they never have to reconstruct steps for a bug report, and can **switch back to an earlier state**.
- **Live, on the real platform URL, assisting the tester, never replacing them.**

## Messages 5 and 6 (2026-12-11), verbatim

> keep building it is very big mega project so complete everything e2e test everything and only then notify me... till the good bye and keep building yoursself.. you have access to evrrything... you can run background jobs if you need it...

> you can pick up any github project that has very large and has UI and code both of it.. and then try to do it yourself... dont ask me for anything... dont make repo public as of now.. else keep everything like a open sourc e project.. so that i can make it opublic anytimre.,.,

### How this was read

- **Stop waiting for the owner's own application.** Pick a large open-source product with UI and backend in one repository and run the entire pipeline on it: agents read the code, the crawler maps the running app, a tester works in it with the side panel, an agent follows over MCP.
- **Fix what breaks and write down what is still wrong.** The trial is the test of the tool, not a demo of it.
- **The repository stays private, but must be ready to be made public on any day**: licence, contributing guide, code of conduct, security policy, issue and PR templates, CI, no secrets, no sandbox paths.
- **Do not ask for anything; report once, at the end.**

## Message 7 (2026-12-12), verbatim

> can you make it more advanced... work till 10 more hours...

### How this was read

- No new direction, so the direction stays: live help for manual testers, a finite list that can reach 100%, journeys and steps noted, never replacing the tester.
- "More advanced" was taken as, in this order: (1) find out whether what the tool already says is true, on the real product; (2) answer "what now?" for the tester, not only "what is here"; (3) the combinations the owner asked for in message 4, done as all-pairs; (4) what a team and a release need: changed-in-this-build, sign-off, several testers on one hub; (5) fix whatever the next real run breaks.
- Work alone, ask nothing, report once.

