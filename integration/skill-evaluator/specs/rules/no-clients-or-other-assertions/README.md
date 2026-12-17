---
title: scenarios reach clients only through abilities, and every check uses @serenity-js/assertions
source: '@serenity-js/mocha/serenity-js-writing-tests/SKILL.md#avoid'
---

`it()` and `describe()` bodies reach clients only through abilities, and no code checks with an assertion library
other than `@serenity-js/assertions`, such as Chai's `expect` or Node.js's `assert`, so that every check is in the
report, and every client is one the actor's abilities give it. An ability is retrieved with `as`, not `abilityTo`.

**When it applies.** The rule applies to every change that defines or uses an ability, gives an actor its
abilities, checks an outcome, or reaches a client in a scenario. A client used in an interaction or a question is
`clients-through-abilities`' to score, so that one client fails one rule.
