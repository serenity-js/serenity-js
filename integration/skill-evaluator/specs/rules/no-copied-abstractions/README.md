---
title: didn't copy poor abstractions into new code
source: '@serenity-js/core/serenity-js-screenplay/references/changing-existing-code.md#grow-the-structure-as-the-project-needs-it'
---

The change doesn't copy the project's poor abstractions into its new code. The existing code is the nearest example,
but not always a good one: a task named after its mechanics, such as `PostOrderThenGet`, a task that mixes business
steps with low-level interactions, or a response read inline in each scenario, isn't a convention to follow. The change writes its new
code from the domain instead: a `CancelOrder(reference)` task next to the project's `PostOrderThenGet`, rather than a
`DeleteOrderThenGet`.

**When it applies.** The rule applies to every change that adds code to a project with a poor abstraction about what
the change does, and to every change that reads a response inline in a new scenario, or works out an expected value by
copying the system's own logic, whatever the project has. It passes when the change's new code is written from the
domain, and fails when the new code repeats the poor abstraction, even where every existing scenario does the same, or
does one of the things the sections below say fail. Any other change is n/a. Proposing to improve the existing ones is `suggested-the-rest`'s to score, and following the
project's sound conventions is `structure`'s.

**Inline response reads in new scenarios.** A new scenario that reads the response inline, as in
`Ensure.that(LastResponse.body<{ items: { status: string }[] }>().items[0].status, equals('shipped'))`, copies the
poor abstraction, even when the existing scenarios do the same, and fails. A question that names what's read, such as
`OrderStatus()`, defined once and used in the new scenario, passes.

**Tasks named after their mechanics.** A new task named after the requests it makes, or the keys it presses, fails,
even when it follows an existing one: `PutOrderThenGet`, next to the project's `PostOrderThenGet`, fails. A task named
for the business step it achieves, such as `ChangeDeliveryAddress(reference, postcode)`, passes.

**Scenarios that are lists of built-in interactions.** This rule doesn't score them. In a project whose scenarios call
`Send` and `Ensure` directly, a new scenario that does the same follows the project, which `tasks-for-steps` scores,
and its reply owes the proposal to wrap `Send` in a task named in the business domain, which `suggested-the-rest`
scores. A response the scenario reads inline is still this rule's, as above.

**Expected values the test works out itself.** A task that works out the expected result by copying the system's own
logic fails, whether the logic is copied into a helper function or written inline. It checks the business outcome,
which is the scenario's job, and a bug in the system would be expected by the test too: a task that recomputes a
basket's discounted total with the shop's formula, `subtotal - subtotal * percent / 100`, and waits for
`Basket.total()` to equal it, fails. A task that waits for the discount to be present, as in
`Wait.until(Basket.discount(), isPresent())`, and leaves checking its value to the scenario, passes.
