# Checking parts of answers

A response, an order or a page often holds more than a scenario cares about: ids, timestamps, fields another
scenario checks. `equals` compares a whole object by value, so checking all of it ties the scenario to every one of
those fields. Check the part the scenario is about.

## Check the fields a scenario is about

A question that answers an object gives you the object's fields as questions too, so you pass a field straight to
`Ensure`, and a failure names it:

```typescript
import { Ensure, equals, includes } from '@serenity-js/assertions'
import { actorCalled, type QuestionAdapter } from '@serenity-js/core'

interface Order {
    id: string
    status: string
    customer: { name: string }
    lines: Array<{ sku: string, quantity: number }>
}

declare enum Role { Shopper = 'Sam, the shopper' }

// a question that answers the order, such as the body of the last response
declare const OrderDetails: () => QuestionAdapter<Order>

await actorCalled(Role.Shopper).attemptsTo(
    Ensure.that(OrderDetails().status, equals('shipped')),
    Ensure.that(OrderDetails().customer.name, includes('Sam')),
    Ensure.that(OrderDetails().lines[0].sku, equals('SKU-1')),
    Ensure.that(OrderDetails().lines.length, equals(2)),
)
```

- **Use the field of the question** for a field, a nested field, an item at a position, or `length`: it needs no
  new code, and the report says what was checked.
- **Use `property(name, expectation)`** when you have the whole object and an expectation, such as inside `and`, or in
  an expectation for the items of a list: `containItemsWhereEachItem(property('quantity', isGreaterThan(0)))`.
- **Use `equals` with the whole object** only when the whole object is the outcome, such as the exact body an API
  has to answer, and nothing in it changes between runs. A scenario that checks one outcome of a response with
  `equals` on all of it fails whenever anyone adds a field.
- **Don't answer the question and check the answer in code.** `const order = await actor.answer(OrderDetails())`
  followed by a comparison, or a check on the object's fields with another assertion library, leaves the report
  with no check to show, and a failure with no expected and received values.

When there's no question for the part you need, write one with a transformation, or with `.of()`, as the skill
`serenity-js-screenplay` explains.

## Check part of a list

Pick what the scenario is about: the number of items, whether there's an item, whether every item qualifies, or one
item:

```typescript
import {
    containAtLeastOneItemThat, containItemsWhereEachItem, Ensure, equals, isGreaterThan, property,
} from '@serenity-js/assertions'
import { actorCalled, List, type QuestionAdapter } from '@serenity-js/core'

interface OrderLine {
    sku: string
    quantity: number
}

declare enum Role { Shopper = 'Sam, the shopper' }

declare const OrderLines: () => QuestionAdapter<OrderLine[]>

await actorCalled(Role.Shopper).attemptsTo(
    // how many
    Ensure.that(OrderLines().length, equals(2)),

    // whether any item qualifies
    Ensure.that(OrderLines(), containAtLeastOneItemThat(property('sku', equals('SKU-1')))),

    // whether every item qualifies
    Ensure.that(OrderLines(), containItemsWhereEachItem(property('quantity', isGreaterThan(0)))),

    // how many of them qualify
    Ensure.that(
        List.of(OrderLines()).where(property('quantity', isGreaterThan(1))).count(),
        equals(1),
    ),

    // one of them
    Ensure.that(List.of(OrderLines()).first().sku, equals('SKU-1')),
)
```

- **`containAtLeastOneItemThat` and `containItemsWhereEachItem`** take the expectation an item has to meet, and
  are the check for "some" and "every". `contain(item)` is the check for an item equal to one you have.
- **`List.of(…)`** selects items before you check them, with `where`, `first()`, `last()`, `nth(index)` and
  `count()`. Use it when the scenario is about the selection, such as "the items over 1".
- **An empty list doesn't meet `containItemsWhereEachItem`,** so it fails for a list with no items, and you don't
  need a separate check that the list isn't empty.

## Check each item that has its own answer

Sometimes each item needs its own request, such as a set of expressions and the result each gives, and then no one
answer holds them all. Repeat the activities for each item with `List.of(…).forEach`, which the skill
`serenity-js-screenplay` explains, and put one `Ensure` inside, so that the report shows which item failed:

```typescript
import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled, type Interaction, List, type QuestionAdapter } from '@serenity-js/core'

declare enum Role { Shopper = 'Sam, the shopper' }

declare const RequestPriceOf: (sku: string) => Interaction
declare const PriceInResponse: () => QuestionAdapter<number>

const prices = [
    { sku: 'SKU-1', price: 10 },
    { sku: 'SKU-2', price: 25 },
]

await actorCalled(Role.Shopper).attemptsTo(
    List.of(prices).forEach(({ actor, item }) =>
        actor.attemptsTo(
            RequestPriceOf(item.sku),
            Ensure.that(PriceInResponse(), equals(item.price)),
        )
    ),
)
```

When one answer holds all the items, such as the list in a single response, use one expectation for the list, as
above.
