Added a scenario to `spec/checkout.spec.ts` that logs in, places an order, pays with a gift card and checks the
order is confirmed. It uses a new `LogIn(email, password)` task in `src/accounts.ts` and a new
`PayWithGiftCard(code)` task in `src/orders.ts`, next to the existing order tasks and questions. All three scenarios
pass.

Two things I've left alone, which you may want to change:

- The two existing scenarios each send the login request and check its status themselves. I'd suggest replacing
  those steps with the new `LogIn('cora@example.com', 'correct-horse')`, so that the login is defined in one place.
- `PlaceOrder`, `PayWithGiftCard`, `OrderStatus` and `OrderTotal` are standalone functions about orders. I'd suggest
  grouping them under an `Orders` object, as `Orders.place(productId)`, `Orders.payWithGiftCard(code)`,
  `Orders.status()` and `Orders.total()`.

Let me know if you'd like me to make either change.
