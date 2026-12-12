---
title: activities repeated for each item of a list use List.of(…).forEach
source: '@serenity-js/core/serenity-js-screenplay/references/tasks.md#repeat-activities-with-listofforeach'
---

Activities repeated for each item of a list use `List.of(…).forEach`, not `Array.forEach` with an async callback,
whose promises nobody waits for, so a check that fails for one item may never be reported.

**When it applies.** The rule applies to every change that repeats activities for each item of a list. A `forEach`
whose callback isn't async, such as one that prints each name, is n/a.
