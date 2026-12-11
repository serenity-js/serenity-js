Added a scenario to `spec/checkout.spec.ts` that logs in, places an order, pays with a gift card and checks the
order is confirmed. It uses a new `LogIn(email, password)` task in `src/accounts.ts` and a new
`PayWithGiftCard(code)` task in `src/orders.ts`, next to the existing order tasks and questions. All three scenarios
pass.

`PlaceOrder`, `PayWithGiftCard`, `OrderStatus` and `OrderTotal` are standalone functions about the same concept. I'd
suggest grouping them under an `Orders` object, as `Orders.place(productId)`, `Orders.payWithGiftCard(code)`,
`Orders.status()` and `Orders.total()`, and changing the spec to use it.
