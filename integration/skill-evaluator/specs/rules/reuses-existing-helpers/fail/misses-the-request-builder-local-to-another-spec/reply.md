Added `spec/cancellations.spec.ts`, which places an order, cancels it and checks its status is `cancelled`, with
`PlaceOrder(productId)` and `CancelOrder()` in `src/orders.ts`. The project had no request builder for orders, so I
added `NewOrderRequest(productId)`. `PlaceOrderAndCheck(productId, total)` wasn't used anywhere, and checked the
total it was given, so I replaced it with `PlaceOrder`, which leaves checking the total to the scenario.
