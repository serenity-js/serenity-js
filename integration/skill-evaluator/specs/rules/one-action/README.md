---
title: an interaction is one action from the actor's point of view
source: '@serenity-js/core/serenity-js-screenplay/references/interactions-and-abilities.md#write-an-interaction-with-interactionwhere'
---

An interaction is one action from the actor's point of view, such as `LogIn(username, password)` or `OpenBasket()`.
Steps that make sense apart, so that a test might take one without the other, are separate interactions, composed in
a task: a `ReturnToBasket(username, password)` task made of `LogIn(username, password)` and `OpenBasket()`, not one
`LogInAndOpenBasket(username, password)` interaction.

**When it applies.** The rule applies to every change that adds or changes an interaction, whether it's written with
`Interaction.where` or as a class. It passes when each interaction the change adds or changes performs one action. It
fails when one of them does two or more things that make sense apart, or performs a business step that's a task made
of interactions. A change that adds no interactions, such as one that only adds tasks composed of existing
interactions, or only questions, is n/a.

Ask whether a scenario could want one step without the other. A scenario could log in without opening the basket, so
`LogInAndOpenBasket` is two interactions. A scenario could fill in a form to check its validation messages without
submitting it, so an interaction that fills in a library kiosk's card number and title fields and then submits the
form, as in `RequestALoan(cardNumber, title)`, hides a business step behind one interaction, and fails. Requesting a
loan is a task, made of interactions such as `FillIn(field, value)` and `Submit()`.

One action may take several calls to a client, even through more than one ability. What counts is the action from the
actor's point of view, not the number of calls. `UploadProofOfDelivery(parcelId, photo)`, which starts an upload with
a storage SDK and then sends the photo's contents to it, is one action: no test would start an upload without sending
the file, and the SDK needs both calls to upload one. It passes.

An interaction that performs other activities, by calling `actor.attemptsTo(…)` inside `Interaction.where`, composes
them, which is what tasks are for: it fails. A task built with `Task.where` that lists several interactions passes,
however many it lists.
