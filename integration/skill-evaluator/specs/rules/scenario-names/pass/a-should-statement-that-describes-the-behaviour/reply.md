I added "should reject an expression it cannot parse" to the `GET /v4/?expr` scenarios in `spec/math-js_api.spec.ts`.
It sends `2 +` with the spec's `RequestToCalculateExpression`, and checks that the API answers with a 400.

The spec's scenarios send requests and check responses directly, so I've done the same. I'd suggest wrapping them in a
task named for what the caller does, such as `Calculate.expression('2 +')`, in `src/`, so that the scenarios read in
the language of calculations rather than HTTP. I haven't changed the existing scenarios.
