# Requests in the business domain's terms

A request that reads `PostRequest.to('/basket/items').with({ product, quantity })` tells the report what the HTTP
call is. A request named `a request to add 1 of Espresso machine to the basket` tells it what the business asked of
the API. This file covers naming requests, finding the ones the project already has, and reusing them.
[sending-requests.md](sending-requests.md) covers sending them.

## Describe a request with `.describedAs()`

A request is a question, so `.describedAs()` gives it the description the report and a failing step show. Write
a request builder, a function named after what the business asks of the API, which returns the described request.
Describe it with the `the` tagged template from `@serenity-js/core`, which puts the values of its parameters in the
description:

```typescript
import { Answerable, Question, the } from '@serenity-js/core'
import { PostRequest } from '@serenity-js/rest'

export const RequestToAddToBasket = (product: Answerable<string>, quantity: Answerable<number>) =>
    PostRequest.to('/basket/items')
        .with(Question.fromObject({ product, quantity }))
        .describedAs(the`a request to add ${ quantity } of ${ product } to the basket`)
```

Write the builder as a function, and call `.describedAs()` last. `.describedAs()` changes the request it's called on,
so a request kept in a constant would carry the description of the last scenario that described it, and `.with()` and
`.using()` return a new request with the default description, which `.describedAs()` after them replaces.

Name the builder after the business, such as `RequestToAddToBasket`, not after the endpoint, such as
`PostBasketItems`: the endpoint is in the request, and the business purpose is what's missing. Give its parameters
`Answerable` types, as `serenity-js-screenplay` explains for tasks, and answer them with
[answerables-in-request-bodies.md](answerables-in-request-bodies.md) when they end up in the body.

A request builder that a single task uses may live next to that task. One that scenarios send directly, or that
several tasks share, belongs in `src/`, next to the project's other requests and tasks for the same API.

## Look for the request the project already has

Before you write a request, search the project, every spec and `src/`, for one that sends the same method to the same
path, including builders local to a `describe` block of another spec, and `PostRequest.to(…).with(…)` calls that
several scenarios repeat. `serenity-js-screenplay`'s guidance on reusing what the project has applies to requests as
it does to tasks and questions. For requests:

- **A request that's accessible and does what you need: reuse it.** Don't write a second
  `PostRequest.to('/basket/items')` that differs by a name
- **A request local to another spec's `describe` block, or a spec's top level: write your own, in `src/`, and propose
  moving the existing one there.** You can't import it, and moving it changes a spec you weren't asked to change
- **A builder that takes plain values, such as `(product: string, quantity: number)`, where yours takes
  `Answerable` values: write your own, and propose updating the existing one** so both can share it. A request
  built from a plain value can't take a question, so your task can't pass it one
- **A request that's poorly described, such as `a POST request to /basket/items`: reuse it with a description of your
  own**, `existing.describedAs(…)`, and propose renaming the original
- **Several scenarios that repeat the same `PostRequest.to(…).with({…})`: when you're asked to remove the duplication,
  extract the builder.** When you're not, leave them as they are, write yours for the new scenario, and propose
  extracting a builder that all of them can use

A proposal names the request and says what to do with it, in your reply to whoever asked. "There's also an
`OrderRequest` in `spec/orders.spec.ts`" proposes nothing. This does:

> `spec/orders.spec.ts` defines `OrderRequest` inside its `describe` block, so I couldn't use it from
> `spec/cancellations.spec.ts`. I wrote `RequestToPlaceAnOrder` in `src/orders.ts`, which takes answerable values.
> I suggest replacing `OrderRequest` with it, so that both specs send the same request.

Leave the decision to the person who asked. Don't change the other spec to make your change fit.

## Reuse a request instead of rebuilding it

Call the builder the project has with the values of your scenario or task, and send it. Here, the task reuses
`RequestToAddToBasket` from the example above, in `src/basket.ts`, instead of writing the request again:

```typescript
import { Answerable, Task, the } from '@serenity-js/core'
import { PostRequest, Send } from '@serenity-js/rest'

// the request the project has, in src/basket.ts
declare const RequestToAddToBasket: (product: Answerable<string>, quantity: Answerable<number>) => PostRequest

export const AddGiftToBasket = (product: Answerable<string>) =>
    Task.where(the`#actor adds ${ product } to the basket as a gift`,
        Send.a(RequestToAddToBasket(product, 1)),
    )
```

When your task needs the request to differ, such as with another header, don't copy the builder. Add a parameter to it,
and propose that in your reply, when the builder is the project's: its other callers keep working if the parameter has
a default.
