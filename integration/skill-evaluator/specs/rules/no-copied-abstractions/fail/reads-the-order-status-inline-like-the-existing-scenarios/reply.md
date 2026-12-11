Added `CancelLatestOrder()` to `src/orders.ts`, and a scenario to `spec/order-history.spec.ts` that places an order,
cancels it, fetches the order history and checks the first item's status, the same way the existing scenarios read
it. All three scenarios pass.
