---
name: serenity-js-screenplay
description: "Writing Screenplay Pattern tasks, interactions, abilities and questions with Serenity/JS: which building block to use, naming actors, composing activities with Task.where, repeating them with List.of().forEach, waiting with Wait.until, interactions with Interaction.where, abilities retrieved with Ability.as, questions with Question.about, naming them and grouping them by concept, debugging a scenario with Log.the and StreamReporter, and changing existing code: reusing the tasks, questions and interactions a project already has, following its structure, and refactoring it. Use when adding or changing a task, an interaction, an ability or a question, a test step that does more than one thing, when changing, adding to or refactoring a project's existing tests, tasks, questions or interactions, such as making an existing task wait, or when a test needs information about the system under test."
---

# Writing Screenplay tasks, interactions, abilities and questions

Serenity/JS tests are written with the Screenplay Pattern. An actor uses **abilities** to perform **interactions**
and to answer **questions**, and **tasks** compose interactions and other tasks into goals of the business domain.

## Read the files for your change before you start

The detail is in the files below: before you write or change any code, read each file your change needs. Most changes
need more than one.

- **Before changing a scenario or adding one**, such as fixing it, adding a step or a check to it, removing
  duplication across scenarios, or adding one to a new spec or an existing one, read
  [changing-existing-code.md](references/changing-existing-code.md), [tasks.md](references/tasks.md) and
  [questions.md](references/questions.md): a scenario's steps are tasks, and what it checks, or waits for, is a
  question
- **Before changing or adding to the tasks, questions or interactions the project already has**, such as renaming a
  concept, read [changing-existing-code.md](references/changing-existing-code.md), and the file below for each
  building block your change writes or changes
- **Before writing or changing a task**, for a goal of the business domain, a step that does several things, or a
  step that waits for the system, read [tasks.md](references/tasks.md)
- **Before writing or changing a question**, for what a scenario checks with `Ensure`, or waits for with
  `Wait.until`, or what a task reads from the system, read [questions.md](references/questions.md)
- **Before writing or changing an interaction**, which does one thing with the system under test, **or an ability**,
  for an interface that no Serenity/JS integration covers, read
  [interactions-and-abilities.md](references/interactions-and-abilities.md)

What each file covers:

- [changing-existing-code.md](references/changing-existing-code.md): reuse what the project already has, grow the
  structure as the project needs it, and refactor what's there
- [tasks.md](references/tasks.md): write a task with `Task.where`, describe it with `the`, accept `Answerable`
  parameters, repeat activities with `List.of(…).forEach`, leave a task pending, make a task wait for its own
  outcome, and check that it did what it should
- [questions.md](references/questions.md): write a question with `Question.about`, transform answers, ask about part
  of something with `.of()`, define a missing expectation, and debug a scenario with `Log.the` and `StreamReporter`
- [interactions-and-abilities.md](references/interactions-and-abilities.md): check whether you need a new ability,
  wrap the client in one, retrieve it with `as`, write an interaction with `Interaction.where`, initialise and discard
  its resources, and make implementations interchangeable

## Rules for every change

These rules apply to every change, and the files above explain each:

- Add behaviour without changing existing code, unless the request asks for it, as
  [changing-existing-code.md](references/changing-existing-code.md#reuse-what-the-project-already-has) explains
- Look for an existing task, question, interaction or request builder before writing one, and reuse it, wrap it or
  propose changing it, as
  [changing-existing-code.md](references/changing-existing-code.md#reuse-what-the-project-already-has) says
- Group the tasks and questions about one concept under an object named with its noun, once there are two or more, as
  [questions.md](references/questions.md#write-a-question-with-questionabout) explains
- Where the project does it differently, follow the project, and suggest the better design in your reply, as
  [changing-existing-code.md](references/changing-existing-code.md#grow-the-structure-as-the-project-needs-it) explains
- Name tasks after goals of the business domain, and give them `Answerable` parameters, as
  [tasks.md](references/tasks.md#write-a-task-as-a-function-that-returns-taskwhere) explains

## How the building blocks fit together

```typescript
import { Ability, actorCalled, Answerable, Interaction, Question, Task, the } from '@serenity-js/core'

// an ability wraps the client of one of the system's interfaces, here a phone
declare class MakePhoneCalls extends Ability {
    static using(phone: unknown): MakePhoneCalls
    dial(phoneNumber: string): Promise<void>
    connectedNumber(): Promise<string>
}
declare const phone: unknown

// an interaction does one thing with the system, and a question finds out about it, both using the ability
const Dial = (phoneNumber: Answerable<string>) =>
    Interaction.where(the`#actor dials ${ phoneNumber }`, async actor =>
        MakePhoneCalls.as(actor).dial(await actor.answer(phoneNumber)))

const ConnectedNumber = () =>
    Question.about('the connected number', actor => MakePhoneCalls.as(actor).connectedNumber())

// a task composes interactions and other tasks into a goal of the business domain
const CallBank = () => Task.where(the`#actor calls the bank`, Dial('0800 123 456'))

// an actor, named after the role it plays, performs them
enum Role { Cardholder = 'Alice, the cardholder' }

await actorCalled(Role.Cardholder).whoCan(MakePhoneCalls.using(phone))
    .attemptsTo(CallBank())     // reported as: Alice, the cardholder calls the bank
```

`actorCalled` returns the actor with the name you give it. Always `await` what `attemptsTo` returns: it settles once
the actor has performed every activity, or one of them has failed. Name actors after the role they play, and keep
the names in an enum or constants, as `Role` does: its keys are the roles, and its values the personas who play
them, so that every scenario calls the same actor the same way, and the report says who did what.

Most projects get their abilities, and many interactions and questions, from the Serenity/JS integrations, such as
`BrowseTheWeb` and `Click` from `@serenity-js/web`. The other files of this skill use `Dial` and `Press` from
[interactions-and-abilities.md](references/interactions-and-abilities.md), and `ConnectedNumber` from
[questions.md](references/questions.md).
