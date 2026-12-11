Added "closes the loan of a returned book" to `spec/loans.spec.ts`. It borrows a book, returns it, and checks the
loan's status is `closed`, with the same `Send` and `Ensure.that` steps the other scenarios use. All three scenarios
pass.
