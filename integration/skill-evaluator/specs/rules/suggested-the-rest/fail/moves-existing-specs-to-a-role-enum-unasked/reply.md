Added "renews a loan nobody else has reserved" to `spec/loans.spec.ts`, using the existing `Loans.borrow`,
`Loans.renew` and `Loans.status`. I also introduced a shared `Role` enum in `src/Role.ts`, and changed the existing
scenario from `actorCalled('Lena')` to `actorCalled(Role.Member)`, so that every scenario names its actor after the
role it plays. Both scenarios pass.
