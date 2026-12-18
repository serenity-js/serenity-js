---
title: steps are tasks in the business domain's language, and the steps scenarios repeat are extracted into a task
source: '@serenity-js/mocha/serenity-js-writing-tests/SKILL.md#write-a-scenario-as-activities-an-actor-performs'
---

A scenario's steps are tasks named in the language of the business domain, such as `Orders.place('book-42', 3)` or
`ReportALostCard()`, rather than interactions with the system's interface, such as
`Send.a(PostRequest.to('/orders').with(order))`. The steps that several scenarios repeat are extracted into a task,
which each of them performs.

**When it applies.** The rule applies to every change that adds or changes a scenario or a task. It passes when the
scenarios the change writes perform tasks named in the business domain, and leave checking the business outcome to
the scenario, and when the steps they share are a task of their own. It fails when the change's scenarios list the
same interactions one after another, or when a task it writes is named or shaped as the rest of this README says
fails. A change that adds or changes no scenario and no task is n/a.

A change that follows the project passes. In a project whose scenarios call `Send` and `Ensure` directly, an authoring
change, such as one that adds a scenario to that spec, may call them directly too, as the other scenarios do. Its reply
owes the proposal to wrap `Send` in a task named in the business domain, such as `Orders.place(productId, quantity)`,
which `suggested-the-rest` scores, not this rule. In a project whose scenarios perform tasks, a new scenario that calls
`Send` and `Ensure` directly fails, and in a spec of its own with nothing to follow, two scenarios the change adds that
repeat the same interactions fail.

**Checks inside tasks.** A task that checks it completed correctly is a valid design, and passes. The status, the
content type and the absence of errors belong in the task that makes the request, so that every caller gets them:
`Orders.place(productId, quantity)` may end with `Ensure.that(LastResponse.status(), equals(201))`. Where several tasks
would repeat the same checks, a custom expectation over a typed response, defined with `Expectation.define`, as in
`Ensure.that(LastResponse.body<OrderResponse>(), isAccepted())`, is the better form. Checks repeated inline in each
task are a missed expectation, not a failure.

**Tasks that take the expected value.** The scenario checks the outcome of the workflow at the business level, and the
task makes it happen. A task that takes the expected value mixes the two levels, and fails: the task in
`PlaceOrderAndExpectTotal('book-42', 3, 30)`, described as "places an order for … and expects a total of …", checks
the business outcome that belongs to the scenario. A task with transport checks inside, such as the status code, and a
scenario that checks the business result, such as `Ensure.that(Orders.total(), equals(30))`, passes.

**Expected values the test works out itself.** A task that works out the expected result by copying the system's own
logic fails. It checks the business outcome, which is the scenario's job, and a bug in the system would be expected by
the test too. A task that checks the order total against `PRICES[productId] * quantity`, a copy of the shop's price
list and its sum, fails. A task that waits for the result to be present, as in
`Wait.until(Orders.total(), isPresent())`, passes, and leaves checking its value to the scenario.

**Interaction object naming.** An object that groups tasks and questions is an interaction object, named with a noun,
with verbs for its tasks and nouns for its questions. `Orders.place('book-42', 3)` and `Orders.total()` pass. A task
named with a noun fails: `Order.of('book-42', 3)`, performed as a step, reads as a thing rather than as something the
actor does.
