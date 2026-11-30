---
name: serenity-js-screenplay
description: "Writing Screenplay Pattern tasks, interactions, abilities and questions with Serenity/JS: which building block to use, naming actors, composing activities with Task.where, repeating them with List.of().forEach, waiting with Wait.until, interactions with Interaction.where, abilities retrieved with Ability.as, questions with Question.about, naming them and grouping them by concept, debugging a scenario with Log.the and StreamReporter, and changing existing code: reusing the tasks, questions and interactions a project already has, following its structure, and refactoring it. Use when adding or changing a task, an interaction, an ability or a question, a test step that does more than one thing, when changing, adding to or refactoring a project's existing tests, tasks, questions or interactions, such as making an existing task wait, or when a test needs information about the system under test."
---

# Writing Screenplay tasks, interactions, abilities and questions

Serenity/JS tests are written with the Screenplay Pattern. An actor uses **abilities** to perform **interactions**
and to answer **questions**, and **tasks** compose interactions and other tasks into goals of the business domain.

## Before you change any code

These rules apply to every change:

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

## Read the file for what you're doing

**Before writing or changing a task**, for a goal of the business domain or a step that does several things, read
[tasks.md](references/tasks.md):

- Write a task as a function that returns `Task.where`
- Describe it with `the`
- Accept `Answerable` parameters
- Repeat activities with `List.of(…).forEach`
- Leave a task pending until you can implement it
- Make a task wait for its own outcome
- Make a task check that it did what it should
- Avoid

**Before writing or changing an interaction**, which does one thing with the system under test, **or an ability**,
for an interface that no Serenity/JS integration covers, read
[interactions-and-abilities.md](references/interactions-and-abilities.md):

- Check whether you need a new ability
- Wrap the client in an ability
- Retrieve it with `as`
- Write an interaction with `Interaction.where`
- Initialise and discard the resources the ability uses
- Make implementations interchangeable
- Avoid

**Before writing or changing a question**, to check the system under test or to wait for it, or to debug a
scenario by what it answers, read [questions.md](references/questions.md):

- Write a question with `Question.about`
- Transform answers instead of writing new questions
- Ask about part of something with `.of()`
- Define an expectation for a comparison that's missing
- Debug a scenario with `Log.the` and `StreamReporter`
- Avoid

**Before changing or adding to existing code: tests, tasks, questions or interactions the project already has**,
read [changing-existing-code.md](references/changing-existing-code.md), as well as the file for the building block:

- Reuse what the project already has
- Grow the structure as the project needs it
- Refactor what's there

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
