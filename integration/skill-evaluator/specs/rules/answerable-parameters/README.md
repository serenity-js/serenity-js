---
title: every parameter of a task, an interaction, a question or an interaction object's constructor is Answerable<T>
source: '@serenity-js/core/serenity-js-screenplay/references/tasks.md#accept-answerable-parameters'
---

Every parameter of a task, an interaction or a question, and of the constructor of an interaction object, is
`Answerable<T>`, so that a caller can pass a question as easily as a static value:
`ApplyDiscountCode(code: Answerable<string>)`, not `ApplyDiscountCode(code: string)`, so that a scenario can pass
`'SPRING10'` or `notes<{ code: string }>().get('code')`. An `Answerable` placed in an array or an object literal that's
passed on as data fails, unless it's wrapped in `Question.fromObject` or `Question.fromArray`, or answered inside a
`Question.about`.

**When it applies.** The rule applies to every change that adds or changes a task, an interaction, a question, a method
of an interaction object that returns one, or an interaction object's constructor, with parameters. It passes when
every such parameter is `Answerable<T>`, and every `Answerable` reaches the client answered. It fails when a parameter
is a plain type, such as `code: string`, or when an `Answerable` is put in an array or an object literal that's passed
on as data. A change whose activities and questions take no parameters is n/a.

An `Answerable` in an array or an object literal fails even when every parameter's type is right:

```typescript
export const PlaceOrder = (productId: Answerable<string>, quantity: Answerable<number>) =>
    Task.where(the`#actor orders ${ quantity } of ${ productId }`,
        Send.a(PostRequest.to('/orders').with({ items: [ { productId, quantity } ] })),
    )
```

`actor.answer()` answers only a question or a promise at the top level, so the `Answerable`s inside the literal reach
the request unanswered: a caller who passes `notes().get('productId')` sends the question itself, not the product it
noted. The change's own tests don't catch it. `.with()` takes `Answerable<any>`, so the code compiles, and scenarios
that pass static values, as in `PlaceOrder('blue-mug', 2)`, need no answering, so they pass.

Three forms pass:

- **`Question.fromObject`**, which answers every property, nested arrays and objects included:
  `.with(Question.fromObject({ items: [ { productId, quantity } ] }))`
- **`Question.fromArray`**, for a list: `Question.fromArray([ firstProduct, secondProduct ])`
- **A `Question.about` that answers each parameter**, with `await actor.answer(…)`, into a constant of its own, before
  building the data: `const id = await actor.answer(productId)` and `const count = await actor.answer(quantity)`,
  then `return { items: [ { productId: id, quantity: count } ] }`

The rule covers interaction objects too. A class such as `Basket`, whose methods return the tasks and questions about
a basket, takes `Answerable` parameters in its constructor, so that a scenario can create it from a value the actor
noted, as in `new Basket(notes<{ basketId: string }>().get('basketId'))`. Its methods answer them where
they use them. `constructor(private readonly basketId: string)` fails, as a plain parameter of a task would.
