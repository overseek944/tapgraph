# Second pass over one unit: probes, options, repeat

You are helping test-plan a real product (Actual Budget, source in `<actual-repo>`, read-only: do not edit, build or run anything there). A first pass already described every screen and control of your unit. Your job is to go back over the **same unit** and add three things to the controls it found. Work only from code you open and read.

Your unit id is given in the task. Do this:

1. Read the unit's existing part file: `<actual-repo>/.tapgraph/setup/parts/<unit-id>.json`. It lists `screens` and `components`, each with `touchpoints` (`name`, sometimes `dialog`, `does`, `writes`).
2. Find the unit's source files: run `node <tapgraph>/bin/tapgraph.js setup show <unit-id>` in `<actual-repo>` (it prints the file list). Open the files and, for each control in the part, find its handler.
3. For the controls where it applies, write:

   - **`repeat`** (a text): set it when **nothing stops a second press while the first is still running**: the handler has no in-flight guard and the control is not disabled while the request or backend call is pending. A spinner drawn on a button that stays enabled does NOT count as a guard. Check every control that has `writes`. The value is the reason with file:line, for example `"onSubmit has no pending check; the button stays enabled (CreateLocalAccountModal.tsx:100-131)"`. If the control IS guarded, leave `repeat` out.

   - **`options`** (a list of texts): for a control with a fixed set of values that changes what the code does (a select, radio group, checkbox, toggle): the values as the user reads them, for example `["off", "on"]` or `["Monthly", "Weekly", "Yearly"]`. Only where the value takes a different code path. Not for free text, not for data-driven lists (accounts, categories, payees).

   - **`probes`** (at most 4 per control): things worth trying on **this one control** that follow from the code behind it. Each is `{ "try": "...", "expect": "...", "why": "file:line and what the code does" }`. Write them from validation, parsing and limits you can actually see:
     - a value the check lets through that the next step mishandles (the check uses `parseFloat`, so `12abc` passes);
     - a boundary (max length, zero, negative, a date before the start);
     - empty and whitespace-only input where the code trims or does not;
     - a format the code normalises or fails to (case, thousands separators, a comma as decimal sign);
     - what the user sees when the request fails, if the error is swallowed.

     `try` is an instruction a tester can follow without reading code. `expect` says what correct behaviour looks like and what the bug would look like. Do not write generic advice ("try special characters") that is not tied to a line of code. No probe is better than a vague one.

4. Write the result to `<actual-repo>/.tapgraph/setup/parts/_probes-<unit-id>.json` in this shape. Use the **same** screen ids, component ids, touch-point `name`s and `dialog`s as the existing part, and include only the controls you add something to:

```json
{
  "version": 1,
  "screens": [
    { "id": "<same id>", "route": "<same route>", "touchpoints": [
      { "name": "<same name>", "dialog": "<same dialog, if the original has one>",
        "repeat": "reason (File.tsx:10-20)",
        "options": ["off", "on"],
        "probes": [ { "try": "...", "expect": "...", "why": "..." } ] }
    ] }
  ],
  "components": [
    { "id": "<same id>", "usedBy": <copy from the original>, "dialog": "<copy, if any>", "touchpoints": [ ... ] }
  ],
  "notRead": ["files or areas of the unit you did not open"]
}
```

5. Validate: `cd <actual-repo> && node <tapgraph>/bin/tapgraph.js setup done _probes-<unit-id> 2>&1 | head -5` will say the id is unknown (that is expected for this pass); instead run
   `node -e 'import("<tapgraph>/src/core/expected.js").then(m=>{const p=JSON.parse(require("fs").readFileSync(process.argv[1]));const e=m.validateModel(p,{partial:true});console.log(e.length?e.join("\n"):"valid")})' <actual-repo>/.tapgraph/setup/parts/_probes-<unit-id>.json`
   and fix anything it reports.

Rules:
- Use absolute paths under `<actual-repo>`. Do not change the original part file. Do not write anywhere else.
- Be honest about what you read. If you did not open a file, list it under `notRead`.
- Quality over quantity: a unit may deserve 10 probes or 60. Every one must cite code.

Your final report (short): how many controls got `repeat`, how many `options`, how many probes; what you did not read; anything in this brief that was wrong or unclear.
