# Tiny Shop (demo app)

A nine-screen shop used to prove TapGraph end to end: products, product detail, cart (empty / with items / with coupon), sign in, checkout, confirmation, orders. No dependencies; all client state is in memory, so a fresh tab is a clean session.

```bash
npm run demo:app     # http://localhost:4173
npm run demo         # crawl + happy-path test + graph + charters + map → out/
```

`sample/` holds the output of one `npm run demo` run.

## Planted flow bugs (spoilers)

Both pass the happy-path test in `run-demo.js` and both need a specific order of actions.

1. **Stale coupon crashes the cart.** Add an item → Cart → apply coupon `SAVE10` → Remove the item → Continue shopping → Add an item → Cart. The coupon still points at the removed line; rendering the cart throws `Cannot read properties of undefined (reading 'price')` and the page keeps showing the previous screen under the `#/cart` URL. Cause: `removeLine()` in `public/app.js` detaches the coupon instead of clearing it.
2. **Back after ordering re-submits an empty order.** Complete an order → on the Thank-you screen press browser Back → the checkout form is live again → Place order → `POST /api/orders` returns 400 and the UI shows nothing. Cause: the checkout route never checks that the cart has items, and the failed response is swallowed.

What TapGraph reports for them: a `js-error` finding, an `http-error` finding, and `varying-outcome` findings on the cart link (it sometimes lands on a broken screen). The sign-in button is also reported as varying (it returns you to checkout if that is where you came from); that one is intended behaviour, and is a fair example of a finding a human has to judge.

`tapgraph.config.json` here tells the crawler which coupon code to type.
