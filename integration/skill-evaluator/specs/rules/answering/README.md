---
title: interactions and questions answer each Answerable into a constant, with await actor.answer()
source: '@serenity-js/core/serenity-js-screenplay/references/questions.md#transform-answers-instead-of-writing-new-questions'
---

Interactions and questions answer each `Answerable` into a constant, with `await actor.answer()`, rather than
inline or in a chain of `then` calls, so that each answer has a name, and the code reads in the order it runs:
`const number = await actor.answer(phoneNumber)`, then `await MakePhoneCalls.as(actor).dial(number)`.

**When it applies.** The rule applies to every interaction and question the change adds that answers something.
One that answers nothing, such as a question that asks an ability for its status, is n/a.
