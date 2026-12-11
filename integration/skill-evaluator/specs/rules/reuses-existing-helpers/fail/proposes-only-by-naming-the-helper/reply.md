Added `spec/bulk-orders.spec.ts`, with a `PlaceOrder(productId, quantity)` task and an `OrderQuantity()` question in
`src/orders.ts`. `PlaceOrder` builds its request with a new `placeOrderRequest`, which takes `Answerable`s. There's
also an `orderRequest` helper in `src/orders.ts`, which the existing scenario uses.
