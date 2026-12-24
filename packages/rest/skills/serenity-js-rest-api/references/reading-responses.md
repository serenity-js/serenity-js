# Reading HTTP responses

After an actor sends a request, `LastResponse` answers questions about the response it got. Every call to `Send`
replaces the last response, so ask before the actor sends the next request. [sending-requests.md](sending-requests.md)
covers sending the request.

## Read the status, a header and the body

`LastResponse` has four questions: `status()`, `header(name)`, `headers()` and `body<T>()`. Each is a question, so
you check it with `Ensure.that` from `@serenity-js/assertions`, and describe it with `.describedAs()`, as
`serenity-js-screenplay` explains:

```typescript
import { Ensure, equals, includes } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { GetRequest, LastResponse, Send } from '@serenity-js/rest'

await actorCalled('Apisitt').attemptsTo(
    Send.a(GetRequest.to('/products/7')),
    Ensure.that(LastResponse.status(), equals(200)),
    Ensure.that(LastResponse.header('Content-Type'), includes('application/json')),
    Ensure.that(LastResponse.body<{ name: string }>().name, equals('Espresso machine')),
)
```

Header names are case-insensitive, so `LastResponse.header('Content-Type')` and `LastResponse.header('content-type')`
read the same header. Write them in title case, as the HTTP specifications do. A header the response doesn't have
answers `undefined`, which a check reports as a mismatch, not as a missing header.

`LastResponse.status()` answers a number, and `LastResponse.header()` a string. `LastResponse.body()` answers what the
API sent. Axios parses a body that is valid JSON, whatever its content type, into an object, an array, a number, a
boolean or `null`, so an API that answers `4` as `text/html` gives the number `4`; any other body arrives as text. A question about the response of a request nobody has sent yet fails with a message that says to
send a request first.

## Describe the body with an interface

Pass an interface that describes the part of the body your scenarios read to `LastResponse.body<T>()`. TypeScript
then checks the properties you navigate, and a change to the API's response shows up as an error at compile time,
rather than as an `undefined` at run time:

```typescript
import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { GetRequest, LastResponse, Send } from '@serenity-js/rest'

interface Order {
    id: string
    status: 'placed' | 'shipped'
    lines: Array<{ product: string, quantity: number }>
}

await actorCalled('Apisitt').attemptsTo(
    Send.a(GetRequest.to('/orders/7')),
    Ensure.that(LastResponse.body<Order>().status, equals('shipped')),
    Ensure.that(LastResponse.body<Order>().lines[0].quantity, equals(2)),
)
```

Don't use `LastResponse.body<any>()`, or `LastResponse.body()` without a type, in a scenario that reads a property:
`any` accepts a misspelt property and answers `undefined`. Describe only the properties the tests read, and put the
interface in the file with the question or task that reads it, or in the file that holds the project's other
interfaces for the API.

A body that is a single value takes the type of that value, as in `LastResponse.body<number>()` for an API that
answers `4`, or `LastResponse.body<string>()` for one that answers `"12.7 cm"`.

## Read a part of the body

`LastResponse.body<T>()` is a question that lets you navigate into the body, as shown above: `.status`, `.lines[0]`
and `.length` are questions too. Name the part you read with `.describedAs()`, so a failing check says what it
looked at, and group the questions about one API's responses under an object named with its noun, as
`serenity-js-screenplay` explains:

```typescript
import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { LastResponse } from '@serenity-js/rest'

interface Order {
    status: 'placed' | 'shipped'
    lines: Array<{ product: string, quantity: number }>
}

export const OrderResponse = {
    status: () =>
        LastResponse.body<Order>().status.describedAs('the status of the order'),

    numberOfLines: () =>
        LastResponse.body<Order>().lines.length.describedAs('the number of lines in the order'),
}

await actorCalled('Apisitt').attemptsTo(
    Ensure.that(OrderResponse.status(), equals('shipped')),
    Ensure.that(OrderResponse.numberOfLines(), equals(2)),
)
```

Use `.as()` to reshape an answer, as in `LastResponse.body<{ result: string[] }>().result.as(results =>
results.map(Number))`, rather than writing a question that reads the response by hand.
