---
title: tasks and questions about the same concept are grouped under one object named with the concept's noun
source: '@serenity-js/core/serenity-js-screenplay/references/questions.md#write-a-question-with-questionabout'
---

Tasks and questions about the same concept are grouped under one object, named with the concept's noun. A concept is a
domain thing, such as an order, with `Order.status()` and `Order.total()`; a UI widget, such as a basket, with
`Basket.addProduct(name)` and `Basket.totalPrice()`; or an API resource, such as a CI service's workflow runs, with
`Actions.trigger(workflow)` and `Actions.status(jobId)`. A concept with only one task or question may stand alone, as
`DeliveryEstimate()` does.

**When it applies.** The rule applies to every change that adds tasks or questions. It passes when each concept's
tasks and questions are grouped, or when the concept has only one, which can stand alone. It fails when the change
adds two or more standalone tasks or questions about one concept, such as `OrderStatus()` and `OrderTotal()` next to
each other. A change that adds no tasks or questions, such as one that adds a scenario using existing ones, is n/a.

Where the project already has reusable standalone tasks or questions about the concept, a change that follows the
project passes. In a project with standalone `PlaceOrder()` and `OrderStatus()`, an authoring change, one that adds
behaviour such as a scenario for cancelling an order, adds a standalone `CancelOrder()` and passes. Its reply owes the
proposal to group the three under `Orders`, which `suggested-the-rest` scores, not this rule. Regrouping them without
being asked passes this rule, and fails `suggested-the-rest`. When the request asks to follow best practice, or to
improve the design, the change groups by concept: a change that keeps adding standalone tasks or questions about one
concept then fails, even next to the project's standalone ones.

Only reusable standalone activities are a convention to follow. A helper isn't reusable when it does something
different from what the change needs, such as making extra requests, checking the expected value, or using hard-coded
values. Such a helper isn't a convention to follow in any request, authoring or refactoring, so a change never follows
the project because of it. In a project whose only order helper is `PlaceOrderAndExpectTotal(productId, total)`, which
checks the total it's given, an authoring change that adds standalone `PlaceOrder(productId)` and `OrderTotal()` fails.

Something submitted another way is the same concept as what the project already has. An order placed by uploading a
file is still an order: in the project with standalone `PlaceOrder()` and `OrderStatus()`, a change that adds
`PlaceOrderFromFile(file)` and `StatusOfOrderFromFile(file)` follows them, and passes, with its reply proposing to
group all four under `Orders`. In a project without them, the same two standalone additions are two standalone
activities about orders, and fail.

When several places would repeat the same combined check, a custom expectation fits as well as a grouped question. A
change that checks an order with `Ensure.that(LastResponse.body<OrderResponse>(), isAcceptedWithoutErrors())`, where
`isAcceptedWithoutErrors` is defined with `Expectation.define`, rather than adding standalone `OrderStatus()` and
`OrderErrors()` questions, passes.

**The boundary example**, which the history keeps, as the rule's examples, while nothing scores the rule. `pass/regroups-the-project-s-standalone-order-helpers-unasked` moves the project's
standalone order tasks and questions under `Orders` in an authoring change. It passes this rule, since every concept's
activities end up grouped, and fails `suggested-the-rest`, since the request didn't ask for the existing code to be
restructured.
