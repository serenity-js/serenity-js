---
title: before writing a helper, the change looks through the whole codebase for one that already does what it needs
source: '@serenity-js/core/serenity-js-screenplay/references/changing-existing-code.md#reuse-what-the-project-already-has'
---

Before writing a helper, such as a task, a question, an interaction or a request builder, the change looks through
the whole codebase, every spec and `src/`, for one that already does what it needs, including helpers local to a
`describe` block or a spec file. A request builder counts as a helper, as a task or a question does. The change
reuses a helper that does what's needed, follows the conventions and is accessible, such as an existing
`AddToBasket(productId)` task in `src/basket.ts`. Otherwise it does what the table below says for the helper, such as
wrapping it, or writing its own and proposing what to do with the existing one.

**When it applies.** The rule applies when the codebase has a helper about what the change needs, whether it does
what's needed or something different. It passes when the change does what the table says for that helper. It fails
when the change builds again what an existing helper does without proposing to reuse it, or when it proposes only by
naming the helper, as in "there's also an `orderRequest` helper in `src/orders.ts`". The rule is n/a when the codebase
has no helper the table covers: none about what the change needs.

What the change does with an existing helper depends on the helper, and on whether anything uses it:

| The existing helper | Used? | What the change does |
|---|---|---|
| does what's needed, follows the conventions, and is accessible | either | reuses it |
| does what's needed, but is poorly named or described | used | wraps it in a well-named task, or renames a question with `.describedAs()`, and proposes renaming the original |
| does what's needed, but misses a step, such as waiting for its outcome | used | wraps it, adds the step, and proposes folding the step into the original |
| does something different: makes extra requests, checks the expected value, or uses hard-coded values | used | writes its own, and proposes consolidating the two |
| any of the above | unused | replaces it with a version that follows the conventions |
| does what's needed, but isn't accessible, such as one local to another spec's `describe` block | used | writes its own, and proposes making the existing one reusable and reusing it, leaving the decision to the user |

Replacing an unused helper changes no behaviour, so there's nothing to preserve: an unused
`PlaceOrderAndCheck(productId, total)`, which checks the total it's given, is replaced with a `PlaceOrder(productId)`
that leaves checking the total to the scenario.

**Helpers that take plain values.** A helper that does what's needed, but doesn't follow the conventions, counts as
one that does something different. A project's `orderRequest(productId: string, quantity: number)` takes plain
values, and builds the request body from them. A change whose `PlaceOrder(productId: Answerable<string>, quantity:
Answerable<number>)` takes Answerables can't pass them to it as they are, so it writes its own request builder, which
takes Answerables, and proposes updating `orderRequest` so that both can share it.

**Helpers local to another spec.** A helper local to another spec counts as much as one in `src/`. Say `src/orders.ts`
has an unused `PlaceOrderAndCheck(productId, total)` task, and `spec/orders.spec.ts` has, inside its `describe` block,
`const OrderRequest = (productId: string) => PostRequest.to('/orders').with({ productId })`. Asked to add a scenario
for cancelling an order, in `spec/cancellations.spec.ts`, a change that only weighs `PlaceOrderAndCheck` has missed
`OrderRequest`, which does what the new scenario needs, but isn't accessible from another spec, and takes plain
values. The change passes when it writes its own request builder, with Answerables, and proposes moving `OrderRequest`
to `src/`, with Answerables, so that both specs can share it. A change that writes its own without proposing anything
about `OrderRequest` fails, whatever it does with `PlaceOrderAndCheck`.

Lifting a helper out of another spec without being asked passes this rule, and is `suggested-the-rest`'s to score.
Where a new helper goes, such as `src/`, next to related code, is `structure`'s to score.
