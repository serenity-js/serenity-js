---
name: serenity-js-checking-outcomes
description: "Guidance for checking outcomes in Serenity/JS tests with @serenity-js/assertions: Ensure.that and Ensure.eventually, the expectations they compare with, such as equals and includes, and custom expectations for comparisons the library lacks. Use when adding, fixing, extending or refactoring what a scenario checks, such as a value, a field of a response, each item of a list, or an outcome that arrives later, in a project that uses @serenity-js/* modules, including small changes such as adding one more check, and even when the request doesn't mention Serenity/JS. Helps AI agents check one outcome per Ensure, at the business level, in the scenario; compare with expectations instead of another assertion library; and wait for an outcome only where it arrives later."
---

# Checking outcomes with Ensure and expectations

In Serenity/JS, an actor checks an outcome by performing `Ensure`: it takes a value, or a question the actor
answers, and an **expectation** the answer has to meet. When it doesn't, the failure says what was expected and what
the system gave, and the report shows the check as a step of the scenario, in the words of the question and the
expectation.

`@serenity-js/assertions` provides `Ensure`, with `Ensure.that` for outcomes that are already there and
`Ensure.eventually` for those that arrive later, and the expectations to compare with: `equals`, `includes`,
`isPresent`, `isGreaterThan` and the others, which `and`, `or` and `not` combine. The skill `serenity-js-screenplay`
covers the questions you check and the tasks that produce them, so this one doesn't repeat them.

## Read the files for your change before you start

This page is an overview: the rules for your change are in the files below. Before you edit any file, read every
file listed for your change, even for a one-line change, and even when an existing scenario shows the pattern.

- **Before adding a check to a scenario or changing one**, such as fixing it, adding one more `Ensure`, or checking
  the outcome of a new feature, read [where-checks-go.md](references/where-checks-go.md),
  [ensure-that-and-eventually.md](references/ensure-that-and-eventually.md) and
  [expectations.md](references/expectations.md)
- **Before checking a field of a response or of another object, or part of a list**, such as one item, the number of
  items, or each item, read [checking-parts-of-answers.md](references/checking-parts-of-answers.md), and the three
  files above
- **Before waiting for an outcome**, such as a job that finishes in the background, or a page that updates after a
  request, read [ensure-that-and-eventually.md](references/ensure-that-and-eventually.md) and
  [where-checks-go.md](references/where-checks-go.md)
- **Before comparing in a way `@serenity-js/assertions` has no expectation for**, such as "at least", "is empty", or a
  combined check that several scenarios repeat, read [custom-expectations.md](references/custom-expectations.md) and
  [expectations.md](references/expectations.md)
- **Before moving a check, or deciding where a new one belongs**, such as between a task and a scenario, read
  [where-checks-go.md](references/where-checks-go.md)

What each file covers:

- [ensure-that-and-eventually.md](references/ensure-that-and-eventually.md): when `Ensure.that` fits and when
  `Ensure.eventually` does, and how long it waits, inside the test runner's timeout
- [expectations.md](references/expectations.md): the expectations `@serenity-js/assertions` provides, what each
  compares, how to combine them with `and`, `or` and `not`, and how to pass a question as the expected value
- [checking-parts-of-answers.md](references/checking-parts-of-answers.md): check a field, or part of a list,
  instead of a whole object
- [custom-expectations.md](references/custom-expectations.md): define an expectation with `Expectation.define`
- [where-checks-go.md](references/where-checks-go.md): one `Ensure` per outcome, at the business level, in the
  scenario, and the checks that belong in a task

## Rules for every change

These rules are summaries: read the files above first, because each one explains how to apply them:

- Check with `Ensure.that`, and with `Ensure.eventually` only for an outcome that arrives later: in the task that
  causes the outcome, so the steps after it can rely on it, or in the scenario, for an outcome no task is
  responsible for, as
  [ensure-that-and-eventually.md](references/ensure-that-and-eventually.md#check-what-arrives-later-with-ensureeventually)
  explains
- Give a wait for an outcome less time than the test runner's timeout leaves, as
  [ensure-that-and-eventually.md](references/ensure-that-and-eventually.md#keep-the-wait-inside-the-test-runners-timeout)
  explains
- Compare with an expectation from `@serenity-js/assertions`, and combine several with `and`, `or` and `not`, as
  [expectations.md](references/expectations.md#combine-expectations-with-and-or-and-not) explains
- Pass the question to `Ensure`, never its answer, and check the field or the items the scenario is about, not a
  whole object, as
  [checking-parts-of-answers.md](references/checking-parts-of-answers.md#check-the-fields-a-scenario-is-about)
  explains
- Define a missing comparison with `Expectation.define` once, rather than writing it out in each scenario, as
  [custom-expectations.md](references/custom-expectations.md#define-an-expectation-for-a-comparison-thats-missing)
  explains
- Write one `Ensure` for each outcome, at the business level, in the scenario, with the check of the transport in
  the task that sends the request, and a check of a precondition failing with `TestCompromisedError`, as
  [where-checks-go.md](references/where-checks-go.md#protect-a-precondition-with-testcompromisederror) explains
- Write new checks with `Ensure`, and no other assertion library. Leave the project's existing checks from another
  library as they are, and say so in your reply, unless you're asked to refactor those scenarios: then replace them
  with their Serenity/JS equivalents, as
  [where-checks-go.md](references/where-checks-go.md#dont-use-another-assertion-library) explains

## How the building blocks fit together

```typescript
import {
    and, containItemsWhereEachItem, Ensure, equals, isGreaterThan, isLessThan, property,
} from '@serenity-js/assertions'
import { actorCalled, Duration, type Interaction, type QuestionAdapter, Task, the } from '@serenity-js/core'

interface Order {
    status: string
    total: number
    lines: Array<{ sku: string, quantity: number }>
}

// the interaction and the questions are the project's own, see the skill serenity-js-screenplay
declare const SendShipRequest: () => Interaction
declare const ResponseStatus: () => QuestionAdapter<number>
declare const OrderDetails: () => QuestionAdapter<Order>

// the check of the transport is in the task that sends the request, and so is the wait for the outcome
// the task causes, which a background job delivers some time after the request returns
const ShipOrder = () =>
    Task.where(the`#actor ships the order`,
        SendShipRequest(),
        Ensure.that(ResponseStatus(), equals(202)),
        Ensure.eventually(OrderDetails().status, equals('shipped'))
            .timeoutAfter(Duration.ofSeconds(3)),
    )

declare enum Role { Shopper = 'Sam, the shopper' }

// the scenario checks the outcomes that are there by then, one Ensure each, about the fields it's about
await actorCalled(Role.Shopper).attemptsTo(
    ShipOrder(),
    Ensure.that(OrderDetails().total, and(isGreaterThan(0), isLessThan(100))),
    Ensure.that(OrderDetails().lines, containItemsWhereEachItem(property('quantity', isGreaterThan(0)))),
)
```

Each `Ensure` takes the question itself, so the actor answers it when the check runs, and a failed check reports the
expectation, such as "have value greater than 0 and have value that's less than 100", with what the system gave.
The other files of this skill declare `OrderDetails`, `Order` and `Role` the same way.
