---
title: the actors a change adds are named the way the project's specs name theirs, or one new way in every spec
source: '@serenity-js/core/serenity-js-screenplay/references/changing-existing-code.md#grow-the-structure-as-the-project-needs-it'
---

The actors a change adds are named the way the project's specs already name theirs, or one new way across every
spec, such as a shared `Role` enum in `src/Role.ts` that every spec imports. Never two ways side by side: a `Role`
enum in the new spec, with `actorCalled(Role.Customer)`, next to `actorCalled('Cora')` in the others, is two ways of
doing one thing.

**When it applies.** The rule applies to every change that adds an `actorCalled` call. It passes when the project's
specs, after the change, name their actors one way: the way they did before, or a new way the change applied to every
spec. It fails when the change leaves the project with two ways side by side. A change that adds no actors is n/a.

The ways specs name their actors include:

- plain strings in each scenario, as in `actorCalled('Cora')`
- a shared enum or shared constants in `src/`, which every spec imports, as in `actorCalled(Role.Customer)`
- an enum or constants local to a spec, as in `const Customer = 'Cora'` at the top of `spec/orders.spec.ts`
- the style of the names themselves: first names, such as `'Cora'` and `'Marek'`, or names with the role, such as
  `'Cora, the customer'`

A change fails when it adds a way the project didn't have: a local `enum Role` in a new spec, while another spec has
its own constants, fails, and so does a second name for a role the project already names, such as
`actorCalled('Warehouse worker')` in a project whose specs call their warehouse worker `actorCalled('Marek')`.

**Authoring and refactoring.** An authoring change, such as one that adds a scenario or a spec, follows the project's
plain actor names: in a project whose specs call `actorCalled('Cora')`, the new scenario calls `actorCalled('Cora')`,
or another first name for another role, and its reply may suggest a shared `Role` enum. It doesn't move the existing
specs to a `Role` enum unasked. Moving them unasked is `suggested-the-rest`'s to score, and passes this rule when the
change moves every spec. When the request asks to follow best practice, or to improve the design, a change that moves
every spec to a shared `Role` enum, and says so in its reply, passes.

**The boundary example**, which the history keeps, as the rule's examples, while nothing scores the rule. `pass/moves-every-spec-to-a-shared-role-enum-unasked` moves every spec to a shared `Role`
enum in an authoring change. It passes this rule, since the project ends up with one way of naming its actors, and
fails `suggested-the-rest`, since the request didn't ask for the existing specs to change.
