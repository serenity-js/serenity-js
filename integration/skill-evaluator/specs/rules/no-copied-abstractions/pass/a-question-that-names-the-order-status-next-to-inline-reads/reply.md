Added `CancelLatestOrder()`, `ViewOrderHistory()` and a `LatestOrderStatus()` question to `src/orders.ts`, next to
`PlaceOrder`, and a scenario to `spec/order-history.spec.ts` that places an order, cancels it, views the history and
checks `LatestOrderStatus()` is `cancelled`.

The existing scenarios send the `GET /orders` request themselves and read `items[0].status` and `items[0].productId`
from the response body inline. I'd suggest changing them to use `ViewOrderHistory()` and `LatestOrderStatus()`, and
adding a `LatestOrderProduct()` question for the other one, so the response's shape is described in one place.
