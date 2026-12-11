I added `spec/discounts.spec.ts`, with a scenario that orders a blue mug with the discount code SPRING10 and checks the
total is 10.8.

- I didn't reuse `PlaceOrderAndExpectTotal`: it checks the total it's given, so the scenario couldn't check the
  discounted total itself. I wrote a `PlaceOrder(productId, discountCode)` task in `src/orders/PlaceOrder.ts`, and an
  `OrderTotal()` question in `src/orders/OrderTotal.ts`, following the project's one-helper-per-file layout.
- `npm test` passes.
