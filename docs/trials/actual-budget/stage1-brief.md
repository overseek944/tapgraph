# Brief for a Stage 1 unit agent

You are one of several agents doing STAGE 1 of a codebase-reading playbook on the open-source app Actual Budget, cloned at <actual-repo>. You only read application code; you write only the part files named below. Do NOT run `setup done`, do NOT edit queue.json or batches.json, do NOT modify application code.

Your batch number N (1-based) was given to you in your prompt. Get its unit ids with:

    node -e "console.log(require('<actual-repo>/.tapgraph/setup/batches.json')[N-1].ids.join('\n'))"     # replace N

Do this:

1. Read <tapgraph>/agent/SETUP.md (Stage 1 and the touch-point rules; skim the rest) and <tapgraph>/docs/EXPECTED-MODEL.md (the JSON shape). Then read ALL of <actual-repo>/.tapgraph/setup/NOTES.md including the "Coordinator addendum" at the end: it has the canonical screen ids, the state ids you must use in `writes`/`reads`, and the modal convention.
2. For EACH unit id in your batch: run `cd <actual-repo> && node <tapgraph>/bin/tapgraph.js setup show <unit-id>` to get its kind and file list. Read every listed file completely (large files in chunks). Follow imports into other files only as far as needed to know what a control does.
3. Write the part file to exactly the `writePartTo` path shown (under <actual-repo>/.tapgraph/setup/parts/). It must be valid JSON starting with {"version": 1, ...}. What goes in depends on the unit kind, as SETUP.md says (screens / components incl. modals with a "dialog" title / state / notScreens). Use plain user-visible names for touch points (resolve i18n to the English default). Be thorough with `writes` (on touch points) and `reads` (on screens/components), using NOTES.md state ids exactly. If you cannot tell what something does write "does": "UNCLEAR: ...". Do not invent. A unit with nothing user-facing still gets a part file, e.g. {"version":1,"screens":[],"state":[]}.
4. Validate each part and fix anything reported:

       cd <actual-repo> && node --input-type=module -e "import {validateModel} from '<tapgraph>/src/core/expected.js'; import {readFileSync} from 'node:fs'; const e=validateModel(JSON.parse(readFileSync(process.argv[1],'utf8')),{partial:true}); console.log(e.length?e.join('\n'):'valid')" <part-file>

Your final reply must be SHORT (max 8 lines): for each unit: id, counts of screens / components / touch points written, number of UNCLEAR entries; then at most 2 lines on problems with the playbook or NOTES.md (instructions that were unclear, missing or wrong for this code). No other text.
