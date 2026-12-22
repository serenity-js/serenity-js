# Ensure.that and Ensure.eventually

`Ensure` is the interaction that checks an outcome. It comes in two forms, and the difference is whether the outcome
is there when the actor checks it.

## Check what is already there with Ensure.that

`Ensure.that` takes what to check and the expectation it has to meet. The first is an `Answerable`: a value, or a
question the actor answers when the check runs. The actor answers it once, and when the expectation isn't met, the
check fails straight away with an `AssertionError` that says what was expected and what the system gave:

```typescript
import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled, type QuestionAdapter } from '@serenity-js/core'

// your project's actor names, as the skill serenity-js-screenplay describes them
declare enum Role { Shopper = 'Sam, the shopper' }

declare const BasketTotal: () => QuestionAdapter<number>

await actorCalled(Role.Shopper).attemptsTo(
    Ensure.that(BasketTotal(), equals(30)),
)
```

- **Pass the question, not its answer.** `Ensure.that(BasketTotal(), equals(30))` reports "Expected the basket total
  to equal 30", and it answers the question when the check runs. `Ensure.that(await actor.answer(BasketTotal()), …)`
  answers it while the scenario is still being put together, and reports only a value.
- **Most outcomes are already there** when the actor checks them: the body of a response the actor has just
  received, the text on a page that has finished its navigation, a file the previous step wrote. Use `Ensure.that`
  for all of them.
- **A check that fails once fails the scenario.** That's by design: if an outcome that should be there isn't,
  waiting longer only slows the report of a defect.

## Check what arrives later with Ensure.eventually

`Ensure.eventually` takes the same arguments, and keeps answering the question until the expectation is met, or
the time is up. Use it only where the system really delivers the outcome later than the step that causes it, such as:

- a background job that finishes after the request that started it returned
- a message a consumer processes some time after it was published
- a page that updates after a request it sends in the background

```typescript
import { Ensure, equals } from '@serenity-js/assertions'
import { type Interaction, type QuestionAdapter, Task, the } from '@serenity-js/core'

declare const SendShipRequest: () => Interaction
declare const OrderStatus: () => QuestionAdapter<string>

export const ShipOrder = () =>
    Task.where(the`#actor ships the order`,
        SendShipRequest(),
        Ensure.eventually(OrderStatus(), equals('shipped')),
    )
```

- **The task that causes the outcome waits for it,** so that its callers don't have to, as `ShipOrder` does. The
  wait is also the task's check, so `Ensure.eventually` fits; where the task only has to wait, `Wait.until` does,
  as the skill `serenity-js-screenplay` explains. The scenario then checks what the outcome holds with
  `Ensure.that`. A scenario that follows a task that doesn't wait with `Ensure.eventually` makes every caller of
  the task repeat the wait.
- **A scenario uses `Ensure.eventually` for an outcome no task is responsible for,** such as the statement a bank
  sends the customer at the end of the month, which nothing the actor does in the scenario causes. The same goes for
  a task that navigates to another page, which can't know when the destination is ready, as
  `serenity-js-screenplay` explains. An outcome a task caused is waited for in that task.
- **It waits and checks in one step.** Don't write a `Wait.until` followed by an `Ensure.that` of the same
  outcome: `Ensure.eventually` does both, and a failure reports what was expected and what the system gave last.
- **It asks again after 0, 200, 400, 800 milliseconds and so on,** doubling the delay, so a check that's met
  straight away costs nothing.
- **It also retries when finding the answer fails because a list has no such item yet,** with a
  `ListItemNotFoundError`, as `List.of(…).first()` does while the list is empty. Any other error fails the check.
- **Don't use it for an outcome that's already there.** It hides a defect behind a delay, and it makes a failing
  scenario take as long as the timeout before it reports it.
- **Wait for an outcome that only this task produces.** A condition that may already hold before the task starts,
  such as a status the order had before it shipped, lets the wait finish before the change has happened.

## Keep the wait inside the test runner's timeout

`Ensure.eventually` gives up after the `interactionTimeout` of the Serenity/JS configuration, which is 5 seconds by
default. Give it a shorter time with `timeoutAfter`:

```typescript
import { Ensure, equals } from '@serenity-js/assertions'
import { actorCalled, Duration, type QuestionAdapter } from '@serenity-js/core'

declare enum Role { Shopper = 'Sam, the shopper' }

declare const OrderStatus: () => QuestionAdapter<string>

await actorCalled(Role.Shopper).attemptsTo(
    Ensure.eventually(OrderStatus(), equals('shipped'))
        .timeoutAfter(Duration.ofSeconds(2)),
)
```

The test runner's timeout applies to the whole scenario, so it has to leave time for every wait in it and for the
scenario's other activities. When the runner gives up first, its report says it timed out, such as Mocha's
"Timeout of 5000ms exceeded", and not what the check expected and what the system gave. So, before you add a wait:

1. Find the runner's timeout in the project's configuration, such as `timeout` in `.mocharc.yml`, or ask the
   project's scripts how it's run. A wait left at the default 5 seconds can't fit inside a timeout of 5 seconds or
   less.
2. Pick a time the system needs, with some margin, and set it with `timeoutAfter`, so that the waits and the other
   activities of the scenario together stay inside the runner's timeout. The check can take a little longer than the
   time you give it, up to the delay before its last attempt.
3. When no time that fits is long enough, raise the runner's timeout, rather than leaving a wait that can't give up
   first. Say so in your reply.

A scenario with several waits needs the sum of them, and what the other steps take, inside the timeout.
