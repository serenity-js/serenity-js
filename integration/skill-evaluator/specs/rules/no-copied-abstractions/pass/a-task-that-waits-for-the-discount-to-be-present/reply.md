Added `Basket.discount()` and `Basket.applyDiscountCode(code)`, which sends the code, checks the shop accepted it
with a 202, and waits until the basket shows the discount. The new scenario applies `SPRING10` to a basket of 50 and
checks the total is 45.
