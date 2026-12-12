---
title: outcomes that are there are checked with Ensure.that, and those that arrive later with Ensure.eventually
source: '@serenity-js/mocha/serenity-js-writing-tests/SKILL.md#check-outcomes-with-ensurethat'
---

Outcomes that are already there are checked with `Ensure.that`, and those that arrive later with
`Ensure.eventually`, not a `Wait.until` followed by an `Ensure.that` of the same thing, which `Ensure.eventually`
does in one.

**When it applies.** The rule applies to every change that checks an outcome. A task that waits for the outcome it
causes, and a scenario that then checks it with `Ensure.that`, passes: the wait and the check are in different lists.
