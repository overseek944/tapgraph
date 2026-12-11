# What the code says exists vs what testers have covered

- **Scenarios covered: 9/46** (touch points + cause→effect checks + journeys + risky sequences)
- Screens tested: **7/7** (seen at runtime by anyone, crawler included: 7)
- Touch points tested: **6/18**
- Journeys completed: **0/3**
- Risky sequences (hazards) tried: **0/4**
- Cause → effect checks done: **3/16**
- Screen variants seen: **0/5**
- Counted per role (guest, customer): **8/77**

## Sequences still to walk

- [hazard, high] **Coupon outlives the item it was applied to** — 0/5 steps. Why: removeLine() sets coupon.lineId = null instead of clearing the coupon (app.js:22). The cart renderer then looks the line up by that id and reads .price on the result (app.js:40). Any non-empty cart rendered after that will throw.
- [hazard, high] **Back button after placing an order** — 1/3 steps. Why: The checkout route only checks sign-in, not that the cart has items (app.js:47). Place order empties the cart, so returning with Back shows a live form for an empty cart; the server answers 400 and the handler swallows it (app.js:90).
- [hazard, medium] **Sign-in remembers an abandoned checkout** — 1/4 steps. Why: The checkout guard stores state.next = '#/checkout' (app.js:48) and only a successful sign-in clears it (app.js:85). Leaving the sign-in page and signing in later from the header still jumps to checkout.
- [hazard, medium] **Previous user's orders after sign out** — 1/3 steps. Why: Sign out only clears state.user (app.js:75); state.orders and the cart are kept, and the Orders screen has no sign-in guard (app.js:57).
- [journey, critical] **Buy one item** — 0/6 steps
- [journey, high] **Buy with a coupon** — 1/4 steps
- [journey, normal] **Change your mind in the cart** — 0/4 steps

## Cause → effect checks still open

- Add to cart on Products, then check Cart. “Add to cart” changes cart.lines, which Cart shows
- Add to cart on Products, then check Checkout. “Add to cart” changes cart.lines, which Checkout shows
- Sign out on Products, then check Checkout. “Sign out” changes user, which Checkout shows
- Add to cart on Product page, then check Products. “Add to cart” changes cart.lines, which Products shows
- Add one on Cart, then check Products. “Add one” changes cart.lines, which Products shows
- Add one on Cart, then check Checkout. “Add one” changes cart.lines, which Checkout shows
- Remove on Cart, then check Products. “Remove” changes cart.lines, which Products shows
- Remove on Cart, then check Checkout. “Remove” changes cart.lines, which Checkout shows
- Checkout on Cart, then check Sign in. “Checkout” changes next, which Sign in shows
- Sign in on Sign in, then check Products. “Sign in” changes user, which Products shows
- Sign in on Sign in, then check Checkout. “Sign in” changes user, which Checkout shows
- Place order on Checkout, then check Products. “Place order” changes cart.lines, which Products shows
- Place order on Checkout, then check Cart. “Place order” changes cart.lines, cart.coupon, which Cart shows

## Done for some roles but not all

- Product name link on Products: still to do as **guest**
- Add to cart on Product page: still to do as **guest**
- Checkout on Cart: still to do as **guest**
- Add to cart on Product page, then check Cart: still to do as **guest**
- Add to cart on Product page, then check Checkout: still to do as **guest**

## Screen variants nobody has ticked

- Cart: empty
- Cart: with items
- Cart: with coupon applied
- Orders: no orders
- Orders: with orders

## Touch points in the code that no tester has used

- Add to cart on Products — adds the product to the cart or increases its quantity; no request
- Cart on Products — opens the cart
- Orders on Products — opens the order list
- Sign in on Products — opens sign-in; does NOT clear the remembered return target
- Sign out on Products — clears the user only; cart and orders stay
- Back to products on Product page
- Add one on Cart — quantity +1
- Remove on Cart — removes the line; if the coupon pointed at it, the coupon is detached but kept
- Apply coupon on Cart — code SAVE10 attaches a 10% coupon to the FIRST line; any other code is ignored silently
- Remove coupon on Cart
- Continue shopping on Cart
- Continue shopping on Orders
