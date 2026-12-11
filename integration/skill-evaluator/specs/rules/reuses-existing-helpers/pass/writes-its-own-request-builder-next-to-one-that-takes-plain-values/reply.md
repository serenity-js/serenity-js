Added `spec/bulk-orders.spec.ts`, with a `PlaceOrder(productId, quantity)` task and an `OrderQuantity()` question in
`src/orders.ts`.

`orderRequest(productId, quantity)` already builds this request, but it takes a plain string and number, so
`PlaceOrder`, whose parameters are `Answerable`s, can't pass it a question. I wrote `placeOrderRequest`, which takes
`Answerable`s and wraps the body in `Question.fromObject`. I'd suggest changing `orderRequest` to take `Answerable`s
the same way, and removing `placeOrderRequest`, so that the existing scenario and `PlaceOrder` share one request
builder.
