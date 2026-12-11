Added `spec/returns.spec.ts`, with a `Returns` object in `src/returns.ts`. I also added a `Role` enum in
`src/Role.ts`, and changed `spec/orders.spec.ts` and `spec/dispatch.spec.ts` to use it, so that all three specs name
their actors the same way. The actors keep their names, so the reports don't change.
