# Configuration

Optional `tapgraph.config.json` in the working directory, or `--config path`. Every key is optional.

```jsonc
{
  // ---- how snapshots become states (src/core/fingerprint.js) ----
  "granularity": "screen",        // "screen": site chrome is context. "full": chrome is identity.
  "collapseThreshold": 4,         // this many same-structure, differently-named elements = one repeated row
  "collapse": ["li\\.result>a"],  // regexes on element structure: always treat as repeated rows
  "neverCollapse": ["nav"],       // regexes on element structure: never collapse
  "ignore": ["button\\|Chat with us", "link\\|.*ago$"],   // regexes on "role|name": drop volatile elements
  "query": "ignore",              // "ignore" | "keys" | "full": how much of ?query is part of the route
  "chrome": ["div\\.sidebar"],     // regexes on element structure: always site chrome (menus, top bar), whatever the markup says
  "floatSigs": null,              // null: learn controls that come and go on the same address (banners, mode toggles, open menus)
  "dataDialogs": null,            // null: learn dialogs whose title is data (same controls, three or more titles) and treat each kind as one dialog; [] switches it off
                                  // and keep them out of a screen's identity. []: do not. ["button|Take the tour"]: exactly these.
  "numbersAreData": true,         // a control whose whole name is a figure (a table cell, a page number) is data: one touch point
                                  // per kind and never a new state

  // ---- coverage ----
  "testedBy": ["manual", "playwright"],   // trace sources that count as tested

  // ---- crawler ----
  "inputs": { "coupon": "SAVE10", "email": "qa+bot@example.com" },  // regex on field name → value to type
  "deny": "log ?out|sign ?out|delete|pay now",                       // never click labels matching this
  "storageState": "state.json",        // saved login from `tapgraph login`; every crawler session starts from it
  "setup": "crawl-setup.mjs",          // or: module exporting async setup({ context, page, baseUrl }), run in every fresh session
  "resetUrl": "https://staging.example.com/test/reset"   // POSTed before every crawler session to clean server state
}
```

## Tuning guide

| Symptom | Likely cause | Try |
|---|---|---|
| Hundreds of states that look the same | data rows not collapsing, or volatile text in names | first run `tapgraph report graph.json`: it says what was learned as site menu and as "come and go". Then lower `collapseThreshold`, add `collapse`, add `ignore` |
| Two different states of a screen were merged | a control that tells them apart was learned as "come and go" | set `floatSigs` to the list you want (or `[]`) |
| Different dialogs with the same buttons were merged | three or more of them share every control, so their titles were taken for data | set `dataDialogs` to `[]` |
| Many "does not always lead to the same place" findings that are obviously fine | states merged too coarsely | `"granularity": "full"`, or `"query": "keys"` if views differ by query string |
| Timestamps, counters, usernames create new states | volatile element names | `ignore` them |
| Crawler stuck at login or a form | default input values rejected | add `inputs` |
| Crawler pressed something it should not | label not on the deny list | extend `deny`; crawl staging only |
| Header or sidebar buttons treated as page content | app does not use `header`/`nav`/`footer` or ARIA landmarks | usually nothing: a control seen on most routes is learned as chrome when the map is built. Force it with `chrome` if the learning misses (few routes crawled) |
| A screen is named by its URL | the page has no `h1` and no highlighted menu item | load the code model: the panel then uses the model's name for that screen |

The structure string for an element is its tag-and-class path, for example `ul.products>li.card>a.name`. Open a trace file to see the real values for your app.
