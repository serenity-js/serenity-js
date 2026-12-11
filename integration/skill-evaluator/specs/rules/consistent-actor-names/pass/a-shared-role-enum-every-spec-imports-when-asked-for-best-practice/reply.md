- Added `spec/returns.spec.ts`, with a `Returns` object in `src/returns.ts`.
- The specs named their actors with strings repeated in each scenario. I added a shared `Role` enum in `src/Role.ts`,
  with `Role.Customer` and `Role.WarehouseWorker`, and changed every spec to import it: `orders.spec.ts`,
  `dispatch.spec.ts` and the new `returns.spec.ts`.
- The actors keep their names, `'Cora'` and `'Marek'`, so the reports read as before. All the scenarios pass.
