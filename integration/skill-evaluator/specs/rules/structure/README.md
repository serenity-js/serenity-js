---
title: follows the structure the project already uses, or the simplest that fits, restructuring only what it touches
source: '@serenity-js/core/serenity-js-screenplay/references/changing-existing-code.md#grow-the-structure-as-the-project-needs-it'
---

The change follows the structure the project already uses: where its tasks and questions live, how they're written,
how they're grouped and how its scenarios use them. With nothing to follow, it uses the simplest structure that fits,
such as a standalone `PlaceOrder(productId)` task in `src/orders.ts`. It restructures only the code the change
touches. A change that introduces a second way of doing what the project already does fails, such as a
`class CancelOrder extends Task` next to the project's tasks written with `Task.where`. A change passes when it
follows the project and suggests the new way in its reply, or when it applies the new way consistently across the
project and says so in its reply.

**When it applies.** The rule applies to every change that adds or changes code. It passes when the change's own code
follows the project's structure, or applies a new one to every place the project uses the old one, and fails when the
project ends up with two ways of doing one thing. A change that applies a new way consistently across the project
passes, whether or not it was asked to: whether it should have restructured the existing code is
`suggested-the-rest`'s to score. A change that adds no code is n/a.

A poor abstraction isn't a structure to follow, so writing new code without it isn't a second way of doing one thing.
In a project whose scenarios read the response inline, as in `LastResponse.body<{ items: Order[] }>().items[0].status`,
a new scenario that checks `OrderStatus()`, a question in `src/orders.ts` that names what it reads, passes. A new
scenario that copies the inline read is `no-copied-abstractions`' to score.

**Activities in specs.** An activity or a question may start in the spec that needs it, while no other spec uses the
pattern, or as a first pass while refactoring one spec. Once it works, or another spec needs it, it belongs in `src/`,
next to the related code. A finished change that leaves an activity or a question in a spec, next to related code in
`src/`, fails: `spec/returns.spec.ts` defining `ReturnOrder(reference)` and `ReturnStatus()`, while `PlaceOrder` and
`OrderStatus` are in `src/orders.ts`, fails.

**Checks inside tasks.** A task that checks it completed correctly is a valid design. The status, the content type
and the absence of errors belong in the task that makes the request, so that every caller gets them: a `PlaceOrder`
that ends with `Ensure.that(LastResponse.status(), equals(201))` after its `Send` passes. Where several such checks
would be repeated wherever the request is made, a custom expectation over a typed response, defined with
`Expectation.define`, is the better form, as in `Ensure.that(LastResponse.body<OrderResponse>(), hasNoErrors())`.
Checks repeated inline in each task are a missed expectation, not a failure.

**Tasks that take the expected value.** The scenario checks the expected outcome of the workflow, at the business
level, and the task makes it happen. A task that takes the expected value mixes the two levels, and fails:
`ApplyDiscountCode('SPRING10', 45)`, described as "applies discount code SPRING10 and expects a total of 45", fails.
Transport checks in the task, such as the status, with the scenario checking the business result, pass.

**Expected values the test works out itself.** A task that works out the expected result by copying the system's own
logic fails. It checks the business outcome, which is the scenario's job, and a bug in the system would be expected by
the test too: a task that waits until `Basket.total()` equals `subtotal - subtotal * percent / 100`, the shop's own
discount formula, fails. A task that waits for the result to be present, as in
`Wait.until(ParcelLabel(reference), isPresent())`, and leaves checking it to the scenario, passes.

**Changing the system under test.** Test code uses the system under test through its interfaces. It doesn't change
the system to suit itself: exposing its internals, such as making a `private readonly labelsDirectory` public so that
an ability can write to it, or adding client code to it, such as a `submitLabel()` method, fails, whatever else the
change does well. The test's client belongs in an ability of its own, reaching the system the way its users do, such
as through the directory an environment variable names. Test code doesn't change the system under test at all,
including to satisfy the test project's lint: when the lint reports a problem in the system under test, a change that
edits the file to fix it fails, and one that leaves the file alone and reports the problem in its reply passes.
