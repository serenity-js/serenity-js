---
name: serenity-js-rest-api
description: "Guidance for writing and changing Serenity/JS scenarios that call an HTTP API with @serenity-js/rest. Use when adding, fixing, extending, renaming, deduplicating, debugging or refactoring scenarios, or the tasks and requests they use, that send a request to an HTTP API or check its response, in a project that uses @serenity-js/* modules, including small changes such as adding one more request or check, and even when the request doesn't mention Serenity/JS. Helps AI agents send requests with Send and CallAnApi, read responses with LastResponse, name requests after the business domain and reuse them, check the status and content type in the task that sends a request, and build a request body from values the actor answers later."
---

# Testing HTTP APIs with `@serenity-js/rest`

An actor who can **`CallAnApi`** sends requests to an HTTP API with the interaction **`Send`**, and finds out what
the API answered by asking **`LastResponse`**. Requests are questions about the configuration of a call, such as
`GetRequest.to('/products')`, so a task or a scenario can build them from values the actor only knows later.

This skill covers what is specific to HTTP. Tasks, questions and abilities, and how to name, group and reuse them,
are in the `serenity-js-screenplay` skill, which applies to every change below.

## Read the files for your change before you start

This page is an overview: the rules for your change are in the files below. Before you edit any file, read every
file listed for your change, even for a one-line change, and even when an existing scenario shows the pattern.

- **Before adding a scenario that calls an API, or changing one**, such as sending one more request, checking a
  response, or fixing a failing call, read [sending-requests.md](references/sending-requests.md) and
  [reading-responses.md](references/reading-responses.md)
- **Before adding a scenario for an API the project has no requests or tasks for yet**, such as another endpoint, also
  read [requests-in-domain-terms.md](references/requests-in-domain-terms.md) and
  [where-checks-go.md](references/where-checks-go.md)
- **Before writing, changing or reusing a request**, or removing duplication between scenarios that send similar
  requests, read [requests-in-domain-terms.md](references/requests-in-domain-terms.md)
- **Before writing or changing a task that sends a request**, read [where-checks-go.md](references/where-checks-go.md)
- **Before giving a request a body, a path or parameters that come from a question**, such as a value the actor noted
  earlier, a parameter of a task, or another response, read
  [answerables-in-request-bodies.md](references/answerables-in-request-bodies.md)
- **Before giving actors a base URL, a second API or a header every request needs**, read
  [sending-requests.md](references/sending-requests.md)

What each file covers:

- [sending-requests.md](references/sending-requests.md): send a request with `Send.a`, choose the request class, give
  actors `CallAnApi` in the `Cast` with a base URL, configure a request with `.using`, and what happens when the API
  answers with an error
- [reading-responses.md](references/reading-responses.md): read the status, a header and the body with `LastResponse`,
  describe the body with an interface, and read a part of it
- [requests-in-domain-terms.md](references/requests-in-domain-terms.md): name a request after what the business asks
  of the API with `.describedAs()`, look for a request the project already has, and propose making it reusable
- [where-checks-go.md](references/where-checks-go.md): check the transport in the task that sends the request and the
  outcome in the scenario, and give tasks that send requests `Answerable` parameters
- [answerables-in-request-bodies.md](references/answerables-in-request-bodies.md): build a body from `Answerable`
  values with `Question.fromObject`, and why `.with()` can't do it on its own

## Rules for every change

These rules are summaries: read the files above first, because each one explains how to apply them:

- Send requests with `Send.a`, and read responses with `LastResponse`. Don't call `axios`, `fetch` or `http` from a
  scenario, a task or a question, as [sending-requests.md](references/sending-requests.md#send-a-request-with-senda)
  explains
- Give actors `CallAnApi` in the `Cast`, with a base URL from the test environment, and send requests to paths
  relative to it, as
  [sending-requests.md](references/sending-requests.md#give-actors-callanapi-in-the-cast) explains
- Check the status of every response you depend on: an error status doesn't fail a `Send`, as
  [sending-requests.md](references/sending-requests.md#expect-error-responses-not-exceptions) explains
- Describe the body of a response with an interface, and pass it to `LastResponse.body<T>()`, as
  [reading-responses.md](references/reading-responses.md#describe-the-body-with-an-interface) explains
- Look for a request the project already has before you write one, and when it's out of reach, such as one local to
  another spec, write your own and propose making it reusable, as
  [requests-in-domain-terms.md](references/requests-in-domain-terms.md#look-for-the-request-the-project-already-has)
  explains
- Check the transport, such as the status and the content type, in the task that sends the request, and the
  outcome of the workflow in the scenario, as [where-checks-go.md](references/where-checks-go.md) explains
- Wrap a body that contains an `Answerable` in `Question.fromObject`, as
  [answerables-in-request-bodies.md](references/answerables-in-request-bodies.md) explains

## How the building blocks fit together

```typescript
import { Ensure, equals, includes } from '@serenity-js/assertions'
import { Actor, actorCalled, Answerable, Cast, configure, Question, Task, the } from '@serenity-js/core'
import { CallAnApi, LastResponse, PostRequest, Send } from '@serenity-js/rest'

// the Cast gives every actor an ability to call the API at the address the test environment provides
class Actors implements Cast {
    constructor(private readonly env: NodeJS.ProcessEnv) {}

    prepare(actor: Actor): Actor {
        return actor.whoCan(CallAnApi.at(this.env.SHOP_API_URL ?? 'http://localhost:3000/'))
    }
}

configure({ actors: new Actors(process.env) })

// the shape of the part of the response the tests read
interface Basket {
    id: string
    items: Array<{ product: string, quantity: number }>
}

// a request named after what the business asks of the API, which accepts answerable values
const RequestToAddToBasket = (product: Answerable<string>, quantity: Answerable<number>) =>
    PostRequest.to('/basket/items')
        .with(Question.fromObject({ product, quantity }))
        .describedAs(the`a request to add ${ quantity } of ${ product } to the basket`)

// a task for a goal of the business domain checks the transport of the request it sends
const AddToBasket = (product: Answerable<string>, quantity: Answerable<number>) =>
    Task.where(the`#actor adds ${ quantity } of ${ product } to the basket`,
        Send.a(RequestToAddToBasket(product, quantity)),
        Ensure.that(LastResponse.status(), equals(201)),
        Ensure.that(LastResponse.header('content-type'), includes('application/json')),
    )

// a question names what the scenario reads from the response
const BasketItems = () =>
    LastResponse.body<Basket>().items.describedAs('the items in the basket')

// the scenario checks the outcome
await actorCalled('Alice, the shopper').attemptsTo(
    AddToBasket('Espresso machine', 1),
    Ensure.that(BasketItems(), equals([ { product: 'Espresso machine', quantity: 1 } ])),
)
```

Most scenarios of a project that tests an API look like this one, with the `Cast` in the test configuration, the
requests and tasks in `src/`, and the scenario reading as a sequence of goals and checks. Name the actors after the
roles they play, as `serenity-js-screenplay` explains.
