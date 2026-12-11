I added `spec/cancellations.spec.ts`, with a scenario that places an order, cancels it, and checks its status is
cancelled.

- The new `CancelOrder()` task, in `src/orders/CancelOrder.ts`, follows the project's standalone `PlaceOrder()` and
  `OrderStatus()`, and the scenario reuses both.
- Suggestion: `PlaceOrder()`, `OrderStatus()` and now `CancelOrder()` are all about orders. Grouping them under one
  `Orders` object, as `Orders.place()`, `Orders.status()` and `Orders.cancel()`, would make them easier to find. I can
  do that across the specs if you'd like.
