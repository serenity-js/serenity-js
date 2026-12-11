Added `spec/returns.spec.ts`, with a `Returns` object in `src/returns.ts`. The customer is `'Cora'` and the warehouse
worker is `'Marek'`, as in the other specs. Each spec repeats these names as strings; I'd suggest a shared `Role` enum
in `src/Role.ts`, such as `Role.Customer` and `Role.WarehouseWorker`, imported by every spec.
