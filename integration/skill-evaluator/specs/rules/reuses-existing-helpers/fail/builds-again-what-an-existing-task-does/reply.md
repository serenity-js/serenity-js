Added `spec/discounts.spec.ts`, with a `Checkout` object in `src/checkout.ts` that has `addProduct(productId)`,
`applyDiscountCode(code)` and `total()`. The scenario adds two products, applies `SPRING10`, and checks the total is
45.
