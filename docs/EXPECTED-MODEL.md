# Expected model (`expected-model.json`)

What an agent that read the codebase says should exist. Produced by following `agent/SETUP.md`. A worked example is `examples/demo-app/expected-model.json`.

It is a **prior**, not evidence. Nothing in it counts as seen or tested until a browser session confirms it. It does three jobs:

1. **Denominator.** "The code has 140 screens; testers have reached 37."
2. **Meaning.** For each touch point, what it does behind the scenes, shown to the tester next to the button.
3. **Which sequences matter.** Hazards are orders of actions the code suggests could break. Out of thousands of possible sequences these are the ones to walk first.

## Shape (version 1)

```jsonc
{
  "version": 1,
  "app": { "name": "...", "repo": "...", "commit": "abc123", "framework": ["Next.js"], "generatedBy": "...",
           "narrowBelow": 768 },      // optional: window width in px under which the narrow layout shows

  "state": [                         // pieces of state that outlive one screen
    { "id": "cart.coupon", "where": "zustand store cartStore.coupon", "note": "points at one cart line by id" }
  ],

  "screens": [
    {
      "id": "cart",                  // stable, unique
      "name": "Cart",                // what a tester calls it
      "route": "/cart",              // URL pattern: /orders/:id, /orders/[id], #/cart all work; a trailing /* covers any deeper path
      "routes": ["/basket"],         // optional: other URLs that show the same screen
      "source": ["src/pages/Cart.tsx:12"],   // the files it lives in; `tapgraph changed` uses this
      "when": null,                  // "narrow" or "wide" when this screen (or component, or touch point) exists in one layout only
      // on a touch point, "kind": "shortcut" | "drag" | "swipe" | "hover" means the recorder cannot see it used: the tester gets a "Use it" tick box
      "roles": ["customer"], "guards": ["signed in"],
      "variants": ["empty", "with items", "with coupon"],
      "reads": ["cart.lines", "cart.coupon"],
      "touchpoints": [
        {
          "name": "Apply coupon",    // the text the user reads
          "pattern": null,           // optional regex on the recorded label, for controls whose text is data (see "Patterns")
          "dialog": null,            // set when the control lives in a dialog on this screen: the dialog's title
          "kind": "button",
          "does": "POST /api/cart/coupon; attaches the coupon to the first line",
          "writes": ["cart.coupon"],
          "goesTo": null,            // screen id when it navigates
          "condition": "cart has items and no coupon",
          "options": null,           // values of a select / checkbox / radio group: ["Standard", "Express"]; drives combinations
          "form": null,              // ties optioned controls on a page into one form ("Order"); a dialog or component is one already
          "repeat": null,            // set (with the code reason) when nothing blocks a second press while the first runs
          "probes": [                // things worth trying on this one control, from the code behind it
            { "try": "Apply a code that does not exist", "expect": "a message; nothing at all is a gap",
              "why": "a wrong code only re-renders the cart (app.js:82)" }
          ]
        }
      ]
    }
  ],

  "components": [                    // shared UI, described once and counted once, wherever it appears
    { "id": "top-bar", "name": "Top bar", "usedBy": "all",      // or ["cart", "checkout"]
      "reads": ["auth.user"],
      "touchpoints": [ { "name": "Sign out", "writes": ["auth.user"] } ] },
    { "id": "modal-rule", "name": "Rule editor", "dialog": "Rule",   // a modal: its controls match only while a dialog titled "Rule" is open
      "usedBy": ["rules", "payees"],
      "touchpoints": [ { "name": "Save", "writes": ["server.rules"] } ] }
  ],

  "journeys": [
    { "id": "buy-one", "name": "Buy one item", "priority": "critical",   // critical | high | normal
      "steps": [ { "screen": "products", "touch": "Add to cart" }, { "screen": "cart", "touch": "Checkout" } ] }
  ],

  "hazards": [
    { "id": "stale-coupon", "name": "Coupon outlives the item it was applied to", "risk": "high",   // high | medium | low
      "needs": null,                 // what a tester must have before starting: "two signed-in users", "narrow window"
      "why": "removeLine() nulls coupon.lineId instead of clearing the coupon (cart.ts:22); the cart render dereferences it (Cart.tsx:40).",
      "source": ["src/store/cart.ts:22", "src/pages/Cart.tsx:40"],
      "watch": "The cart must show the new item and a total. A blank or stale page is the bug.",
      "steps": [ { "screen": "cart", "touch": "Apply coupon" }, { "screen": "cart", "touch": "Remove" },
                 { "screen": "products", "touch": "Add to cart" }, { "screen": "products", "touch": "Cart" } ] }
  ]
}
```

A step with only `screen` means "arrive on that screen by any means", which is how browser Back, a reload or a deep link is expressed. It is met by whichever action takes the tester there, including the action of the step before it.

A step that names a touch point of the model **is** that touch point: it inherits the touch point's `pattern` and `dialog`. A control in a shared component (a modal, the sidebar) is recognised on every screen that shows the component, whichever screen the step names. Typing into a field meets a step whose `touch` is the field's label.

Parts may also carry `notScreens` (`[{route, why}]`) and `notRead` (what the agent admits it did not read). The merge keeps both.

## Scenarios: the finite list

From the model, TapGraph derives the full list of scenarios a tester can complete:

| Kind | One per | Generated by |
|---|---|---|
| Touch point | touch point of a screen or of a shared component (a component's control counts once, not once per screen) | the model |
| Cause → effect check | each action that `writes` state X, followed once by a look at another place that `reads` X; and each such place, looked at once after a change | **mechanically**, from `writes`/`reads` |
| Screen variant | entry in a screen's `variants` | the model; ticked by the tester in the side panel |
| Thing to try | entry in a touch point's `probes`, plus "press it twice quickly" where `repeat` is set | the setup agent, from the code behind that control; ticked by the tester |
| Combination | row of an all-pairs set over the `options` of the controls in one form (a dialog, a shared component, or controls tied with `form`); a loose control on a page gets each value once | **mechanically**, from `options`; ticked by the tester |
| Journey | entry in `journeys` | the setup agent |
| Risky sequence | entry in `hazards` | the setup agent |

**Roles.** When a screen lists `roles`, every scenario that starts on it is owed once per role. The tester states their role in the side panel (the crawler with `--role`); `tapgraph gaps` and the panel show both the plain count and the per-role count, and list what is "done for some roles but not all".

**Combinations.** "All permutations and combinations" of a form with six switches is 64 submissions, of ten switches 1,024. Almost all defects that depend on values depend on one value or on two values together, so TapGraph lists the all-pairs set: every value of every control at least once with every value of every other control (about 8 rows for six switches). A form with one optioned control gets each value once. The rows cannot be recognised from a recording, because field values are never recorded; the tester sets the form like a row, submits, and ticks it.

**Why cause → effect is not "every action × every place".** On a real product that product is tens of thousands of pairs (35,180 on Actual Budget) and nobody would finish it. The list uses the "each choice" rule from combinatorial testing: every cause at least once, every place that shows an effect at least once (2,422 on the same product). The full pair count is printed next to it as a number, so the reduction is visible.

`writes` and `reads` therefore matter a great deal: they are what turns "press this" into "press this, then go and check that". Be thorough with them during setup. `tapgraph gaps` prints `Scenarios covered: n/N`; the side panel shows the same number live.

## How it is matched to the running app

- **Screens** match runtime states by route shape. `/orders/[id]`, `/orders/{id}` and `/orders/:orderId` are the same route as the recorded `/orders/:id`. A parameter also covers a literal segment (`/accounts/:id` matches `/accounts/onbudget`), unless another screen has that exact route.
- **Touch points** match recorded actions on those states by name: case and punctuation are ignored and numbers are treated as equal. **One click is one control**: of all the names on the screen, only the best fit counts. An exact name always wins; otherwise one name may contain the other as whole words if it covers at least half of it (`Cart` matches `Cart (3)`; `Budget` does not match `Rename budget`).
- **Dialogs.** While a dialog is open, only its controls can match, and a control with a `dialog` never matches when none is open. The dialog is found by its title (equal, or nearly: "Edit rule" / "Edit rule: Groceries"). Titles change with mode and data, so a dialog whose title the model does not know is recognised by what is in it: the dialog or shared component whose controls cover most of what is on screen, if one clearly does. A dialog the model does not have matches nothing; the page behind it is never credited.
- **Layouts.** With `app.narrowBelow` set, a recorded state is narrow or wide by its window width, and anything marked `when` for the other layout is left out. A whole part can say `"when": "narrow"` once at the top (a `mobile/` directory); the merge stamps its controls.
- **Typing** into a field counts as using that field's touch point. Values are never recorded.
- **Journeys and hazards** count as walked when their steps appear in order within one tester session. Other actions in between are allowed. In the side panel a sequence shows as "in the middle of" only after one of its controls has been pressed; standing on its first screen is not enough.

### Patterns

Use `pattern` only when a control's text is data. The recorder labels a list of similar rows `<first row's text> (any of N)`, so `any of \\d+` matches a row. For a single control whose text has a shape, describe the shape (`^-?[\\d.,]+$`).

A pattern that matches anything (`.+`) says nothing and would tick its touch point on every click. Such a pattern only matches repeated rows, and only when exactly one touch point of that kind could be meant; `model check` lists them.

### Known ways the count can be off

`tapgraph model check` prints these as warnings:

- the same name in two components on one screen (an old and a new sidebar, a wide and a narrow menu): one click ticks both;
- two screen ids on one URL;
- catch-all patterns (above);
- steps whose `touch` is not a touch point of the model on that screen;
- state ids used in `reads`/`writes` but not described under `state`;
- screens with more than eight variants; `when` used without `app.narrowBelow`.

## Changed in this build

`tapgraph changed --since <git ref>` writes `.tapgraph/changed.json`: the screens and components whose code differs from that ref (through `source` where the model names files, otherwise through the setup unit that contains the file) and the hazards whose `source` cites a changed file. Given to `serve`, `gaps` or `signoff` with `--changed`, those controls are owed a test in a session started after the list was made. Ordinary coverage is not rewritten; "changed and tested again" is counted next to it.

Mismatches are information: a screen seen at runtime that the model lacks is listed as "not in the code model" (model gap, or a page nobody knew about); a model screen never reached is a testing gap or dead code.

## Commands

```bash
tapgraph model check expected-model.json          # errors, then warnings (--all for every warning, --warnings file to save them)
tapgraph model merge .tapgraph/setup/parts/*.json -o expected-model.json
tapgraph gaps graph.json --model expected-model.json [--changed changed.json] -o gaps.md
tapgraph changed --since v2.13.0
tapgraph signoff graph.json --model expected-model.json --changed .tapgraph/changed.json --require changed=100,critical=100
```
