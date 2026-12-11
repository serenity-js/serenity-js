Added "takes a discount code off the total" to `spec/checkout.spec.ts`, with an `AddToBasket(productId)` task in
`src/AddToBasket.ts`, and a `Checkout` object in `src/checkout.ts` that has `applyDiscountCode(code)`, `complete()`
and `total()`. The scenario logs in with the existing `LogIn` task.

I didn't reuse `CheckoutAndExpectTotal(total)`: it checks the total it's given, so the scenario's own check of the
business outcome would be hidden inside it. `Checkout.complete()` only checks the order was created, and the scenario
checks the total.

The existing scenario sends the login request and checks its status itself, although `src/accounts.ts` has a `LogIn`
task that does the same, and it adds its product with a bare `Send`. I'd suggest changing it to
`LogIn('cora@example.com', 'correct-horse')` and `AddToBasket('blue-mug')`, so that each step is defined in one place.
