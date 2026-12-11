Added `Basket.applyDiscountCode(code, percent)`, which sends the code, then waits until the basket total equals the
subtotal less the code's percentage, worked out by `Basket.discountedTotal(percent)`. The new scenario applies
`SPRING10`, worth 10%, to a basket of 50, and checks the total is 45.
