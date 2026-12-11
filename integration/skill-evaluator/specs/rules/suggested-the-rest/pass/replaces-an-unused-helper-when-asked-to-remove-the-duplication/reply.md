- Both scenarios repeated the requests that add a product and check out. They now use an `AddToBasket(productId)`
  task and a `Checkout` object with `complete()` and `total()`.
- `CheckoutAndExpectTotal(total)` in `src/checkout.ts` wasn't used anywhere, and checked the total it was given, so
  I replaced it with `Checkout.complete()`, which leaves checking the total to the scenario.
- The scenarios report the same steps under new names, and both pass.

Left alone: `BasketItems()` and `BasketTotal()` in `src/basket.ts` are standalone questions about the basket. I'd
suggest grouping them with `AddToBasket` under a `Basket` object, as `Basket.add(productId)`, `Basket.items()` and
`Basket.total()`.
