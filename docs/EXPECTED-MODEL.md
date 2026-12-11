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
  "app": { "name": "...", "repo": "...", "commit": "abc123", "framework": ["Next.js"], "generatedBy": "..." },

  "state": [                         // pieces of state that outlive one screen
    { "id": "cart.coupon", "where": "zustand store cartStore.coupon", "note": "points at one cart line by id" }
  ],

  "screens": [
    {
      "id": "cart",                  // stable, unique
      "name": "Cart",                // what a tester calls it
      "route": "/cart",              // URL pattern: /orders/:id, /orders/[id], #/cart all work
      "source": ["src/pages/Cart.tsx:12"],
      "roles": ["customer"], "guards": ["signed in"],
      "variants": ["empty", "with items", "with coupon"],
      "reads": ["cart.lines", "cart.coupon"],
      "touchpoints": [
        {
          "name": "Apply coupon",    // the text the user reads
          "pattern": null,           // optional regex on the recorded label, for data-driven controls ("any of \\d+")
          "kind": "button",
          "does": "POST /api/cart/coupon; attaches the coupon to the first line",
          "writes": ["cart.coupon"],
          "goesTo": null,            // screen id when it navigates
          "condition": "cart has items and no coupon"
        }
      ]
    }
  ],

  "journeys": [
    { "id": "buy-one", "name": "Buy one item", "priority": "critical",   // critical | high | normal
      "steps": [ { "screen": "products", "touch": "Add to cart" }, { "screen": "cart", "touch": "Checkout" } ] }
  ],

  "hazards": [
    { "id": "stale-coupon", "name": "Coupon outlives the item it was applied to", "risk": "high",   // high | medium | low
      "why": "removeLine() nulls coupon.lineId instead of clearing the coupon (cart.ts:22); the cart render dereferences it (Cart.tsx:40).",
      "source": ["src/store/cart.ts:22", "src/pages/Cart.tsx:40"],
      "watch": "The cart must show the new item and a total. A blank or stale page is the bug.",
      "steps": [ { "screen": "cart", "touch": "Apply coupon" }, { "screen": "cart", "touch": "Remove" },
                 { "screen": "products", "touch": "Add to cart" }, { "screen": "products", "touch": "Cart" } ] }
  ]
}
```

A step with only `screen` means "arrive on that screen by any means", which is how browser Back, a reload or a deep link is expressed.

## How it is matched to the running app

- **Screens** match runtime states by route shape. `/orders/[id]`, `/orders/{id}` and `/orders/:orderId` are the same route as the recorded `/orders/:id`.
- **Touch points** match recorded actions on those states by name: case and punctuation are ignored, numbers are treated as equal, and a contained name matches (`Cart` matches `Cart (3)`). Use `pattern` when the text is data.
- **Journeys and hazards** count as walked when their steps appear in order within one tester session. Other actions in between are allowed.

Mismatches are information: a screen seen at runtime that the model lacks is listed as "not in the code model" (model gap, or a page nobody knew about); a model screen never reached is a testing gap or dead code.

## Commands

```bash
tapgraph model check expected-model.json
tapgraph model merge .tapgraph/setup/parts/*.json -o expected-model.json
tapgraph gaps graph.json --model expected-model.json -o gaps.md
```
