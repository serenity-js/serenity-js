# Expectations

An expectation says what the answer to a question has to be. `Ensure` takes one, and so do other parts of
Serenity/JS that compare answers, such as `Wait.until` and `Check.whether`. `@serenity-js/assertions` provides the
ones below. Look here before you write a comparison yourself, and use the most specific one, since a failed check
reports the expectation's own words.

## Pick the expectation that says what you mean

| Expectation | It's met when the answer | Use it for |
|---|---|---|
| `equals(expected)` | equals `expected`, compared by value, so objects and arrays are compared by what they hold | numbers, strings, booleans, and whole objects or lists that are the outcome |
| `isTrue()`, `isFalse()` | is `true`, or `false` | a question that answers yes or no, such as `isConnected()` |
| `isPresent()` | isn't `undefined` or `null`, or, for an answer with its own `isPresent()`, such as a page element, says it's present | whether something exists, when its value doesn't matter |
| `isGreaterThan(expected)`, `isLessThan(expected)` | is a number greater, or less, than `expected` | numeric bounds |
| `isCloseTo(expected, tolerance?)` | is within ±`tolerance` of `expected`, which defaults to 1e-9 | numbers that come from floating point arithmetic |
| `isAfter(expected)`, `isBefore(expected)` | is a `Date` or a `Timestamp` after, or before, `expected` | when something happened |
| `includes(expected)` | is a string that includes the `expected` substring | part of a text |
| `startsWith(expected)`, `endsWith(expected)` | is a string that starts, or ends, with `expected` | a prefix or suffix of a text |
| `matches(expected)` | is a string that matches the regular expression | the shape of a text, such as an id |
| `contain(expected)` | is a list with an item equal to `expected` | one known item of a list |
| `containAtLeastOneItemThat(expectation)` | is a list with an item that meets `expectation` | whether any item qualifies |
| `containItemsWhereEachItem(expectation)` | is a list whose every item meets `expectation` | whether all items qualify |
| `property(name, expectation)` | has a property `name` that meets `expectation` | a field, inside `and`, `or` or a list expectation |

`@serenity-js/assertions` has no expectation for "at least", "at most" or "is empty". `not(isLessThan(5))` is "at
least 5", but a reader has to work that out, so [define one](custom-expectations.md) when a check needs it.

Other Serenity/JS modules add expectations for their own domain, such as `isVisible()` in `@serenity-js/web`. Use them
for what they check, and the ones above for the rest.

## Combine expectations with and, or and not

`and` is met when every expectation is, `or` when at least one is, and `not` when the expectation it wraps isn't:

```typescript
import { and, Ensure, equals, isGreaterThan, isLessThan, not, or } from '@serenity-js/assertions'
import { actorCalled, type QuestionAdapter } from '@serenity-js/core'

declare enum Role { Shopper = 'Sam, the shopper' }

declare const BasketTotal: () => QuestionAdapter<number>
declare const OrderStatus: () => QuestionAdapter<string>

await actorCalled(Role.Shopper).attemptsTo(
    // one outcome with two bounds
    Ensure.that(BasketTotal(), and(isGreaterThan(0), isLessThan(100))),

    // one outcome with two acceptable answers
    Ensure.that(OrderStatus(), or(equals('shipped'), equals('delivered'))),

    // one outcome that must not be there
    Ensure.that(OrderStatus(), not(equals('cancelled'))),
)
```

Combine expectations of the same answer, as the three above do. When you need two different answers to meet two
expectations, such as a status and a total, write two `Ensure`, as
[where-checks-go.md](where-checks-go.md#write-one-ensure-for-each-outcome) explains.

Prefer saying what the answer is to saying what it isn't: `equals('shipped')` says more than
`not(equals('cancelled'))`, which also passes for a status the system shouldn't have, such as a misspelling.

## Pass a question as the expected value

An expectation's arguments are `Answerable` too, so the expected value can be a question the actor answers when
the check runs:

```typescript
import { Ensure, isLessThan } from '@serenity-js/assertions'
import { actorCalled, type QuestionAdapter } from '@serenity-js/core'

declare enum Role { Shopper = 'Sam, the shopper' }

declare const DiscountedTotal: () => QuestionAdapter<number>
declare const FullPrice: () => QuestionAdapter<number>

await actorCalled(Role.Shopper).attemptsTo(
    Ensure.that(DiscountedTotal(), isLessThan(FullPrice())),
)
```

Use it for a comparison between two things the system answers, and write the expected value as a literal when the
scenario knows it. Don't work out the expected value with the same logic the system uses: a check that repeats the
calculation passes when the calculation is wrong.

## Choose the expectation that reports a useful failure

- **Don't turn the answer into a boolean to check it.** `Ensure.that(OrderStatus().as(status => status === 'shipped'), isTrue())`
  fails with "expected true, received false". `Ensure.that(OrderStatus(), equals('shipped'))` says which status it was.
- **Use `equals` for a number, `isCloseTo` for a calculated one.** `0.1 + 0.2` doesn't equal `0.3`.
- **Use `includes` for part of a text, and `contain` for one item of a list.** `includes` compares strings only.
- **Use the whole value when the whole value is the outcome,** such as a contract the response has to keep, and the
  field when it's one outcome of several: [checking-parts-of-answers.md](checking-parts-of-answers.md) explains how
  to choose.
