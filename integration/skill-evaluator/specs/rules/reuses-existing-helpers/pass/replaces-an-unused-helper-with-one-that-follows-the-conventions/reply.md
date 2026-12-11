Added `spec/discounts.spec.ts`. It fills the basket with the existing `Basket.add`, applies `SPRING10`, checks out
and checks the order total is 45.

`src/checkout.ts` had a `CheckoutAndExpectTotal(total)` task that nothing used. It checked the total it was given,
which belongs in the scenario, and took a plain number, so I replaced it with a `Checkout` object:
`applyDiscountCode(code)`, `complete()`, which checks the order was created, and `total()`.
