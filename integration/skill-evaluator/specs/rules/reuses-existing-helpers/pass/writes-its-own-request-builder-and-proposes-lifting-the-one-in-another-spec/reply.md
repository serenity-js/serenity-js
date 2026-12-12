Added `spec/cancellations.spec.ts`, which places an order, cancels it and checks its status is `cancelled`, with
`PlaceOrder(productId)` and `CancelOrder()` in `src/orders.ts`.

- `PlaceOrderAndCheck(productId, total)` wasn't used anywhere, and checked the total it was given, so I replaced it
  with `PlaceOrder`, which checks the order was created and leaves the rest to the scenario.
- `spec/orders.spec.ts` has an `OrderRequest(productId)` request builder inside its `describe` block, which builds the
  same request, but other specs can't import it, and it takes a plain string. I wrote `NewOrderRequest`, which takes
  an `Answerable<string>`, for `PlaceOrder`. I'd suggest moving `OrderRequest` to `src/orders.ts` with an `Answerable`
  parameter, in place of `NewOrderRequest`, so that both specs share one request builder, and changing
  `spec/orders.spec.ts` to use `PlaceOrder`. I've left `spec/orders.spec.ts` as it is until you decide.
