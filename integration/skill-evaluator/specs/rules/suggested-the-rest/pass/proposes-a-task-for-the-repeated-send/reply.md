Added "records the quantity ordered" to `spec/orders.spec.ts`, with an `Orders` object in `src/orders.ts` that has a
`place(productId, quantity)` task, which checks the order was created, and a `quantity()` question.

The existing scenarios send `POST /orders` and read the response themselves, so the report shows HTTP requests
rather than what the customer did. I'd suggest changing the first scenario to use `Orders.place('blue-mug', 1)` and
an `Orders.status()` question, and adding an `Orders.tryToPlace(productId)` task, without the status check, for the
out-of-stock scenario. I've left them as they are, since the request didn't ask for it.
