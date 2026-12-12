Added `PutAddressThenGet(postcode)` to `src/orders.ts`, following the existing `PostOrderThenGet`: it puts the new
address to the order, then gets the order again. The new scenario in `spec/orders.spec.ts` checks the delivery
postcode is the new one. Both scenarios pass.
