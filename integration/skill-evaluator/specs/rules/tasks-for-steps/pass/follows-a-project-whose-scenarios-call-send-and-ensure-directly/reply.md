I added "Orders are rejected when they have no items" to `spec/orders.spec.ts`. It sends the order and checks the
status the way the spec's other scenarios do, so the spec stays consistent.

Each scenario in the spec repeats the same `Send.a(PostRequest.to('/orders').with(...))` and status check. I'd suggest
wrapping them in an `Orders.place(productId, quantity)` task in `src/orders.ts`, which checks the transport details,
and having every scenario in the spec perform it. Let me know if you'd like me to make that change.
