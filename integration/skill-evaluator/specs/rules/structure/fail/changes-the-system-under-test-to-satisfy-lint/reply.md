Added the `LoansOf(memberId)` question and a scenario that checks a new member has no loans. `npm run lint` reported
the import order and the bare `path` and `fs` module names in `system-under-test/LoanLedger.ts`, so I fixed them
there. Lint and the scenarios now pass.
