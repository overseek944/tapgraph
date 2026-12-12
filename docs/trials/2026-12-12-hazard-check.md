# Hazard check: are the risky sequences written from code real?

Date: 2026-12-12. Follows [the Actual Budget trial](2026-12-11-actual-budget.md), which ended with 174 hazards that nobody had tried. This is task `docs/prompts/tasks/05-verify-hazards.md`.

**Result.** Every hazard that could be set up was real. 11 were tried in the running app and **all 11 behaved as the hazard said**. 9 of those look like defects, 2 are real behaviour that the product may intend. One more attempt could not be driven through the UI. 14 were not tried: 8 need a setup that was not available (multi-user sign-in, a linked bank, the desktop build, two tabs in sync), 6 need a long scripted setup.

That is a small sample, chosen partly by what could be set up, and the high-risk ones are probably the best ones. It does not show that all 174 are real. It does show that the code-reading pass is not producing noise.

Nothing was reported to the Actual project from here. Whether and how to report is the owner's decision (see the end).

## How it was checked

1. **Read the cited code.** For each hazard, the lines in `source` were opened and compared with `why`.
2. **Try it.** A script follows the hazard's `steps` in the published build (`@actual-app/web@26.12.0`), with the product's own sync server (`@actual-app/sync-server@26.12.0`) where a server was needed, and looks for what `watch` describes. Each script has a control where it matters (single click vs double click; with and without the injected failure). Scripts: [actual-budget/verify/](actual-budget/verify/).

Failures were injected only at the network edge of the test browser (one request answered with an error), never by changing the product.

## High risk: all 11

| # | Hazard | Code says what the hazard says | Tried | Outcome |
| --- | --- | --- | --- | --- |
| 1 | Deleting a category group re-routes transactions of a category deleted earlier | yes | yes | **Defect.** Food deleted with transfer to Cell; then its group deleted with transfer to Power. The transactions that had moved to Cell now show Power. ![](actual-budget/hazard-category-forwarding.png) |
| 2 | Import button can be pressed twice | yes | yes | **Defect**, with "Merge with existing transactions" off: two quick clicks import every row twice (control: one click imports once; with merging on, the duplicates are merged away). |
| 3 | (withheld) session handling when connecting to another server | yes | yes | **Defect, security-relevant.** Reproduced with a second local server that only records requests. Details are not in this repository; they were handed to the owner. |
| 4 | "Delete from all devices" reports success when the server copy was not removed | yes | yes | **Defect.** With the server's delete request failing, the dialog closes with no error and the file is still listed. |
| 5 | Reset sync fails at the upload step and the Reset sync button disappears | yes | yes | **Defect.** With the upload answered by an error: one alert, then the Reset sync button is gone, also after a reload (control without the failure: button stays). |
| 6 | Deleting a payee that transactions and rules still use | yes | yes | **Real behaviour, possibly intended.** No confirmation; the transaction's payee cell is blank afterwards and the rule reads "payee is (deleted)". |
| 7 | Privacy mode on, but the narrow layout shows real amounts | yes | yes | **Real behaviour, known to the authors** (the code says "Limit mobile support for now"). Amounts masked at desktop width are plain at 480 px, and there is no toggle there. ![](actual-budget/hazard-privacy-narrow.png) |
| 8 | Select all while filtered selects every user | yes | no | needs multi-user sign-in (OpenID provider) |
| 9 | A user selected earlier is deleted although a filter hides them | yes | no | same |
| 10 | Failed ownership transfer still closes the dialog | yes | no | same |
| 11 | Close account fails on a stale balance but the bank link is already gone | yes | no | needs a bank-linked account |

## Medium risk: a sample of 15 of 95 (every sixth, sorted by id)

| Hazard | Tried | Outcome |
| --- | --- | --- |
| Pressing Create twice makes two accounts with the same name | yes | **Defect.** Two quick clicks: two accounts "Twice", 10.00 each. |
| Reloading the narrow payee edit page bounces to the list | yes | **Defect.** Reload of `/payees/<id>` at 480 px lands on the payee list. |
| Turning Currency support off permanently clears the default currency | yes | **Defect or intended data loss.** USD set; flag off, on: "None". |
| Deleted tag still present in transaction notes, then re-created blank | yes | **Defect or quirk.** `#groceries` had its own colour; after Delete and "Discover new tags" it is back with the default colour. |
| Hold with nothing left to budget does nothing and says nothing | attempted | **Could not drive it**: the script never got the To Budget menu to open. Says nothing about the hazard. |
| Full-screen "Loading…" can get stuck; stale bank callback; rule prefill after Back; collapse state after a drag; page moves between URLs; create schedules after close; automatic backup erases the original; export after report delete; saved-filter stale name; register not refetched | no | not tried: 4 need a setup that was not available (bank, desktop build, two synced tabs, forced storage failure), 6 were left out because each needs a long scripted setup |

## Totals

| | High (11) | Medium sample (15) |
| --- | --- | --- |
| Cited code matches the claim | 11 of 11 | 4 of 4 read |
| Tried in the running app | 7 | 5 |
| Behaved as the hazard said | 7 | 4 |
| Attempt failed for reasons unrelated to the hazard | 0 | 1 |
| Not tried | 4 | 10 |

Of the 11 that reproduced: 9 defects (one of them arguably a quirk), 2 real behaviours that may be intended.

## Second pass: things to try on single controls

After the hazard check, twelve of the 95 units were read a second time by agents ([second-pass-brief.md](actual-budget/second-pass-brief.md)) to add the new kinds of scenario: `probes` (things worth trying on one control, from its validation and parsing code), `repeat` (nothing blocks a second press) and `options` (values of selects and switches, for combinations). Each agent took one to three minutes and 90k to 150k tokens.

Result for those twelve units: 573 things to try (93 of them "press it twice quickly") and 151 value combinations. Seven of the probes were tried in the running app ([p-probes.mjs](actual-budget/verify/p-probes.mjs), [p-probes2.mjs](actual-budget/verify/p-probes2.mjs)):

| Probe (as the panel shows it) | Outcome |
| --- | --- |
| Add account: enter `1e3` as the balance. "Rejected, or 1000; a bug is a balance of 13" | **As predicted: the account is created with 13.00.** |
| Add account: enter `12abc` as the balance | **As predicted: accepted, 12.00.** |
| Budget cell: type `12abc`, Enter | **As predicted: 12.00 is budgeted.** |
| Add a category whose name is only spaces | **As predicted: a category with an empty name appears.** ![](actual-budget/probe-blank-names.png) |
| Add a group whose name is only spaces | **As predicted: a blank group row is created.** |
| Add `Food ` (trailing space) next to `Food`. "Bug: two categories named Food" | **Not as predicted:** it is rejected. But the message reads "already exists in group 'fc3825fd-…'": a raw id where the group's name should be. |
| Create group `bills2` next to `Bills2`. "Bug: duplicate accepted on create" | **Not as predicted:** it is refused. But as "Something internally went wrong… report this on GitHub", not as a validation message. |

Five of seven did exactly what the probe said. The other two were wrong about the outcome and still landed on a flaw, because they sent the tester to a place where the code is thin.

Weak spot seen in the reports: `repeat` was over-assigned in one unit (26 menu items flagged because "this component adds no guard", without opening the handler). A menu that closes on the first press cannot be pressed twice; the playbook now says so, and says to follow the handler when it lives in another file.

## What this changes

- **Stage 3 of the setup is worth its cost on this product.** About 2.2 million tokens produced 174 hazards; the ones tried were specific enough to script, and correct.
- **The step lists were less reliable than the reasons.** In every case the script was written from `why` and `watch`, because the `steps` were too coarse to follow (a hazard that needs "delete A, then delete its group" had four steps all called "Delete"). The playbook now asks for steps a tester can tell apart.
- **"Needs setup" should be explicit.** Four of the eleven high-risk hazards cannot be tried without a second user or a linked bank. A hazard now carries `needs` (free text: "two users", "a linked bank account") so the panel can say so instead of offering a sequence the tester cannot start.
- **Double-submit is a pattern, not three hazards.** Import, Create account and (untested) several others share one cause: a button that shows a spinner but is not disabled. The agents found it separately each time. A mechanical "press every state-changing button twice" scenario would cover it everywhere; see the roadmap.

## For the owner: reporting upstream

Eight defects in someone else's product were confirmed here, one of them security-relevant. Nothing was sent anywhere.

- The security-relevant one should go to the maintainers privately first (the project's security policy). Its description has been removed from the files in this repository's current tree, **but the original hazard text is in this repository's history** (commit `b4399be`, inside `expected-model.json.gz` and `gaps-after-one-session.md`). Report it, or rewrite that history, before making this repository public.
- The others are ordinary bugs and can be reported as issues if you want to. The scripts in `actual-budget/verify/` are the reproductions.
