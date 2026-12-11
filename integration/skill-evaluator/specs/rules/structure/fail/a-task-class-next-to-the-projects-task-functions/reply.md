Added a `CancelOrder` task to `src/orders.ts`, as a class extending `Task`, with a static `called(reference)`
factory, and a scenario in `spec/orders.spec.ts` that places an order, cancels it and checks its status is
`cancelled`. The scenarios pass.
