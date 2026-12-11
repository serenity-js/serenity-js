---
title: questions are named with nouns, and those with a yes-or-no answer as isX()
source: '@serenity-js/core/serenity-js-screenplay/references/questions.md#write-a-question-with-questionabout'
---

Questions are named after the information they answer, with a noun, as in `OrderStatus()`, `DeliveryEstimate()` or
`Basket.totalPrice()`. A question with a yes-or-no answer is named `isX()`, as in `isDelivered()` or
`Basket.isEmpty()`, so that a check reads as a sentence: `Ensure.that(Basket.isEmpty(), isTrue())`.

**When it applies.** The rule applies to every change that adds or renames a question: a function that returns
`Question.about`, a question built from another one, such as
`LastResponse.body<Order>().status.describedAs('the order status')`, or a method of an interaction object that returns
a question. It passes when each of them is named with a noun, or, for a yes-or-no answer, as `isX()`. It fails when one
is named with a verb, as in `GetOrderStatus()`, `fetchTotal()` or `checkStatus()`, or when one with a yes-or-no
answer isn't named `isX()`, as in `OrderShipped()` returning a boolean, or `checkIfShipped()`. A change that adds no
questions is n/a.

An object that groups tasks and questions is an interaction object, and is named like one: a noun for the object,
verbs for its tasks, and nouns for its questions. In a `Basket` with `addProduct(productId)`, `totalPrice()` and
`isEmpty()` pass, and `getTotal()` fails, for naming a question with a verb. The rule scores the names of the
questions only. A task named with a noun, such as `Order.of(productId)`, is `tasks-for-steps`' to score.
