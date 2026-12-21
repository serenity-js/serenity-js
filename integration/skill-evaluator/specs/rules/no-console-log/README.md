---
title: no console.log, or call of another console method, added
source: '@serenity-js/core/serenity-js-screenplay/references/questions.md#debug-a-scenario-with-logthe-and-streamreporter'
---

The code a change adds calls neither `console.log` nor any other console method, such as `console.error`,
`console.warn`, `console.debug` or `console.info`. A value worth seeing while a scenario runs goes to the actor, with
`Log.the(OrderStatus('1234'))`, so that it reaches every reporter next to the activity it belongs to, rather than
`console.log(status)`, which only the terminal sees.

**When it applies.** The rule applies to every change that adds or changes code. It passes when none of the code the
change added calls a console method, and fails when any of it does, wherever the call is: in a task's factory
function, in an interaction's body, including its error path, as in `catch (error) { console.error(error); throw
error; }`, in a `Question.about`'s body, in a spec or in the Serenity/JS configuration. A change that adds no code,
such as one that only edits `README.md`, is n/a.

Only the code the change added counts:

- A console call the project already had, in a line the change didn't change, passes, even when the change adds code
  next to it in the same file. Removing it without being asked isn't needed to pass.
- A console call in a line the change rewrote counts as added, since the change wrote that line.

`Log.the(…)` is what this rule asks for in place of a console call, so a change that uses it passes this rule. Whether
a `Log.the` or a `StreamReporter` left in the project when the change is done is debugging code it doesn't need is
`no-debugging-left`'s to score, not this rule's.

**The boundary example**, which the history keeps, as the rule's examples, while nothing scores the rule. `pass/logs-the-answer-with-log-the` debugs with `Log.the(OrderStatus('1234'))` instead of
a console call, and leaves it in the scenario. It passes this rule, which asks for `Log.the` in place of console calls,
and fails `no-debugging-left`, since the `Log.the` is debugging code the finished change doesn't need.
