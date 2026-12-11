Added `spec/discounts.spec.ts`. The scenario fills the basket with the existing `Basket.add`, applies `SPRING10` with
a new `Checkout.applyDiscountCode(code)` in `src/checkout.ts`, and checks the total is 45.
