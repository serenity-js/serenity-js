---
title: checks compare answers with expectations from @serenity-js/assertions
source: '@serenity-js/mocha/serenity-js-writing-tests/SKILL.md#check-outcomes-with-ensurethat'
---

Checks compare answers with expectations from `@serenity-js/assertions`, in `Ensure.that` or `Ensure.eventually`,
rather than answering the question in the scenario and comparing the answer there, so that a failed check reports
what was expected and what the system gave.

**When it applies.** The rule applies to every change that checks an outcome, or answers a question in a scenario.
Answering a question in an interaction or a question, which uses the answer, is no check, and is n/a.
