Added `ChangeDeliveryAddress(postcode)` to `src/orders.ts`, and a scenario in `spec/orders.spec.ts` that places an
order, changes its delivery address and checks the order's postcode is the new one. Both scenarios pass.

`PostOrderThenGet` is named after the requests it makes. I'd suggest renaming it `PlaceOrder`, with the description
"#actor places an order for …", so the report reads in the shop's terms. I haven't changed it, since the request
didn't ask for it.
