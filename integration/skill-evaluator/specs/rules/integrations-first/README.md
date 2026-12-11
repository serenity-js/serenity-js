---
title: uses the integration a Serenity/JS module the project already depended on provides
source: '@serenity-js/core/serenity-js-screenplay/references/interactions-and-abilities.md#check-whether-you-need-a-new-ability'
---

A change uses the integration that a Serenity/JS module the project already depended on provides, such as
`@serenity-js/rest` for HTTP calls or `@serenity-js/web` for browser interactions, rather than writing its own
interaction, question or ability for what that integration covers. In a project with `@serenity-js/rest`, a discount
code is applied with `Send.a(PostRequest.to('/basket/discounts').with(…))`, and the answer read with
`LastResponse.body()`, not through a `CallShopApi` ability that wraps `fetch` or `axios`.

**When it applies.** The rule applies when the change does something that a Serenity/JS module the project depended on
before the change provides an integration for, such as HTTP calls through `@serenity-js/rest`, or browser interactions
through `@serenity-js/web`. It passes when the change uses that integration, and fails when it writes its own
interaction, question or ability for it. A change with nothing such a module covers, such as one that only reads or
writes files, is n/a.

- **The module must be one the project depended on before the change**, in its `package.json`. A change that writes
  its own HTTP ability in a project without `@serenity-js/rest` is n/a: adding a dependency is a decision for the
  user, not something this rule asks for
- **Core's building blocks aren't integrations.** `Wait`, `Ensure`, `Task`, `Interaction` and `Question` from
  `@serenity-js/core` are what every activity is built from; using or not using them isn't scored here
- **Each part of a change is scored for itself.** A change that adds an ability for file access, which no
  integration covers, next to `Send` and `LastResponse` for its HTTP calls, passes: the file ability is n/a, and the
  HTTP part uses `@serenity-js/rest`
- **Going around the integration fails too.** In a project with `@serenity-js/web`, a question that reads a page
  element through the raw driver, as in WebdriverIO's `browser.$('.basket-total').getText()`, writes its own
  question for what `Text.of(PageElement.located(By.css('.basket-total')))` covers, and fails
