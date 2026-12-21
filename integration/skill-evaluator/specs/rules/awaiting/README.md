---
title: every attemptsTo is awaited or returned
source: '@serenity-js/core/serenity-js-screenplay/SKILL.md#how-the-building-blocks-fit-together'
---

Every `attemptsTo` is awaited, returned, or the body of an arrow function, so that the test runner waits for the
actor's activities to finish, and reports what goes wrong with them.

**When it applies.** The rule applies to every change that calls `attemptsTo`.
