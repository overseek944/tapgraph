# Codebase setup playbook

**For an AI coding agent with read access to the application's source code** (Claude Code on a normal Claude subscription works; so does any agent that can read files and run shell commands). A person can follow it too.

**Goal.** Read the whole codebase once and write `expected-model.json`: every screen a user can reach, every touch point on it and what it does behind the scenes, what state each action changes and each screen shows, the journeys the business cares about, and the **hazards**: orders of actions the code suggests could break. Testers then see, live, the full list of scenarios and what each button also affects. Format: `docs/EXPECTED-MODEL.md`. A complete small example: `examples/demo-app/expected-model.json`.

**Expect hours, or days of wall-clock on a very large codebase.** Measured on a real 3.4-lakh-line product (cal.com): the scan takes under a second and yields 147 units of about 2,500 lines each. At 5–10 lakh lines expect 200–450 units. Every unit and every cross-cutting item is checkpointed, so you can stop, resume, or run several agents in parallel. Never try to hold the whole codebase in your head; trust the queue.

**You only read.** Do not modify application code. Write only inside `.tapgraph/` and the final `expected-model.json`.

**The two fields that matter most** are `writes` (on touch points) and `reads` (on screens). Every cause → effect scenario the tester will be shown is generated mechanically from them, and so is the list of state you will examine for hazards. A missing `writes` is a scenario no tester will ever be asked to check.

---

## Stage 0 — Inventory (seconds, no AI) and orientation

```bash
npx tapgraph code-scan .          # writes .tapgraph/setup/inventory.json and queue.json
npx tapgraph setup status
```

The scanner sets test files and big data files aside, sorts the units so that **screens come first, then UI components, then logic, then server code**, and assigns one agreed **screen id** to every route it found (`npx tapgraph setup screens [filter]`).

Read `.tapgraph/setup/inventory.json`. Before any unit work, find and read these, wherever they live, and write `.tapgraph/setup/NOTES.md` (max 2 pages). Every later pass, by you or by another agent, starts by reading NOTES.md:

1. **Routing**: where routes are declared, nested layouts, guards (auth, role, feature flag), how params are written.
2. **Client state**: stores, contexts, caches, query clients, anything in `localStorage`/`sessionStorage`/cookies/URL. Give each piece a short **state id** (`cart.lines`, `auth.user`, `filters.orders`) and list them in NOTES.md. Server data counts too: name it by resource (`server.orders`).
3. **Server access**: the API client, how requests are made, how errors reach the user (or are swallowed).
4. **Roles and flags**: which exist, where they are checked. Use the same role names everywhere; testers will pick from them.
5. **Conventions**: design-system button/link/modal components, i18n, so you recognise touch points and their visible text quickly.

## Stage 1 — One unit at a time (the long part)

Repeat until `setup next` stops giving you units:

```bash
npx tapgraph setup next           # prints the unit: its kind, files to read, route candidates with screen ids
```

1. **Read every listed file completely.** No skimming, no sampling.
2. Write `.tapgraph/setup/parts/<unit-id>.json` (`{"version": 1, ...}`), then `npx tapgraph setup done <unit-id>`.

What to write depends on the unit's `kind`:

- **`screens`** (holds route files). For each real screen: `id` (**use the scanner's screen id** from `routeCandidates`; never invent a different one for the same route), `name`, `route` as a URL pattern, `source` (file:line), `guards`, `roles`, `variants` (empty / loading / error / with data / permission-limited: each becomes a scenario the tester ticks), `reads` (state ids it shows). Route files are often thin wrappers: follow the import far enough to list the touch points you can see, and leave the rest to the unit that holds the component. Route candidates that are not screens (redirects, API paths, concrete examples of a parameterised route) go in a top-level `"notScreens": [{route, why}]`.
- **`ui`** (components, views). Find which screen renders each view (`grep` for its import; `npx tapgraph setup screens <word>` to get the id) and add its touch points to **that screen id**: a part may contain `{"id": "<screen id>", "route": "<same route>", "touchpoints": [...]}` for a screen another unit declared; the merge unites them. For anything used on many screens (top bar, sidebar, a confirm dialog, a table toolbar) write a **component** instead: `"components": [{ "id", "name", "usedBy": ["screen ids"] | "all", "reads": [...], "touchpoints": [...] }]`. It is described once and spread onto every screen at merge.
- **`logic`** (stores, hooks, utilities). Usually no screens. Record `state` entries (`id`, `where`, `note`: what clears it, what does not) and anything that corrects NOTES.md.
- **`server`**. A light pass: no screens. Only note, under `state`, server-side rules a tester could trip over from the UI (validation the client does not mirror, status transitions, idempotency, permission checks).

For **each touch point** (button, link, form submit, toggle, row action, menu item, keyboard shortcut, drag target):

- `name`: the text the user reads (resolve i18n keys to the default language). For icon-only controls use the tooltip/aria-label, or `"<icon> icon"`.
- `pattern`: only for controls whose text is data (a row in a list): a regex that will match its recorded label; `any of \\d+` matches collapsed rows.
- `does`: one plain sentence, including the request it sends (`POST /api/orders`).
- `writes`: every state id it changes, including server data other screens show. Be thorough.
- `goesTo`: screen id, if it navigates. `condition`: when it is visible or enabled.

Do not invent. If you cannot tell what something does, write `"does": "UNCLEAR: <what you saw>"`. An honest gap is useful; a guess poisons the model.

Running in parallel: give each sub-agent this file, NOTES.md and one unit id. Units are independent.

## Stage 2 — Merge (automatic)

When the last unit is done, the next `setup next` merges all parts and plans stage 3 by itself. You can also run it by hand:

```bash
npx tapgraph model merge .tapgraph/setup/parts/*.json -o expected-model.json
```

## Stage 3 — Cross-cutting pass, also one item at a time

`npx tapgraph setup next` now hands out cross-cutting items. Each is small enough to do with full attention; none needs the whole model.

**`_cross-journeys`** (one item). You get the list of screens with their touch points and the test files the scanner set aside. Write `journeys` (10–40 for a large product): the flows the business depends on, as ordered steps `{screen, touch}`, each with `priority` `critical` / `high` / `normal`. Derive them from navigation, README/docs, and the e2e tests (they show what the team already considers a flow).

**`_cross-<state id>`** (one per piece of shared state). You get that state's writers (touch points) and readers (screens) with their source locations. Open the code of **every** writer and reader. Write `hazards` only where you can say concretely what could go wrong; `{"version": 1, "hazards": []}` is a valid and common answer. Look hard for:

- state **not cleared or invalidated** when something it depends on changes (a coupon after its item is removed, a selection after the list refetches, a cached list after a delete);
- **guards that check one condition but not the others** the screen needs (signed in, but cart empty; has role, but record archived);
- **browser Back / refresh / deep link** into a screen that assumes it was reached the normal way (after submit, mid-wizard, after logout);
- **remembered intent** that outlives its moment (return-to URL, pending action, draft, wizard step);
- **double submit** and re-entry: the same action twice, or again after success;
- **role or account switch** without a full reset (previous user's data in a store);
- **optimistic updates** without rollback; **swallowed errors** (a failed request with no visible effect);
- **one user, two places**: two tabs, an action during loading, navigation during an in-flight request;
- **flags and permissions** that hide a button but not the route behind it.

Each hazard: `id`, `name` (what a tester would call it), `risk` (`high` / `medium` / `low`), `why` (the concrete code reason, with file:line), `source`, `steps` (the shortest ordered `{screen, touch}` list that would expose it; a step with only `screen` means "arrive there by any means", which is how Back, reload or a deep link is written), and `watch` (what the tester should look at after the last step, and what the bug would look like). A hazard is a **hypothesis for a human to test**, not a confirmed bug. Say what you saw; do not overstate.

After each item: `npx tapgraph setup done <item-id>`. When `setup next` says ALL DONE:

```bash
npx tapgraph model merge .tapgraph/setup/parts/*.json -o expected-model.json
npx tapgraph model check expected-model.json
```

## Stage 4 — Hand over

Write `.tapgraph/setup/REPORT.md`: totals (screens, touch points, components, journeys, hazards by risk), the ten hazards you would test first and why, every `UNCLEAR`, areas you could not analyse (generated code, remote config, micro-frontends loaded at runtime, screens built from server metadata), and the commit hash you read. Commit `expected-model.json` and `.tapgraph/setup/` to the app repo so the model can be refreshed.

## Refreshing after code changes

Run `npx tapgraph code-scan .` again. Unit ids are stable; a unit stays `done` only if its files are byte-for-byte what was read, so exactly the changed units go back to `pending`. Redo those (overwrite the same part files), then `setup next` re-plans stage 3; redo the items for the state those units touch.

## Quality bar (check yourself before stage 4)

- Every route candidate is a screen in the model or listed under `notScreens` with a reason.
- Pick five screens at random, open the component, and confirm the touch-point names are what a user would actually read.
- Every touch point that sends a non-GET request has `writes`.
- Every hazard's `why` cites code you opened, and its `steps` use touch-point names that exist in the model.
