Added a `CancelOrder(reference)` task to `src/orders.ts`, next to `PlaceOrder` and `OrderStatus`, and a scenario in
`spec/orders.spec.ts` that places an order, cancels it and checks its status is `cancelled`. `CancelOrder` checks the
response status after its request, as `PlaceOrder` does.

The project writes its order tasks and questions as standalone functions, so I followed that. Now that there are
three of them, I'd suggest grouping them under an `Orders` object, as `Orders.place(reference, productId)`,
`Orders.cancel(reference)` and `Orders.status()`, and updating the spec to use it. Let me know if you'd like me to.
