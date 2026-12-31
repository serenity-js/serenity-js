# Sending HTTP requests

An actor sends a request with the interaction `Send`, using the ability `CallAnApi`. This file covers how to send
one, how to give actors the ability, and what to expect back. [reading-responses.md](reading-responses.md) covers
what the actor reads from the answer.

## Send a request with `Send.a`

Choose the request class named after the HTTP method, `GetRequest`, `PostRequest`, `PutRequest`, `PatchRequest`,
`DeleteRequest`, `HeadRequest` or `OptionsRequest`, give it the path with `.to()`, and hand it to `Send.a()`.
`PostRequest`, `PutRequest` and `PatchRequest` take a body with `.with()`:

```typescript
import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { DeleteRequest, GetRequest, LastResponse, PostRequest, Send } from '@serenity-js/rest'

await actorCalled('Apisitt').attemptsTo(
    Send.a(GetRequest.to('/products')),
    Ensure.that(LastResponse.status(), equals(200)),

    Send.a(PostRequest.to('/products').with({ name: 'Espresso machine' })),
    Ensure.that(LastResponse.status(), equals(201)),

    Send.a(DeleteRequest.to(LastResponse.header('Location'))),
    Ensure.that(LastResponse.status(), equals(204)),
)
```

`Send` is the only way a scenario, a task or a question sends a request. An `axios` or `fetch` call of your own
bypasses the actor's configuration, such as its base URL and its headers, and leaves the request out of the report,
which shows every request `Send` sends with its response. Where a request needs a setting the request classes don't
offer, use `.using()`, described below.

A request is a question about the configuration of a call, so any part of it can be a question, as in
`DeleteRequest.to(LastResponse.header('Location'))`: the actor answers it when it sends the request. A body can hold
questions too, as the next section explains.

## Send a body

`.with()` takes the body of the request, which can hold `Answerable` values at any depth: a question, such as a value
the actor noted earlier or read from the last response, in an object, in an array, or in an object inside an array.
The request answers them when the actor sends it, so a task can pass its `Answerable` parameters on as they are:

```typescript
import { Answerable } from '@serenity-js/core'
import { PostRequest } from '@serenity-js/rest'

export const RequestToCalculate = (expression: Answerable<string>, precision: Answerable<number>) =>
    PostRequest.to('/calculations').with({ expressions: [ expression ], precision })
```

A body that is a number, a boolean or `null` is sent as JSON, so `.with(5)` sends `5`, and `.with(null)` sends `null`.
When the request sets a content type that isn't JSON, such as `application/x-www-form-urlencoded` or `text/plain`, a
number, a boolean or `null` isn't converted, so the body must be a string: `.with(String(5))`.
A `Buffer`, `FormData`, `URLSearchParams` and a stream are sent as they are.

## Give actors `CallAnApi` in the Cast

Actors get their abilities in the `Cast` the project passes to `configure`, not with `whoCan` in a scenario. `CallAnApi.at()`
takes the base URL of the API. The `Cast` receives it in a typed configuration object, and the project's Serenity/JS
configuration fills that object in from the test environment, so that the same scenarios run against any environment:

```typescript
import { Actor, Cast, configure } from '@serenity-js/core'
import { CallAnApi } from '@serenity-js/rest'
import { ensure, isNotBlank } from 'tiny-types'

export interface ActorsConfiguration {
    baseApiUrl: string
}

export class Actors implements Cast {
    private readonly baseApiUrl: string

    constructor(configuration: ActorsConfiguration) {
        this.baseApiUrl = ensure('baseApiUrl', configuration.baseApiUrl, isNotBlank())
    }

    prepare(actor: Actor): Actor {
        return actor.whoCan(CallAnApi.at(this.baseApiUrl))
    }
}

// in the project's Serenity/JS configuration, where the Cast is created
configure({
    actors: new Actors({
        baseApiUrl: process.env.SHOP_API_URL || 'http://localhost:3000/',
    }),
})
```

`prepare` only uses the values the `Cast` was given. The `process.env` is read, and its defaults are given, only where
`configure` creates the `Cast`, in the project's Serenity/JS configuration. Use `||` rather than `??`, so that an empty
variable falls back to the default instead of failing `isNotBlank()`.

A configuration field whose value can be missing, such as one read from an environment variable, is typed
`string | undefined`, and the `Cast`'s constructor narrows it. Where the value has a sensible default, give it an
actual value, such as the address of the API on the developer's machine, where `configure` creates the `Cast`, as above.
That field is a `string`, since it can't be missing any more.
Never default to `''`: an empty string isn't valid configuration, and defaulting to it only means guarding against it
somewhere else. When there's no sensible default, leave the value undefined, and let the constructor refuse it with a
message that names the field.

`@serenity-js/core` doesn't re-export `ensure` or `isNotBlank`. Import them from `tiny-types` only when the project
depends on it directly, and check which version it depends on. From tiny-types 2.2.0, `ensure` narrows the value it
returns to what its first three predicates guarantee, so `ensure(…, isNotBlank())` turns a `string | undefined` into a `string`,
with no cast:

```typescript
import { Actor, Cast } from '@serenity-js/core'
import { CallAnApi } from '@serenity-js/rest'
import { ensure, isNotBlank } from 'tiny-types'

interface ActorsConfiguration {
    baseApiUrl: string | undefined
}

class Actors implements Cast {
    private readonly baseApiUrl: string

    constructor(configuration: ActorsConfiguration) {
        this.baseApiUrl = ensure('baseApiUrl', configuration.baseApiUrl, isNotBlank())
    }

    prepare(actor: Actor): Actor {
        return actor.whoCan(CallAnApi.at(this.baseApiUrl))
    }
}
```

On an older version, `ensure` returns the type it was given, and without tiny-types there's no `ensure` at all. In both
cases, check the value with a plain `if` that throws, which narrows the type on any version:

```typescript
import { Actor, Cast } from '@serenity-js/core'
import { CallAnApi } from '@serenity-js/rest'

interface ActorsConfiguration {
    baseApiUrl: string | undefined
}

class Actors implements Cast {
    private readonly baseApiUrl: string

    constructor(configuration: ActorsConfiguration) {
        if (! configuration.baseApiUrl) {
            throw new Error('baseApiUrl should not be blank')
        }
        this.baseApiUrl = configuration.baseApiUrl
    }

    prepare(actor: Actor): Actor {
        return actor.whoCan(CallAnApi.at(this.baseApiUrl))
    }
}
```

When the project already has a `Cast`, add to it rather than creating another one, and follow how its configuration
is created and where it reads the environment.

A `Cast` that needs one value may take it as a positional parameter, such as `constructor(private readonly baseApiUrl: string)`.
When you add a second value to it, turn its parameters into a configuration object, such as `ActorsConfiguration`,
rather than add a second positional parameter.

An actor has one ability of each type, so one `CallAnApi`, at one base URL. **A second API gets a second actor**,
named after the role that uses it, such as a payments clerk, whose `CallAnApi` points at an address the configuration
gives it separately. The `Cast` tells the actors apart by name:

```typescript
import { Actor, Cast, configure } from '@serenity-js/core'
import { CallAnApi } from '@serenity-js/rest'
import { ensure, isNotBlank } from 'tiny-types'

export interface ActorsConfiguration {
    shopApiUrl: string
    paymentsApiUrl: string
}

export class Actors implements Cast {
    private readonly shopApiUrl: string
    private readonly paymentsApiUrl: string

    constructor(configuration: ActorsConfiguration) {
        this.shopApiUrl = ensure('shopApiUrl', configuration.shopApiUrl, isNotBlank())
        this.paymentsApiUrl = ensure('paymentsApiUrl', configuration.paymentsApiUrl, isNotBlank())
    }

    prepare(actor: Actor): Actor {
        return actor.whoCan(
            CallAnApi.at(actor.name === 'Pat, the payments clerk'
                ? this.paymentsApiUrl
                : this.shopApiUrl),
        )
    }
}

// the project's Serenity/JS configuration reads one environment variable for each URL
configure({
    actors: new Actors({
        shopApiUrl: process.env.SHOP_API_URL || 'http://localhost:3000/',
        paymentsApiUrl: process.env.PAYMENTS_API_URL || 'http://localhost:3001/',
    }),
})
```

Never send a request to the absolute URL of another API from an actor who calls a different one: the request leaves
the address the `Cast` configured, and the environment can no longer change it.

## Choose the base URL and the path together

The actor resolves a request's path against the base URL with `new URL(path, baseURL)`, so what the path starts with
decides what's left of the base:

| Base URL | Path | Request goes to |
|---|---|---|
| `http://localhost:3000/api/` | `products` | `http://localhost:3000/api/products` |
| `http://localhost:3000/api/` | `/products` | `http://localhost:3000/products` |
| `http://localhost:3000/api` | `products` | `http://localhost:3000/products` |

A path with a leading slash replaces the base's own path, and a base without a trailing slash loses its last segment.
When the API lives under a path, such as `/api/` or `/v4/`, end the base URL with a slash and write the paths without
a leading slash, or keep the whole path in the requests and the base URL at the host. Follow what the project's other
requests do, and check the first request you add reaches the address you meant.

## Configure a request with `.using`

Every request class has `.using()`, which takes the parts of the underlying Axios request configuration, such as
`params`, `headers` or `timeout`, for this request only. `.using()` accepts answerable values, such
as a `params` value that is a question:

```typescript
import { GetRequest } from '@serenity-js/rest'

export const RequestToSearchProducts = (term: string) =>
    GetRequest.to('/products').using({ params: { q: term, limit: 10 } })
```

Prefer `params` to building the query string by hand, as it escapes the values. Header names are case-insensitive:
write them in title case, as in `{ headers: { 'Content-Type': 'text/plain' } }`. For a header every request needs,
such as an authorisation token, use `ChangeApiConfig.setHeader(name, value)` once, in a task that logs the actor in,
instead of repeating it in each request.

## Expect error responses, not exceptions

`Send` doesn't fail when the API answers with an error status such as 404 or 500: the response becomes the
`LastResponse`, and the actor carries on. A scenario that doesn't check the status goes on to read the body of an error
response, and fails somewhere further down, with a message about the body rather than the request. Check the status
of the response before its body, as [where-checks-go.md](where-checks-go.md) explains.

What does fail a `Send` is a call that gets no response: a timeout, a network error or a refused connection. The error
names the request's method and URL.

A scenario that expects an error, such as an unauthorised request, checks for it:

```typescript
import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled } from '@serenity-js/core'
import { GetRequest, LastResponse, Send } from '@serenity-js/rest'

await actorCalled('Apisitt').attemptsTo(
    Send.a(GetRequest.to('/orders/7')),
    Ensure.that(LastResponse.status(), equals(401)),
)
```
