# Custom expectations

Define an expectation when a comparison the scenario needs is missing from
[the ones `@serenity-js/assertions` provides](expectations.md#pick-the-expectation-that-says-what-you-mean), or when
several scenarios repeat the same combined check. Without one, the comparison ends up in a scenario as an answer
that's been turned into a boolean, or as a pile of `Ensure` that say the same thing a different way each time.

## Define an expectation for a comparison that's missing

`Expectation.define` takes three arguments: the name of the expectation, which appears in assertion errors; the
relationship between the answer and the expected value, in the words of the report; and a predicate that gets the
answer, then the expected values, and says whether the answer meets them:

```typescript
import { Ensure } from '@serenity-js/assertions'
import { actorCalled, Expectation, type QuestionAdapter } from '@serenity-js/core'

export const isAtLeast = Expectation.define(
    'isAtLeast',                                    // the function's name, used in assertion errors
    'have value of at least',                       // the relationship, used in the report
    (actual: number, expected: number) => actual >= expected,
)

declare enum Role { Shopper = 'Sam, the shopper' }

declare const BasketTotal: () => QuestionAdapter<number>

await actorCalled(Role.Shopper).attemptsTo(
    Ensure.that(BasketTotal(), isAtLeast(30)),      // reported as: … ensures that the basket total does have value of at least 30
)
```

- **The expected values are `Answerable`.** The function you get takes a value or a question for each argument
  after the answer, and answers it before it calls the predicate, so `isAtLeast(MinimumOrder())` works with no
  more code, and the predicate gets plain values.
- **With one expected value,** the report shows the relationship, then the value. With none, or several, the
  relationship is the whole description, so give a function that builds it from the values, as `isCloseTo` does in
  `@serenity-js/assertions`.
- **The predicate returns whether the expectation is met,** a boolean or a promise of one. It doesn't throw for an
  answer that doesn't meet it, and it doesn't change the system.
- **Name it for what the check says,** `isAtLeast`, `isEmpty`, `isWithinOneDayOf`, so that the scenario reads as
  the requirement, and word the relationship so that "does …" completes the report, as the library's own do: "have value of at least", "become empty".
- **Check that the library lacks it first,** in [expectations.md](expectations.md), and check what the project
  already defines. Define an expectation once, where the project keeps its questions and tasks about the same
  concept, and reuse it.
- **Don't define one for what `and`, `or` or `not` already say clearly,** such as a number between two bounds.

## Define an expectation for a combined check that several places repeat

When several scenarios repeat the same combination of conditions about one answer, such as a status and the fields
that go with it, define one expectation for it, with a name from your domain, so that each scenario says
what it means, and the rule changes in one place:

```typescript
import { Ensure } from '@serenity-js/assertions'
import { actorCalled, Expectation, type QuestionAdapter } from '@serenity-js/core'

interface Order {
    status: string
    paid: boolean
    lines: Array<{ sku: string, quantity: number }>
}

export const isReadyToShip = Expectation.define(
    'isReadyToShip',
    'be ready to ship',
    (order: Order) =>
        order.status === 'packed' && order.paid && order.lines.length > 0,
)

declare enum Role { Shopper = 'Sam, the shopper' }

declare const OrderDetails: () => QuestionAdapter<Order>

await actorCalled(Role.Shopper).attemptsTo(
    Ensure.that(OrderDetails(), isReadyToShip()),
)
```

A combined check like this reports that the order wasn't ready, with the order, but not which condition failed.
When a scenario cares which one, because they're different outcomes, write one `Ensure` for each, as
[where-checks-go.md](where-checks-go.md#write-one-ensure-for-each-outcome) explains, and keep the combined
expectation for the places that need the rule as a whole.

An expectation defined with `Expectation.define` works wherever Serenity/JS compares an answer: in `Ensure.that`
and `Ensure.eventually`, in `Check.whether`, and in `Wait.until`.
