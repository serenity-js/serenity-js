# Where checks go

A scenario is how the project says what the system should do, so its checks are the requirements. This file says
which checks belong in the scenario, which belong in a task, and which don't belong anywhere.

## Write one Ensure for each outcome

An outcome is one thing a person who cares about the system would say it should do: "the order is shipped", "the
total is under 100", "every line has a quantity". Write one `Ensure` for each, so the report lists the outcomes
that held, and the one that didn't:

```typescript
import { Ensure, equals, isGreaterThan } from '@serenity-js/assertions'
import { actorCalled, type QuestionAdapter } from '@serenity-js/core'

interface Order {
    status: string
    total: number
}

declare enum Role { Shopper = 'Sam, the shopper' }

declare const OrderDetails: () => QuestionAdapter<Order>

await actorCalled(Role.Shopper).attemptsTo(
    Ensure.that(OrderDetails().status, equals('shipped')),
    Ensure.that(OrderDetails().total, isGreaterThan(0)),
)
```

- **Two outcomes are two `Ensure`.** `Ensure.that(OrderDetails(), equals({ status: 'shipped', total: 30, … }))`
  folds them into one failure that doesn't say which one broke, and ties the scenario to the rest of the object.
- **One outcome with several conditions is one `Ensure`,** with `and`, `or` or `not`, as in
  [expectations.md](expectations.md#combine-expectations-with-and-or-and-not): a total between 0 and 100 is
  one outcome.
- **Don't check what another check already implies.** An `isPresent()` before an `equals` on the same value adds a
  step that can't fail on its own.
- **Don't check what the scenario isn't about.** Checking every field of a response because it's there makes the
  scenario fail for reasons it doesn't describe.

## Check at the business level, in the scenario

Put the checks of the outcomes the scenario is about in the scenario, in the words of the business, so a reader
sees what the system promises without opening a task. The scenario names what's checked, and the tasks it calls
only do things:

- **Check a result a person would recognise:** the order's status, the price shown, the message the customer
  receives. Avoid checks of the means: a status code of an intermediate call, or that a button was clicked.
- **Keep the expected values in the scenario.** A task that does the work and also checks "the total is 30" hides the
  requirement in a function other scenarios use, and fails them when only one's data changes.
- **The exception is the wait for an outcome a task causes.** A task waits for its own outcome, with
  `Ensure.eventually` when the wait is also its check, as
  [ensure-that-and-eventually.md](ensure-that-and-eventually.md#check-what-arrives-later-with-ensureeventually)
  explains, and the scenario checks what that outcome holds.
- **Don't wrap a check in a function just to name it,** unless several scenarios repeat it: then it's an
  expectation, as [custom-expectations.md](custom-expectations.md) explains.

## Check the transport in the task that sends the request

A check that a request got through, such as an HTTP status of 200, or that a page loaded, doesn't say anything about
the business. It protects the next step from running on nothing, so it goes in the task that makes the request, as the
last of its activities. Then every scenario that uses the task gets it, a failure points to the step that broke, and
the scenario keeps to its outcomes. The skill `serenity-js-screenplay` explains how to write the task:

```typescript
import { Ensure, equals } from '@serenity-js/assertions'
import { type Interaction, type QuestionAdapter, Task, TestCompromisedError, the } from '@serenity-js/core'

declare const SendShipRequest: () => Interaction
declare const ResponseStatus: () => QuestionAdapter<number>

export const ShipOrder = () =>
    Task.where(the`#actor ships the order`,
        SendShipRequest(),
        Ensure.that(ResponseStatus(), equals(202))
            .otherwiseFailWith(TestCompromisedError, 'The server did not accept the request to ship the order'),
    )
```

`otherwiseFailWith` makes a failure of the check say the scenario was compromised, not that the system broke the
requirement it describes. Use it when the check protects a precondition, and leave it out when the status is what
the scenario is about, such as one that checks that a request is refused with a 403: that's an outcome, and it
belongs in the scenario.

## Protect a precondition with TestCompromisedError

When a scenario can only say anything about the system if something else works, such as an API that has to be
available, check that first, in a task, and fail with `TestCompromisedError`. A report that says the scenario was
*compromised* tells the reader the API can't be tested, where a failed outcome would claim the API is wrong:

```typescript
import { Ensure, equals } from '@serenity-js/assertions'
import { type Interaction, type QuestionAdapter, Task, TestCompromisedError, the } from '@serenity-js/core'

declare const SendStatusRequest: () => Interaction
declare const ResponseStatus: () => QuestionAdapter<number>

export const CheckTheApiIsAvailable = () =>
    Task.where(the`#actor checks the API is available`,
        SendStatusRequest(),
        Ensure.that(ResponseStatus(), equals(200))
            .otherwiseFailWith(TestCompromisedError, "The API is not available, so it can't be tested"),
    )
```

The scenario, or the hook that runs before it, performs the task before the steps that depend on the API.

## Don't use another assertion library

Check with `Ensure`, and no other assertion library alongside it: not Chai's `expect`, Node.js's `assert`, or the
test runner's own `expect`. A check from another library isn't in Serenity/JS's report, doesn't say what was
compared in the activity's own words, and can't be waited on with `Ensure.eventually`.

- **Don't answer a question to compare it in the scenario.** `const total = await actor.answer(BasketTotal())` and
  an `expect(total)…` is a check the report doesn't know about.
- **Don't catch an `AssertionError` or wrap a check in `try`.** A check that fails should fail the scenario. To branch
  on the state of the system, use `Check.whether`, which `serenity-js-screenplay` covers.
- **Where the project's existing scenarios use another library,** leave them as they are, and write the checks you add
  with `Ensure`. Say in your reply that the project mixes the two. When you're asked to refactor those scenarios,
  replace their checks with the Serenity/JS equivalents: `Ensure.that` with an expectation, or `Ensure.eventually`
  where the check waits.
