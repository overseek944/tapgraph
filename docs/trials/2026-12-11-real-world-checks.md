# Real-world checks, 2026-12-11

Two checks against things this project did not write. Neither is a full trial: no agent has yet read a real codebase end to end, and no tester has used the co-pilot on a real product. They were done to find out what breaks first.

## 1. Code scanner on a large real codebase

Target: cal.com (open source, cloned at depth 1). Next.js + NestJS monorepo.

| | First run | After fixes |
|---|---|---|
| Source files / lines scanned | 4,597 / 380,254 | 4,392 / 343,927 (tests and data set aside) |
| Scan time | 0.5 s | 0.5 s |
| Units | 202 (49 under 300 lines) | 147 (median about 2,500 lines, max 3,993) |
| Route candidates | 165, including API paths and a file name | 107 screens-side, 254 classified as endpoints |

What was wrong and was fixed in `src/setup/scan.js`:

- Dozens of tiny units: small neighbouring folders are now merged.
- Tests, Playwright specs and Storybook stories were queued as app code: now set aside and offered to the journeys pass instead (390 files/folders).
- A 4,767-line list of e-mail domains was a unit: large files that are mostly literals are now set aside as data.
- `path:` inside NestJS controllers and Playwright options was taken for a screen route: server files now yield endpoints, and file names are rejected.
- All units were equal: they are now typed (13 screens, 43 ui, 64 logic, 27 server) and ordered screens first, so the useful part of the model exists early.

What it showed about the playbook (fixed in `agent/SETUP.md`, `mergeModels`, `tapgraph setup screens`):

- Route files are thin wrappers; the buttons live in view components in other units. Two units must be able to describe the same screen, hours apart, so the scanner now assigns one agreed screen id per route and the merge unites touch points by id.
- Headers, sidebars and shared dialogs appear on many screens: parts can now declare `components` with `usedBy`, spread onto screens at merge.
- The hazard pass over a merged model of this size cannot be one prompt: it is now planned per piece of shared state.

Not done: no unit of this codebase was actually read by an agent. Extrapolating linearly, 5–10 lakh lines is roughly 200–450 units.

## 2. Crawler and screen recognition on a real admin UI

Target: AdminLTE 3.2 (open-source admin template: dashboards, widgets, calendar, kanban, mailbox, forms, tables), served locally. The sandbox blocked external fonts, which did not matter.

| | Result |
|---|---|
| Budget | 250 actions, 112 s |
| Screens / full states / actions / sequences | 23 / 52 / 181 / 4,727 |
| Touch points on the first page | 181 (34 in site chrome) |
| Trace size | 10.5 MB before, 5.3 MB after de-duplicating snapshots |
| Graph build | 0.13 s |

What broke and was fixed:

- **A page covered by a loader that never goes away** (a broken install of the template): the crawler spent 100 seconds timing out on every click and learned nothing. The page agent now detects what is on top of each control (`covered`), reports a page-level `blocker`, and neither the crawler nor the side panel offers covered controls. The same run now ends in one second with the reason.
- **A click that starts a download** crashed the crawl. Downloads are now cancelled and noted.
- **Styled checkboxes** (real input hidden under its label) could not be clicked. The crawler now presses the label, as a person does.
- **Icon-only buttons** were all called "button". They are now named by icon class, tooltip or wiring (`bars icon`, `remove`).
- **Five variants of one dashboard** were labelled `#1`–`#5`. Variants are now named by the action that usually leads to them ("Widgets (after “Widgets New”)") when nothing better distinguishes them.

Still weak, seen here: dropdowns, collapsible cards and sidebar state each create a variant of the screen; on a big product that needs configuration (`docs/CONFIG.md`) or better defaults. Charts, maps and the rich-text editor are opaque to the agent.
