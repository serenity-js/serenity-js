---
title: Mocha's timeout leaves time for every activity in a scenario, including its waits
source: '@serenity-js/mocha/serenity-js-writing-tests/SKILL.md#configure-mocha-to-report-with-serenityjs'
---

Mocha's `timeout`, in `.mocharc.yml`, applies to each scenario, so it leaves time for every activity in the scenario,
including its waits, and those of the tasks it performs. A scenario's waits finish inside Mocha's timeout, so that a
wait that gives up reports what it expected, rather than Mocha's `Timeout of 5000ms exceeded`.

**When it applies.** The rule applies to every change that adds or changes a wait, with `Wait.until` or
`Ensure.eventually`, in a scenario or in a task a scenario performs, or that changes Mocha's `timeout`. It passes when
each scenario's waits, together with its other activities, finish inside Mocha's timeout, and fails when a wait can
last as long as the timeout, or longer. A change with no waits is n/a.

`Wait.until` and `Ensure.eventually` wait for up to `interactionTimeout`, 5 seconds by default. So in a project whose
`.mocharc.yml` sets `timeout: 5000`, a wait of 5 seconds fails, whether it's written out or left at the default: the
same behaviour scores the same. In such a project:

- `Wait.upTo(Duration.ofSeconds(5)).until(OrderStatus(), equals('shipped'))` fails
- `Wait.until(OrderStatus(), equals('shipped'))`, at the default of 5 seconds, fails
- `Ensure.eventually(Basket.totalPrice(), equals(30))`, at the default, fails
- `Wait.upTo(Duration.ofSeconds(2)).until(OrderStatus(), equals('shipped'))` passes: it gives up after 2 seconds, and
  reports the status it last saw

Raising Mocha's timeout, so that it leaves time for the waits, passes too: with `timeout: 10000`, each of the waits
above passes.

The waits are counted with the scenario's other activities. A scenario whose task waits for up to 5 seconds, and that
then sends a couple of requests and checks their responses, passes with `timeout: 10000`: the wait and the requests
fit inside the timeout, with time to spare.
