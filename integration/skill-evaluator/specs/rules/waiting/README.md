---
title: waits use Wait.until, never setTimeout or a fixed pause such as Wait.for
source: '@serenity-js/core/serenity-js-screenplay/references/tasks.md#make-a-task-wait-for-its-own-outcome'
---

Waits use `Wait.until`, never `setTimeout` or a fixed pause such as `Wait.for`, so that a scenario waits as long as
the system needs, and no longer, and a wait that gives up says what it was waiting for.

**When it applies.** The rule applies to every change that waits, in a scenario, a task, an interaction or a
question. An ability, or the system under test, may use `setTimeout` for its own reasons, such as a service that
finishes its work in the background: that isn't the test waiting.
