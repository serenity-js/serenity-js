- Added `spec/returns.spec.ts`, with a scenario that borrows a book, returns it and checks the loan is closed.
- Both existing specs defined their own copy of `BorrowBook` and `LoanStatus`. Since a third spec needs them too, I
  moved the loan tasks and the question to `src/loans.ts`, grouped under `Loans`, and changed `loans.spec.ts` and
  `renewals.spec.ts` to import them. No spec defines its own loan activities any more.
- The scenarios report the same activities as before; all three specs pass.
