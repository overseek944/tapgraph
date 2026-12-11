# Codebase setup playbook

**For an AI coding agent with read access to the application's source code** (Claude Code on a normal Claude subscription works; so does any agent that can read files and run shell commands). A person can follow it too.

**Goal.** Read the whole codebase once and write `expected-model.json`: every screen a user can reach, every touch point on it and what it does behind the scenes, the journeys the business cares about, and above all the **hazards**: orders of actions that the code suggests could break. Testers then see, live, what exists and which sequences matter. Format: `docs/EXPECTED-MODEL.md`. A complete small example: `examples/demo-app/expected-model.json`.

**Expect this to take hours on a large codebase** (5–10 lakh lines is roughly 150–300 units). That is fine. The job is cut into units and every unit is checkpointed, so you can stop, resume, or run several agents in parallel on different units. Never try to hold the whole codebase in your head; trust the queue.

**You only read.** Do not modify application code. Write only inside `.tapgraph/` and the final `expected-model.json`.

---

## Stage 0 — Inventory (minutes, no AI)

```bash
npx tapgraph code-scan .          # writes .tapgraph/setup/inventory.json and queue.json
npx tapgraph setup status
```

Then read `.tapgraph/setup/inventory.json` (frameworks, route candidates, endpoint candidates, units) and orient yourself. Before any unit work, find and read these, wherever they live, and write `.tapgraph/setup/NOTES.md` (max 2 pages) that every later unit pass will rely on:

1. **Routing**: where routes are declared, how nested layouts and guards (auth, role, feature flag) work, how route params are written.
2. **Client state**: stores, contexts, caches, query clients, anything in `localStorage`/`sessionStorage`/cookies/URL. Name each piece of state with a short id (`cart.lines`, `auth.user`, `filters.orders`).
3. **Server access**: the API client, how requests are made, how errors are surfaced to the user (or swallowed).
4. **Roles and flags**: which exist, where they are checked.
5. **Conventions**: design-system button/link/modal components, so you recognise touch points quickly.

## Stage 1 — One unit at a time (the long part)

Repeat until `setup next` says the units are done:

```bash
npx tapgraph setup next           # prints the unit: files to read, route candidates, where to write
```

For that unit:

1. **Read every listed file completely.** No skimming, no sampling. If a file imports a handler or store from another unit, open that too, as far as needed to know what the action does.
2. Write `.tapgraph/setup/parts/<unit-id>.json` (shape below). Include a screen only if this unit *defines* it. A unit with no screens (pure utilities, API layer) still gets a part file with `"screens": []` and, if relevant, `state` entries.
3. For **each screen**: stable `id`, human `name`, `route` exactly as a URL pattern (`/orders/:id`, `#/cart`), `source` (file:line), `guards`, `roles`, `variants` (empty / loading / error / with data / permission-limited), `reads` (state ids it renders from).
4. For **each touch point** on it (button, link, form submit, toggle, row action, menu item, keyboard shortcut, drag target): `name` as the user reads it on screen (resolve i18n keys to the default-language text); `does` in one plain sentence including the request it sends (`POST /api/orders`); `writes` (state ids it changes, including server data other screens show); `goesTo` (screen id) if it navigates; `condition` when it is only visible or enabled in some situations. For controls whose text is data (a row in a list), set `name` to what it is ("Order row") and `pattern` to a regex that will match its recorded label (`any of \\d+` matches collapsed rows).
5. Do not invent. If you cannot tell what something does, write `"does": "UNCLEAR: <what you saw>"`. An honest gap is useful; a guess poisons the model.
6. `npx tapgraph setup done <unit-id>` (validates the file and ticks the queue).

Running in parallel: give each sub-agent `agent/SETUP.md`, `NOTES.md`, and one unit id. Units are independent.

## Stage 2 — Merge

```bash
npx tapgraph model merge .tapgraph/setup/parts/*.json -o expected-model.json
```

Fix what it reports (duplicate ids, missing routes).

## Stage 3 — Cross-cutting pass: journeys and hazards (the valuable part)

Now work from the merged model, not from raw code, and write `.tapgraph/setup/parts/_cross.json` with `journeys` and `hazards`.

**Journeys** (10–40): the flows the business depends on, as ordered steps `{screen, touch}`. Prioritise `critical` / `high` / `normal`. Derive them from routes, navigation, README/docs and tests in the repo.

**Hazards**: for every piece of state, list who `writes` it and who `reads` it. Every writer–reader pair on *different* screens or at *different* times is a candidate. Open the code of both sides and keep the candidate only if you can say concretely what could go wrong. Look hard for these, they are where flow bugs come from:

- state written in one place and **not cleared/invalidated** when something it depends on changes (a coupon after its item is removed, a selection after the list is refetched, a cached list after a delete);
- **guards that check one condition but not the others** the screen needs (signed in, but cart empty; has role, but record archived);
- **browser Back / refresh / deep link** into a screen that assumes it was reached the normal way (after submit, mid-wizard, after logout);
- **remembered intent** that outlives its moment (return-to URL, pending action, draft, wizard step);
- **double submit** and re-entry: the same action twice, or again after success;
- **role or account switch** without full reset (previous user's data in a store);
- **optimistic updates** without rollback; **swallowed errors** (a failed request with no visible effect);
- **concurrency in one user's hands**: two tabs, action during loading, navigation during an in-flight request;
- **feature flags and permissions** that hide a button but not the route behind it.

Each hazard needs: `id`, `name` (what a tester would call it), `risk` (`high` / `medium` / `low`), `why` (the concrete code reason, with file:line), `source`, `steps` (the shortest ordered `{screen, touch}` list that would expose it; a step with only `screen` means "arrive there by any means, e.g. browser Back"), and `watch` (what the tester should look at after the last step, and what the bug would look like). A hazard is a **hypothesis for a human to test**, not a confirmed bug. Say what you saw; do not overstate.

Then:

```bash
npx tapgraph setup done _cross
npx tapgraph model merge .tapgraph/setup/parts/*.json -o expected-model.json
npx tapgraph model check expected-model.json
```

## Stage 4 — Hand over

Write `.tapgraph/setup/REPORT.md`: totals (screens, touch points, journeys, hazards by risk), the ten hazards you would test first and why, every `UNCLEAR`, areas you could not analyse (generated code, remote config, micro-frontends loaded at runtime), and the commit hash you read. Commit `expected-model.json` and `.tapgraph/setup/` to the app repo so the model can be refreshed.

## Refreshing after code changes

`npx tapgraph code-scan .` again: units whose size did not change keep their `done` status, changed ones go back to `pending`. Redo those units, then stages 2–3 for the state they touch.

## Quality bar (check yourself before stage 4)

- Every route candidate in the inventory is either a screen in the model or listed in REPORT.md with the reason it is not.
- Pick five screens at random, open the running app or the component, and confirm the touch-point names are what a user would actually read.
- Every hazard's `why` cites code you opened, and its `steps` use touch-point names that exist in the model.
