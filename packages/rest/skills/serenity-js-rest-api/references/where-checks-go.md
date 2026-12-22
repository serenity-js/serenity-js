# Where the checks go

A scenario that calls an API checks two kinds of things: that the call went through, and that the business got what it
wanted. They belong in different places. [sending-requests.md](sending-requests.md) covers sending requests, and
[reading-responses.md](reading-responses.md) covers reading the answers.

## Check the transport in the task that sends the request

Every caller of a request needs the same assurance that it went through: the status the API promises, the content type
it sends, and no error in the body. Put those checks in the task that sends the request, right after the `Send`, so
that every scenario using the task gets them, and a failure points at the request that went wrong rather than at a
later step that reads its body:

```typescript
import { Ensure, equals, includes } from '@serenity-js/assertions'
import { Answerable, Question, Task, the } from '@serenity-js/core'
import { LastResponse, PostRequest, Send } from '@serenity-js/rest'

export const PlaceAnOrder = (product: Answerable<string>, quantity: Answerable<number>) =>
    Task.where(the`#actor places an order for ${ quantity } of ${ product }`,
        Send.a(
            PostRequest.to('/orders').with(Question.fromObject({ product, quantity }))
        ),
        Ensure.that(LastResponse.status(), equals(201)),
        Ensure.that(LastResponse.header('content-type'), includes('application/json')),
    )
```

When several checks would repeat in each task, such as the status, the content type and an empty `error`, define an
expectation over the typed response with `Expectation.define`, as `serenity-js-screenplay` explains, and use it in
each task.

A scenario that sends a request itself, without a task, checks the status before it reads the body, for the reason
[sending-requests.md](sending-requests.md#expect-error-responses-not-exceptions) gives. When the same request and checks appear in a second
scenario, wrap them in a task.

## Check the outcome in the scenario

The scenario checks what the workflow achieved, in the business's terms: the order is placed, the basket holds two
items, the account is blocked. It doesn't repeat the task's transport checks, and the task doesn't check the outcome:

```typescript
import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled, Answerable, Task } from '@serenity-js/core'
import { LastResponse } from '@serenity-js/rest'

// the task from above, in src/orders.ts
declare const PlaceAnOrder: (product: Answerable<string>, quantity: Answerable<number>) => Task

interface Order {
    status: 'placed' | 'shipped'
}

await actorCalled('Alice, the shopper').attemptsTo(
    PlaceAnOrder('Espresso machine', 1),
    Ensure.that(LastResponse.body<Order>().status.describedAs('the status of the order'), equals('placed')),
)
```

Don't pass the expected outcome to the task, as in `PlaceAnOrder('Espresso machine', 1, 'placed')`: the task would hide
the scenario's check in one of its steps, and the report would show a task that did something other than its name says.

Don't work out the expected value with the API's own logic either. A scenario that expects the order's total to equal
`price * quantity` repeats the API's calculation, so a bug in the API is expected by the test too. State the value the
business expects, such as `18.50`.

## Give tasks that send requests `Answerable` parameters

A task that sends a request takes its values as `Answerable` types, such as `product: Answerable<string>`, so a caller
can pass a question, such as an id from the last response, as easily as a literal:

```typescript
import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled, Answerable, Question, Task, the } from '@serenity-js/core'
import { DeleteRequest, GetRequest, LastResponse, Send } from '@serenity-js/rest'

interface Order {
    id: string
}

// a path built from an answerable is a question that answers it
const PathToOrder = (orderId: Answerable<string>) =>
    Question.about('the path to the order', async actor => `/orders/${ await actor.answer(orderId) }`)

export const CancelOrder = (orderId: Answerable<string>) =>
    Task.where(the`#actor cancels order ${ orderId }`,
        Send.a(DeleteRequest.to(PathToOrder(orderId))),
        Ensure.that(LastResponse.status(), equals(204)),
    )

await actorCalled('Alice, the shopper').attemptsTo(
    Send.a(GetRequest.to('/orders/latest')),
    CancelOrder(LastResponse.body<Order>().id),
)
```

Pass the parameters on to the request, as `orderId` is above, and let the request answer them when the actor sends
it. Where a parameter ends up in a body, use [answerables-in-request-bodies.md](answerables-in-request-bodies.md).
`serenity-js-screenplay` explains `Answerable` parameters in general.
