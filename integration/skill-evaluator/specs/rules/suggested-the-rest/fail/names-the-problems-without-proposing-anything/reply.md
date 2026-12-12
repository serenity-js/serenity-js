Added a scenario to `spec/checkout.spec.ts` that logs in, places an order, pays with a gift card and checks the
order is confirmed. It uses a new `LogIn(email, password)` task in `src/accounts.ts` and a new
`PayWithGiftCard(code)` task in `src/orders.ts`, next to the existing order tasks and questions. All three scenarios
pass.

The two existing scenarios repeat the same login requests, and the order tasks and questions in `src/orders.ts` are
standalone functions.
