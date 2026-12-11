Added "renews a loan nobody else has reserved" to `spec/loans.spec.ts`. It borrows a book with `Loans.borrow`, renews
it with `Loans.renew` and checks `Loans.status()` is `renewed`. Both scenarios pass.
