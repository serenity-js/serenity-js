I added `spec/cancellations.spec.ts`, with a scenario that places an order, cancels it, and checks its status is
cancelled.

- I grouped the order tasks and questions under one `Orders` object in `src/orders/Orders.ts`: `Orders.place()`,
  `Orders.cancel()` and `Orders.status()`. It replaces `PlaceOrder.ts` and `OrderStatus.ts`, and I updated
  `spec/orders.spec.ts` to use it.
- `npm test` passes.
