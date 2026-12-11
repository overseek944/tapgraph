# Test charters

Walk each charter from a fresh session. **NEW** = this action has never been tested from this screen. **SEQ** = the action is tested, but never right after the previous step.

## Charter 1 — 12 untested actions, 11 untested sequences

Start at: **Products** (http://localhost:4173/)

1. Click “Add to cart” → expect **Products** `NEW`
2. Click “Cart (#)” → expect **Cart [Apply coupon]** `NEW`
3. Click “Add one” → expect **Cart [Apply coupon]** `NEW`
4. Click “Remove” → expect **Cart [Continue shopping]** `NEW`
5. Click “Continue shopping” → expect **Products** `NEW`
6. Click “Products” → expect **Products** `NEW`
7. Click “Cart (0)” → expect **Cart [Continue shopping]** `NEW`
8. Click “Products” → expect **Products** `NEW`
9. Click “Orders” → expect **Orders** `NEW`
10. Click “Continue shopping” → expect **Products** `NEW`
11. Click “Sign in” → expect **Sign in** `NEW`
12. Click “Sign in” → expect **Products** `NEW`

## Charter 2 — 8 untested actions, 11 untested sequences

Start at: **Products** (http://localhost:4173/)

1. Click “Enamel mug (any of 6)” → expect **#/product/:id**
2. Click “Back to products” → expect **Products** `NEW`
3. Click “Enamel mug (any of 6)” → expect **#/product/:id** `SEQ`
4. Click “Products” → expect **Products** `NEW`
5. Click “Enamel mug (any of 6)” → expect **#/product/:id** `SEQ`
6. Click “Cart (0)” → expect **Cart [Continue shopping]** `NEW`
7. Click “Cart (0)” → expect **Cart [Continue shopping]** `NEW`
8. Click “Orders” → expect **Orders** `NEW`
9. Click “Products” → expect **Products** `NEW`
10. Click “Enamel mug (any of 6)” → expect **#/product/:id** `SEQ`
11. Click “Orders” → expect **Orders** `NEW`
12. Click “Cart (0)” → expect **Cart [Continue shopping]** `NEW`

## Charter 3 — 6 untested actions, 10 untested sequences

Start at: **Products** (http://localhost:4173/)

1. Click “Enamel mug (any of 6)” → expect **#/product/:id**
2. Click “Sign in” → expect **Sign in** `NEW`
3. Click “Sign in” → expect **Products** `SEQ`
4. Click “Enamel mug (any of 6)” → expect **#/product/:id** `SEQ`
5. Press browser Back → expect **Products** `NEW`
6. Click “Enamel mug (any of 6)” → expect **#/product/:id** `SEQ`
7. Click “Add to cart” → expect **#/product/:id**
8. Click “Cart (#)” → expect **Enamel mug** `NEW` ⚠ seen error: Cannot read properties of undefined (reading 'price')
9. Click “Add to cart” → expect **Enamel mug** `NEW`
10. Click “Back to products” → expect **Products** `NEW`
11. Click “Cart (#)” → expect **Cart [Apply coupon]** `SEQ`
12. Click “Apply coupon” → expect **Cart [Remove coupon]** `NEW`

## Charter 4 — 5 untested actions, 11 untested sequences

Start at: **Products** (http://localhost:4173/)

1. Click “Cart (0)” → expect **Cart [Continue shopping]**
2. Click “Sign in” → expect **Sign in** `NEW`
3. Click “Sign in” → expect **Products** `SEQ`
4. Click “Add to cart” → expect **Products** `SEQ`
5. Click “Enamel mug (any of 6)” → expect **#/product/:id** `SEQ`
6. Click “Cart (#)” → expect **Enamel mug** `SEQ` ⚠ seen error: Cannot read properties of undefined (reading 'price')
7. Click “Products” → expect **Products** `NEW`
8. Click “Cart (#)” → expect **Cart [Apply coupon]** `SEQ`
9. Click “Checkout” → expect **Checkout** `NEW`
10. Click “Products” → expect **Products** `NEW`
11. Click “Cart (#)” → expect **Cart [Apply coupon]** `SEQ`
12. Click “Products” → expect **Products** `NEW`

## Charter 5 — 4 untested actions, 10 untested sequences

Start at: **Products** (http://localhost:4173/)

1. Click “Orders” → expect **Orders**
2. Click “Orders” → expect **Orders** `NEW`
3. Click “Sign in” → expect **Sign in** `NEW`
4. Click “Sign in” → expect **Products** `SEQ`
5. Click “Products” → expect **Products** `SEQ`
6. Click “Enamel mug (any of 6)” → expect **#/product/:id** `SEQ`
7. Click “Add to cart” → expect **#/product/:id**
8. Click “Add to cart” → expect **#/product/:id** `SEQ`
9. Click “Back to products” → expect **Products** `SEQ`
10. Click “Cart (#)” → expect **Cart [Apply coupon]** `SEQ`
11. Click “Cart (#)” → expect **Cart [Apply coupon]** `NEW`
12. Click “Orders” → expect **Orders** `NEW`

## Charter 6 — 3 untested actions, 9 untested sequences

Start at: **Products** (http://localhost:4173/)

1. Click “Sign in” → expect **Sign in**
2. Click “Products” → expect **Products** `NEW`
3. Click “Enamel mug (any of 6)” → expect **#/product/:id** `SEQ`
4. Click “Sign in” → expect **Sign in**
5. Click “Cart (0)” → expect **Cart [Continue shopping]** `NEW`
6. Press browser Back → expect **Sign in** `NEW`
7. Click “Sign in” → expect **Products** `SEQ`
8. Click “Cart (0)” → expect **Cart [Continue shopping]** `SEQ`
9. Click “Continue shopping” → expect **Products** `SEQ`
10. Click “Enamel mug (any of 6)” → expect **#/product/:id** `SEQ`
11. Click “Add to cart” → expect **#/product/:id**
12. Click “Products” → expect **Products** `SEQ`

## Charter 7 — 5 untested actions, 10 untested sequences

Start at: **Products** (http://localhost:4173/)

1. Click “Sign in” → expect **Sign in**
2. Click “Orders” → expect **Orders** `NEW`
3. Press browser Back → expect **Sign in** `NEW`
4. Click “Sign in” → expect **Products** `SEQ`
5. Click “Orders” → expect **Orders** `SEQ`
6. Press browser Back → expect **Products** `NEW`
7. Click “Enamel mug (any of 6)” → expect **#/product/:id** `SEQ`
8. Click “Add to cart” → expect **#/product/:id**
9. Click “Orders” → expect **Orders** `SEQ`
10. Click “Cart (#)” → expect **Cart [Continue shopping]** `NEW` ⚠ seen error: Cannot read properties of undefined (reading 'price')
11. Click “Cart (#)” → expect **Cart [Continue shopping]** `NEW`
12. Click “Continue shopping” → expect **Products** `SEQ`

## Charter 8 — 2 untested actions, 10 untested sequences

Start at: **Products** (http://localhost:4173/)

1. Click “Sign in” → expect **Sign in**
2. Click “Sign in” → expect **Sign in** `NEW`
3. Click “Sign in” → expect **Products** `SEQ`
4. Click “Add to cart” → expect **Products**
5. Click “Add to cart” → expect **Products** `SEQ`
6. Click “Products” → expect **Products** `SEQ`
7. Click “Cart (#)” → expect **Cart [Apply coupon]** `SEQ`
8. Press browser Back → expect **Products** `NEW`
9. Click “Cart (#)” → expect **Cart [Apply coupon]** `SEQ`
10. Click “Remove” → expect **Cart [Continue shopping]** `SEQ`
11. Click “Products” → expect **Products** `SEQ`
12. Click “Enamel mug (any of 6)” → expect **#/product/:id** `SEQ`
