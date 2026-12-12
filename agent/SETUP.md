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

1. **Routing**: where routes are declared, nested layouts, guards (auth, role, feature flag), how params are written. Then write the **canonical screen table** into NOTES.md: one line per real screen, `id — full absolute route — file`. Start from `npx tapgraph setup screens`, but the scanner only sees route strings: for nested routes it reports relative paths and may give several things the same id (four different `/`). Fix that here, once: full routes, unique ids, redirects marked as not screens. Everyone after you uses this table, not the scanner's raw ids.
   **Modals and dialogs** are usually not routes. Decide how they open (a store, a stack, local state) and list the important ones with the title a user sees.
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

- **`screens`** (holds route files). For each real screen: `id` (**from the canonical table in NOTES.md**; never invent a different one for the same route), `name`, `route` as a full absolute URL pattern (`/orders/:id`; a trailing `/*` covers any deeper path; `:id` also covers literal segments such as `/accounts/onbudget`), optional `routes` (other URLs that show the same screen), `source` (file:line), `guards`, `roles`, `variants` (empty / loading / error / with data / permission-limited: each becomes a scenario the tester ticks), `reads` (state ids it shows). Route files are often thin wrappers: follow the import far enough to list the touch points you can see, and leave the rest to the unit that holds the component. Route candidates that are not screens (redirects, API paths, concrete examples of a parameterised route) go in a top-level `"notScreens": [{route, why}]`.
- **`ui`** (components, views). Find which screen renders each view (`grep` for its import; `npx tapgraph setup screens <word>` to get the id) and add its touch points to **that screen id**: a part may contain `{"id": "<screen id>", "route": "<same route>", "touchpoints": [...]}` for a screen another unit declared; the merge unites them. For anything used on many screens (top bar, sidebar, a confirm dialog, a table toolbar) write a **component** instead: `"components": [{ "id", "name", "usedBy": ["screen ids"] | "all", "reads": [...], "touchpoints": [...] }]`. It is described once and counted once, wherever it appears. Give every screen and component `source`: the files it lives in (`["src/modals/CloseAccount.tsx"]`). After a later build, `tapgraph changed --since <ref>` uses it to tell testers exactly which controls changed; without it, a one-line change marks the whole unit. `usedBy` is required: a generic widget (a date picker, a menu primitive) with no screens attached is dropped from the scenarios, so either attach it to the screens that use it or leave it out and describe its use on those screens. **A modal or dialog is a component with `"dialog": "<the title the user sees>"`** and `usedBy` = the screens that can open it. Its touch points are then matched only while that dialog is open, so `Save` in the Rule dialog and `Save` in the Schedule dialog stay two different touch points; do not rename them to make them unique. If one modal shows different titles (create / edit), give the part of the title that never changes. A popover or sheet without a title has no `dialog`: describe its controls on the screen or component that opens it.
- **`logic`** (stores, hooks, utilities). Usually no screens. Record `state` entries (`id`, `where`, `note`: what clears it, what does not) and anything that corrects NOTES.md. A new state id you had to invent goes under `state` too, so the merge knows it.
- **`server`**. A light pass: no screens. Only note, under `state`, server-side rules a tester could trip over from the UI (validation the client does not mirror, status transitions, idempotency, permission checks).

For `logic` and `server` units you may read for what matters instead of every line, **but say so**: put `"notRead": ["path or area", ...]` in the part. A part that claims a full read it did not do is worse than a part that admits a partial one.

For **each touch point** (button, link, form submit, toggle, row action, menu item, keyboard shortcut, drag target):

- `name`: the text the user reads (resolve i18n keys to the default language). For icon-only controls use the tooltip/aria-label, or `"<icon> icon"`.
- `pattern`: only for controls whose text is data: a regex on the label the recorder will see. A list of similar rows is recorded as `<first row's text> (any of N)`, so `any of \\d+` matches a row. For a single control whose text has a shape, describe the shape (`^-?[\\d.,]+$` for an amount). **Never write `.+`**: a pattern that matches anything is ignored except for repeated rows, and `model check` reports it.
- Two different controls with the same visible text on one screen (two "Delete" buttons): keep the real text and tell them apart with `dialog`, or with `condition`; do not invent text the user never sees.
- `does`: one plain sentence, including the request it sends (`POST /api/orders`). In apps without an HTTP API (a web-worker or desktop backend), name the message or handler instead (`send('transactions-batch-update')`).
- `writes`: every state id it changes, including server data other screens show. Be thorough.
- `goesTo`: screen id, if it navigates. `condition`: when it is visible or enabled, in words (`"a row is selected"`).
- `when`: `"narrow"` or `"wide"`, **only** for something that exists in one layout and not the other. Unlike `condition` it is read by the tool: a tester on a wide window is not asked for narrow-only controls. It can sit on a touch point, a component, a screen, or once at the top of a part whose whole unit is one layout (`{"when": "narrow", "screens": [...]}`).
- `kind`: optional, what sort of control it is (`button`, `menu item`, `field`, ...). It matters for four kinds the recorder cannot see being used: **`shortcut`**, **`drag`**, **`swipe`**, **`hover`**. Name those by what the user does (`"Undo (Ctrl+Z)"`, `"Drag a category to reorder"`, `"Pull to refresh"`); the tester gets a tick box for each instead of automatic detection.
- `note`: optional, anything a later reader should know. Other fields you add are kept and ignored.
- `options`: for a control with a fixed set of values (a select, radio group, checkbox, toggle), the values as the user reads them: `["Standard", "Express", "Pickup"]`, `["off", "on"]`. From these TapGraph builds, per form, the smallest set of value combinations in which every value meets every value of every other control (all pairs). Six switches are 64 combinations and about 8 rows. Controls are paired within one dialog or one shared component. Controls that are simply on the same page (a settings screen) are **not** paired; each gets its values once. If several controls on a page are submitted together, tie them with the same `"form": "Order"` on each. Leave `options` off a control whose value changes nothing in the code path (a purely cosmetic toggle next to a form, say); every option you list becomes rows a person must try.
- `repeat`: set it when **nothing stops a second press while the first is still running**: the handler has no in-flight guard and the control is not disabled (a spinner drawn on an enabled button does not count). Give the reason with file:line as the value: `"repeat": "onSubmit has no pending check; button stays enabled (CreateModal.tsx:100-131)"`. Check this for every control that has `writes`. In the first trial every such control that was tried did create duplicates. Two rules that keep this honest: a menu item or dialog that **closes on the first press** cannot be pressed twice, so it gets no `repeat`; and if the handler is a callback from another file, open that file before deciding (or leave `repeat` out and list the file under `notRead`). A checkbox bound straight to a preference has nothing to repeat.
- `probes`: up to four things worth trying on **this one control** that follow from the code behind it, each `{ "try", "expect", "why" }`. Write them from the validation, parsing and limits you can see: the value the check lets through but the next step chokes on (`parseFloat` accepts `12abc`), the boundary (`maxLength 50`: try 50 and 51), the empty and the whitespace-only value, the format the code normalises (case, separators), what happens on a failed request if the error is swallowed. `why` carries the file:line. Do not write generic advice ("try special characters") that is not grounded in a line of code.

Cases the first trials got wrong or asked about:

- **A menu that opens from a button.** The button is one touch point (no `writes`); every item is its own touch point with its own `writes`. Two menus on one screen with the same item labels (a row menu and a selection menu, both with "Delete"): keep the labels and say which menu in `condition` (`"in the row menu"`). Never add words to `name` that are not on screen.
- **A dialog whose title is data** (a sheet titled with the category or month name): leave `dialog` off and say so in the component's `note`. The tool then recognises the dialog by the controls in it. `dialog` is only for titles, or parts of titles, that never change.
- **Controls drawn by a child from another file** (a shared password form, an autocomplete, menu items passed in as a prop). If that file is in your unit, read it. If it belongs to another unit, write nothing for those controls and list the file under `notRead`; a placeholder touch point ("Menu item") only adds something no one can ever press. The unit that holds the list of items owns them.
- **A control that only opens something** (a dialog, a menu, a sheet): `writes: []`. What happens inside belongs to the controls inside.
- **Rows and other controls named after data** (a category, a payee, a transaction): the recorder sees a list of similar rows as `<first row's text> (any of N)`, so give `name` as what the row is (`"Category row"`) and `pattern: "any of \\d+"`. A single control with a count in its label has a shape: `^\\d+ Tags$`. A single data-named control with no shape at all gets no `pattern`; say in `does` what it shows.
- **A read-only component** with nothing to press: leave it out.
- **A screen another unit declared**: repeat only `id` and `route` and add your touch points. Do not repeat its `reads` or `variants`.
- `options` needs at least two values; a control with one value has no options.
- `source` is a list of files. Line numbers go into the text of `why`, `repeat` and `does`, where a person reads them.

Do not invent. If you cannot tell what something does, write `"does": "UNCLEAR: <what you saw>"`. An honest gap is useful; a guess poisons the model.

One URL can render different things (narrow vs wide layout, a preference, a feature flag). Model that as `variants` of **one** screen (never a second screen id for the same URL) and say in `condition` which touch points belong to which.

Keep `variants` short: at most about six per screen, and only situations in which the tester can do or see something different (empty, with data, error, read-only, narrow). Every variant is a scenario a person has to tick by hand; thirty of them will not be ticked.

Running in parallel: give each sub-agent this file, NOTES.md and its unit ids; it gets a unit with `npx tapgraph setup show <unit-id>` and writes the part file. Units are independent, but **only one coordinator runs `setup done`** (it rewrites the queue file), after checking each part.

## Stage 2 — Merge (automatic)

When the last unit is done, the next `setup next` merges all parts and plans stage 3 by itself. You can also run it by hand:

```bash
npx tapgraph model merge .tapgraph/setup/parts/*.json -o expected-model.json
```

## Stage 3 — Cross-cutting pass, also one item at a time

`npx tapgraph setup next` now hands out cross-cutting items. Each is small enough to do with full attention; none needs the whole model.

**`_cross-journeys`** (one item). You get the list of screens with their touch points and the test files the scanner set aside. Write `journeys` (10–40 for a large product): the flows the business depends on, as ordered steps `{screen, touch}`, each with `priority` `critical` / `high` / `normal`. Use the touch-point names from the lists you are given, exactly: a step inherits that touch point's `pattern` and `dialog`, so you do not repeat them. A control inside a modal is `{screen: <any screen that can open it>, touch, dialog: <the modal's title>}`; it is recognised on every screen that shows the modal. Typing into a field is a step too (`touch` = the field's label). "Arrive on X" (`{screen}` alone) is met by whichever action takes the tester there. Derive them from navigation, README/docs, and the e2e tests (they show what the team already considers a flow).

**`_cross-<state id>`** (one per piece of shared state). You get that state's writers (touch points) and readers (screens) with their source locations. Open the code of every writer and reader; when there are more than about twenty, open the ones that differ most and list the rest under `"notRead"` in the part. Write `hazards` only where you can say concretely what could go wrong; `{"version": 1, "hazards": []}` is a valid and common answer. Look hard for:

- state **not cleared or invalidated** when something it depends on changes (a coupon after its item is removed, a selection after the list refetches, a cached list after a delete);
- **guards that check one condition but not the others** the screen needs (signed in, but cart empty; has role, but record archived);
- **browser Back / refresh / deep link** into a screen that assumes it was reached the normal way (after submit, mid-wizard, after logout);
- **remembered intent** that outlives its moment (return-to URL, pending action, draft, wizard step);
- **double submit** and re-entry: the same action twice, or again after success;
- **role or account switch** without a full reset (previous user's data in a store);
- **optimistic updates** without rollback; **swallowed errors** (a failed request with no visible effect);
- **one user, two places**: two tabs, an action during loading, navigation during an in-flight request;
- **flags and permissions** that hide a button but not the route behind it.

Each hazard: `id`, `name` (what a tester would call it), `risk` (`high` / `medium` / `low`), `why` (the concrete code reason, with file:line), `source`, `steps` (the shortest ordered `{screen, touch}` list that would expose it; a step with only `screen` means "arrive there by any means", which is how Back, reload or a deep link is written), and `watch` (what the tester should look at after the last step, and what the bug would look like). Add `needs` when the sequence cannot be started without something a tester may not have: `"needs": "two signed-in users"`, `"needs": "a bank-linked account"`, `"needs": "narrow window (under 512 px)"`. The panel shows it, so nobody wastes time looking for the first button.

**Steps must be tellable apart.** When the hazard was checked on a real product, the reasons held up and the step lists did not: "delete a category, then delete its group" had been written as four steps all called `Delete`. Name the control the way the screen does *and* say which one in the hazard's `name` or `watch` ("delete category A with transfer to B, then delete A's group with transfer to T"). If the order of two different objects matters, `watch` must spell out the objects. A keyboard shortcut is a step whose `touch` is the name the model gives that shortcut. A hazard is a **hypothesis for a human to test**, not a confirmed bug. Say what you saw; do not overstate.

`setup done` checks the steps of a cross-cutting part against everything read so far and prints the ones whose `touch` matches no touch point on that screen. Fix those before moving on: a step nobody can match is a scenario that can never be completed.

After each item: `npx tapgraph setup done <item-id>`. When `setup next` says ALL DONE:

```bash
npx tapgraph model merge .tapgraph/setup/parts/*.json -o expected-model.json
npx tapgraph model check expected-model.json     # errors, then warnings: fix what you can, report the rest
```

## Stage 4 — Hand over

Write `.tapgraph/setup/REPORT.md`: totals (screens, touch points, components, journeys, hazards by risk), the ten hazards you would test first and why, every `UNCLEAR`, every `notRead`, the warnings `model check` still prints, areas you could not analyse (generated code, remote config, micro-frontends loaded at runtime, screens built from server metadata), and the commit hash you read. Commit `expected-model.json` and `.tapgraph/setup/` to the app repo so the model can be refreshed.

## Refreshing after code changes

Run `npx tapgraph code-scan .` again. Unit ids are stable; a unit stays `done` only if its files are byte-for-byte what was read, so exactly the changed units go back to `pending`. Redo those (overwrite the same part files), then `setup next` re-plans stage 3; redo the items for the state those units touch.

## Quality bar (check yourself before stage 4)

- Every route candidate is a screen in the model or listed under `notScreens` with a reason.
- Pick five screens at random, open the component, and confirm the touch-point names are what a user would actually read.
- Every touch point that changes data (a non-GET request, or a write message to the backend) has `writes`.
- Every hazard's `why` cites code you opened, and its `steps` use touch-point names that exist in the model.
