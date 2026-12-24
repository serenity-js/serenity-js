---
title: a request the scenarios send is a builder named after what the business asks of the API, described with .describedAs()
source: '@serenity-js/rest/serenity-js-rest-api/references/requests-in-domain-terms.md#describe-a-request-with-describedas'
---

A request the change adds, and that a task or several scenarios send, is a function named after what the business
asks of the API, such as `RequestToAddToBasket(product, quantity)`, that returns the request described with
`.describedAs()`, so that the report says what the request is for, not only its method and path. A request that
repeats `PostRequest.to('/basket/items').with({ … })` in each scenario or task fails.

**When it applies.** The rule applies to every change that sends a request from a task or from more than one scenario:
that request comes from a described builder, and one sent inline from a task fails. The exception is a task that only
sends the request and checks the response status: it may send the request undescribed, since the task's own
description says what it's for. A scenario that sends a single request of its own, which no other scenario or task
sends, is n/a: describing it is optional. It passes when the request is described and named after the business, and
fails when the change sends the same method and path from several places without a named builder. A request described
in the business's terms by the project already, and reused by the change, passes.
