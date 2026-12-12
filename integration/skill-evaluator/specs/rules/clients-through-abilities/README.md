---
title: interactions and questions reach the system through an ability retrieved with Ability.as(actor)
source: '@serenity-js/core/serenity-js-screenplay/references/interactions-and-abilities.md#retrieve-it-with-as'
---

Interactions and questions reach the system through an ability retrieved with `Ability.as(actor)`, as in
`MakePhoneCalls.as(actor).dial(number)`, never through `fs`, `fetch`, `axios`, `http` or `https` directly, so that
the actor's abilities say what it can do, and a test can give it another implementation.

**When it applies.** The rule applies to every interaction and question the change adds that reaches the system.
An ability that wraps a client, which is where clients belong, is n/a, and so is a client used outside interactions
and questions, which `no-clients-or-other-assertions` scores.
