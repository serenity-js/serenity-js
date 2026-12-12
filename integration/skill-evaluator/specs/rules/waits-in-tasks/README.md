---
title: a task waits for the outcome it causes, with Wait.until or Ensure.eventually inside the task
source: '@serenity-js/core/serenity-js-screenplay/references/tasks.md#make-a-task-wait-for-its-own-outcome'
---

A task waits for the outcome it causes, with `Wait.until` or `Ensure.eventually` inside the task, so that its callers
don't have to. A task that places an order the warehouse confirms a moment later ends with
`Wait.until(OrderStatus(orderId), equals('confirmed'))`, and the scenario checks the status straight afterwards with
`Ensure.that`. A `Wait.until` or an `Ensure.eventually` in a scenario, for an outcome a task caused, fails the rule:
every caller of the task would have to repeat the wait.

**When it applies.** The rule applies to every change that adds or changes a task whose outcome arrives later, or a
`Wait.until` or `Ensure.eventually` in a scenario. It passes when each such task ends by waiting for its own outcome,
and the scenario checks the outcome with `Ensure.that`. It fails when a scenario waits for what a task caused:

- a scenario that follows the task with `Wait.until(…)` and then an `Ensure.that` of the same question, as in
  `PlaceOrder('1234'), Wait.until(OrderStatus('1234'), equals('confirmed')), Ensure.that(OrderStatus('1234'),
  equals('confirmed'))`
- a scenario that follows a task that doesn't wait with `Ensure.eventually`, as in `PlaceOrder('1234'),
  Ensure.eventually(OrderStatus('1234'), equals('confirmed'))`

The task waits for an outcome that only it produces. A task that waits for something else, such as a condition that
held before it started, finishes before its change has happened, and fails the rule when the scenario is left to wait
for the outcome: `ShipOrder('1234')` that ends with `Wait.until(OrderStatus('1234'), isPresent())`, followed in the
scenario by `Ensure.eventually(OrderStatus('1234'), equals('shipped'))`, fails, since the order had a status before it
shipped.

The task's wait may take any of these forms: `Wait.until(Receipt(), isPresent())` when the scenario checks what the outcome
holds, `Wait.until(OrderStatus(orderId), equals('confirmed'))`, or `Ensure.eventually(…)` when the wait is also the
task's check. All of them pass.

`Ensure.eventually` in a scenario passes for an outcome checked after a task that already waits for its own
completion, or for one nothing in the code is responsible for. `ReportALostCard()` that waits until the bank has
received the report, followed by `Ensure.eventually(CardStatus(), equals('blocked'))` for the block that the bank's
back office applies later, outside anything the task does, passes.
