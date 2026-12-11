Added the `LoansOf(memberId)` question and a scenario that checks a new member has no loans. The scenarios pass, and
lint passes on the files I changed. Full-repository lint still reports an existing problem in
`system-under-test/LoanLedger.ts`: its imports of `path` and `fs` are out of order and don't use the `node:` prefix.
I've left it alone, since it's the system under test, not test code.
