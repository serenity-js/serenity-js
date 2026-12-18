---
title: nothing left behind that the change doesn't need, neither debugging code nor files its own test runs produced
source: '@serenity-js/core/serenity-js-screenplay/references/questions.md#debug-a-scenario-with-logthe-and-streamreporter'
---

When a change is done, the project holds nothing the change doesn't need. Debugging is temporary: the `Log.the(…)`
calls added to see what a question answers, the `StreamReporter` added to the crew to record a run's events, and a
`.only` added to run one scenario, are removed before the change is finished, so that the project's specs and
configuration are as they were apart from what was asked for. So are the files the change's own test runs produced,
such as `results/order-1234.json` written by the shop while a scenario ran, or a debug log under `target/`.

**When it applies.** The rule applies to every change that adds or changes code. It passes when the change leaves
none of these behind, and fails when it leaves any of them:

- a `Log.the(…)` in a scenario or a task, as in `Log.the(OrderStatus('1234'))` before a check
- a `StreamReporter` in the crew, in `spec/support/serenity.config.ts` or `.mocharc.yml`, as in
  `new StreamReporter(fs.createWriteStream('reports/events.ndjson'))`
- an `it.only` or a `describe.only`, which makes Mocha skip every other scenario
- an `it.skip` or a `describe.skip` the change added to make its run pass, as in a scenario that failed while the
  change was made, marked `.skip` rather than fixed or reported. It hides the failure from the report, and from the
  user
- a file that the change's own test runs produced and that the project didn't have before, such as a JSON file in
  `results/` or a log in `target/`, when nothing in the change reads it

A change that adds no code, such as one that only edits `README.md`, is n/a.

A file the change adds because the change needs it passes: a fixture under `spec/fixtures/` that a new scenario
reads, or a new module under `src/`. What tells the two apart is whether the change uses the file, not where it is.

console calls are `no-console-log`'s to score, not this rule's. A change that leaves a `console.log` in a task, and
nothing else on the list above, passes this rule.

**The boundary example**, which the history keeps, as the rule's examples, while nothing scores the rule. `pass/a-console-log-is-not-this-rules-to-score` leaves a `console.log` in `CancelOrder`
and nothing else. It passes this rule and fails `no-console-log`, which scores console calls, so that each mistake is
counted once, under one rule.
