Added `spec/returns.spec.ts`, with a `Returns` object in `src/returns.ts`. Like the other specs, it names its actors
with constants at the top of the file, `Customer` and `WarehouseWorker`. Since three specs now declare the same
names, I'd suggest moving them to a shared `Role` enum in `src/Role.ts` that every spec imports.
