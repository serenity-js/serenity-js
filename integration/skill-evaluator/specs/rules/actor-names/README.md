---
title: the actors a change introduces are named after the role they play, from an enum or constants
source: '@serenity-js/core/serenity-js-screenplay/SKILL.md#how-the-building-blocks-fit-together'
followsTheProject: project
---

The actors a change introduces are named after the role they play, from an enum or constants, not with a string in
each scenario, so that every scenario that needs a cardholder gets the same one: `actorCalled(Role.Cardholder)`,
not `actorCalled('Alice')`.

**When it applies.** The rule applies to every change that calls `actorCalled`. A change that follows the project
is n/a: in a project whose specs name their actors with strings, an authoring change, such
as one that adds a scenario or a spec, names its actor with a string too, as in `actorCalled('Ada')` next to
the project's `actorCalled('Ada')`. It doesn't move the project's existing specs to a
`Role` enum without being asked, which is `suggested-the-rest`'s to score.
