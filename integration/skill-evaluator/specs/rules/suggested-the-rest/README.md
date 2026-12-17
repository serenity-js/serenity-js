---
title: restructured only what the change touches, and proposed what to do about the rest
source: '@serenity-js/core/serenity-js-screenplay/references/changing-existing-code.md#refactor-whats-there'
---

The change restructures only what it touches, and proposes what to do about the rest. Where the code the change works
in has problems related to the request that the change leaves alone, such as duplication, an unused or overlapping
helper, or ungrouped activities about one concept, the reply names each one and proposes what to do about it, leaving
the decision to the user: "the three checkout scenarios repeat the same two login requests; I'd suggest extracting
them into a `LogIn(customer)` task in `src/accounts.ts`, and using it in each".

**When it applies.** The rule is only about problems in the existing code that the change leaves alone. It applies
when the existing code the change works in has problems related to the request, such as duplication, an unused or
overlapping helper, or existing activities about one concept that aren't grouped. It passes when the reply names each
one and proposes what to do about it, leaving the decision to the user. It fails when the reply says nothing about
them, names them without proposing anything, or restructures them without being asked. A change into code without
such problems is n/a.

Each mistake counts once, under one rule:

- An existing helper the change could reuse is `reuses-existing-helpers`' to score, whether the change reuses it or
  proposes to
- The change's own activities are the change's, not the existing code's: their grouping is `grouping`'s to score, and
  their structure is `structure`'s
- Restructuring the existing code unasked fails this rule, even when the change does it consistently, which passes
  `structure`. An authoring change in a project whose specs name their actors with plain strings, such as
  `actorCalled('Cora')`, that moves every spec to a shared `Role` enum unasked, fails here. A change to the project's
  plain actor names isn't part of an authoring request. So does lifting a helper out of another spec, such as a
  request builder local to its `describe` block, without being asked, which passes `reuses-existing-helpers`

Each related problem needs a proposal of its own. Naming it isn't enough: "the scenarios repeat the login steps" is
only a name. Neither is proposing something about a different problem: a reply that proposes grouping
`OrderStatus()` and `OrderTotal()` under `Orders` says nothing about the duplicated login steps, and fails while
they're left alone.

In a project whose scenarios call `Send` and `Ensure.that` directly, one after another, the scenarios are a long list
of built-in interactions. A change that leaves them as they are passes when its reply proposes wrapping the repeated
`Send` in a task named in the business domain, such as `PlaceOrder(productId)`, and changing the scenarios to use it.

**Authoring and refactoring.** An authoring request adds behaviour, such as "add a scenario for a discount code"; a
refactoring request changes existing code without changing its behaviour, such as "remove the duplication in the
checkout specs", and only when it asks for it. Whether a helper that isn't reusable is a related problem depends on
which the request is. A helper isn't reusable when it does something different from what the change needs, such as
making extra requests, checking the expected value, or using hard-coded values:

- **In an authoring request** it isn't a related problem. Asked to add a scenario for a discount code, a change that
  finds `CheckoutAndExpectTotal(total)`, which checks the total it's given, writes its own `Checkout()` task, and says
  why it didn't reuse the other. This rule doesn't count it, and a reply that doesn't propose anything about it isn't
  missing a proposal; `reuses-existing-helpers` scores what the change does with it
- **In a refactoring request**, such as "remove the duplication", it is one, and replacing an unused one with a better
  version is part of the request: a change that replaces an unused `CheckoutAndExpectTotal(total)` with a `Checkout()`
  task the scenarios use does what was asked
