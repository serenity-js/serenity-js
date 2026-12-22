# Answerables in a request body

A request can take its path, its configuration and its body from questions, so that a task can send what the actor
learned earlier, or what its caller passed in. The path and the configuration resolve the questions they're given.
A body that's a plain object doesn't, yet. This file shows what works today.

## Wrap the body in `Question.fromObject`

`.with()` answers the body it's given only at the top level. When the body itself is a question, such as the result of
`Question.fromObject`, the actor answers it. When the body is a plain object with a question in one of its properties,
the actor sends the question object itself instead of its answer, where the API expects the value. The request still
goes out, and the check that follows fails far from the cause.

`Question.fromObject` makes the whole object a question, which answers every property that's an `Answerable`, in
nested objects and arrays as well:

```typescript
import { Answerable, Question } from '@serenity-js/core'
import { PostRequest } from '@serenity-js/rest'

export const RequestToCalculate = (expression: Answerable<string>, precision: Answerable<number>) =>
    PostRequest.to('/calculations')
        .with(Question.fromObject({ expressions: [ expression ], precision }))
```

`expression` and `precision` can each be a literal, or a question, such as a value the actor noted earlier or read
from the last response. Every property of the object is answered, not only the ones you expect to be questions, so
a literal passes through as it is.

Wrap the body even when every caller passes literals. A task that takes `Answerable` parameters is meant to accept a
question from its next caller, and a body that isn't wrapped breaks then, without anyone changing the request.

Don't write this instead:

```text
PostRequest.to('/calculations').with({ expressions: [ expression ], precision })
```

It compiles, as `.with()` accepts any value, and it works as long as `expression` and `precision` are literals. It
sends the questions when they aren't.

## Use `.using()` for the configuration, which resolves questions already

`.using()` wraps its configuration in `Question.fromObject` for you, so the values of `params` and `headers` can be
questions without any wrapping:

```typescript
import { Answerable } from '@serenity-js/core'
import { GetRequest } from '@serenity-js/rest'

export const RequestToCalculate = (expression: Answerable<string>) =>
    GetRequest.to('/calculations').using({ params: { expr: expression } })
```

Use `.using({ params })` for a query string, and `.with(Question.fromObject({ … }))` for a body. A request that has both
takes both: `.with()` and `.using()` keep what the other set.

## Answer a parameter into a constant when the body needs more than copying

When the body needs the answers to be combined or transformed, such as a total of two values or a list of items, write
a question that answers each parameter, and build the body from them, as `serenity-js-screenplay` explains:

```typescript
import { Answerable, Question } from '@serenity-js/core'
import { PostRequest } from '@serenity-js/rest'

const BodyOfTheSum = (first: Answerable<number>, second: Answerable<number>) =>
    Question.about('the body of the request to sum two numbers', async actor => {
        const a = await actor.answer(first)
        const b = await actor.answer(second)
        return { expressions: [ `${ a } + ${ b }` ] }
    })

export const RequestToSum = (first: Answerable<number>, second: Answerable<number>) =>
    PostRequest.to('/calculations').with(BodyOfTheSum(first, second))
```
