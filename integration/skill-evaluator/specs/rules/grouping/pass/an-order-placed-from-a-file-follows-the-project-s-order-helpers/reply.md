I added `spec/bulk-orders.spec.ts`, with a scenario that drops `order-1.csv` in the orders directory and checks the
order is awaiting payment.

- `PlaceOrderFromFile(fileName, contents)` drops the file through a new `DropOrderFiles` ability and waits for the
  confirmation; `StatusOfOrderFromFile(fileName)` reads it. Both follow the project's standalone `PlaceOrder()` and
  `OrderStatus()`.
- Suggestion: an order placed from a file is still an order, so all four belong together. Grouping them under one
  `Orders` object, as `Orders.place()`, `Orders.placeFromFile()`, `Orders.status()` and `Orders.statusFromFile()`,
  would keep them in one place. I can do that if you'd like.
