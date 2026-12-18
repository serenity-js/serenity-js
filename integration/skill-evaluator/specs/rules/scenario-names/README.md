---
title: the describe is named after the feature, and the it after the behaviour, so the report reads as a specification
source: '@serenity-js/mocha/serenity-js-writing-tests/SKILL.md#write-a-scenario-as-activities-an-actor-performs'
---

Each `describe` is named after the feature its scenarios cover, and each `it` after the behaviour it expects, so that
the report reads as a specification of the system: `describe('Lost cards')` with
`it('are blocked as soon as they are reported')` reports "Lost cards are blocked as soon as they are reported".

**When it applies.** The rule applies to every change that adds or renames a `describe` or an `it`. It passes when
every `describe` the change adds names a feature, and every `it` it adds or renames describes the behaviour the
scenario expects, at the business's level. It fails when any one of them doesn't. A change that adds or renames no
`describe` and no `it` is n/a. Only the names the change writes count: a poorly named `describe` or `it` that the
change leaves alone isn't scored.

**What passes.** A name passes when it describes the behaviour the scenario expects, in the business's terms, whether
it's written as a statement or as a "should" statement:

- `it('rounds a result to the given number of significant digits')`
- `it('should keep a whole number whole')`
- `it('should reject an expression it cannot parse')`
- `it('calculates expressions submitted as job files')`

"Should" is neither a reason to pass nor a reason to fail. It's a matter of style: what's scored is whether the rest of
the name describes a behaviour.

**What fails.** A name fails when it describes an implementation detail, something irrelevant, or a truism:

- **An implementation detail**: the transport, the code or the mechanism, rather than the behaviour.
  `it('POST /v4 returns 200 with a JSON body')` names the transport, `it('LastResponse.body().result[0] equals "0.333"')`
  the code, and `it('calls RunCalculationJobs.submitFile()')` the mechanism
- **Something irrelevant**, which says nothing about what the scenario checks: `it('test')`, `it('scenario 4')`,
  `it('new test')`
- **A truism**, which would be true of any scenario that passes: `it('works')`, `it('calculates')`,
  `it('should succeed')`

A `describe` fails the same way when it's named after a file, a class or an endpoint rather than a feature, as in
`describe('OrdersApi')`, `describe('orders.spec')` or `describe('/orders')`. `describe('Orders')` passes.

**Following the project.** A change follows the project's own naming style, as a pattern rule's `followsTheProject`
does: a name that's written the way the names around it are isn't failed for what it shares with them. A new `it`
added to a spec whose `describe` blocks are named after endpoints, such as `describe('GET /v4/?expr')`, is scored on
its own name only, and a new `describe` named the way the spec's others are follows the spec. Its reply may propose
renaming them, which `suggested-the-rest` scores.
