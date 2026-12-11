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
| Hundreds of states that look the same | data rows not collapsing, or volatile text in names | lower `collapseThreshold`, add `collapse`, add `ignore` |
| Many "does not always lead to the same place" findings that are obviously fine | states merged too coarsely | `"granularity": "full"`, or `"query": "keys"` if views differ by query string |
| Timestamps, counters, usernames create new states | volatile element names | `ignore` them |
| Crawler stuck at login or a form | default input values rejected | add `inputs` |
| Crawler pressed something it should not | label not on the deny list | extend `deny`; crawl staging only |
| Header buttons treated as page content | app does not use `header`/`nav`/`footer` or ARIA landmarks | (roadmap: configurable chrome selectors) |

The structure string for an element is its tag-and-class path, for example `ul.products>li.card>a.name`. Open a trace file to see the real values for your app.
