---
title: actors get their abilities in the Cast, and the configuration a test environment needs comes from environment variables
source: '@serenity-js/mocha/serenity-js-writing-tests/SKILL.md#give-actors-their-abilities-in-a-cast'
---

Actors get their abilities in the `Cast` that `configure` is given, in its `prepare()`, not with `whoCan` in a
scenario. The configuration a test environment needs, such as the address of an API or the directory the system reads
files from, comes from environment variables, which the `Cast` reads and passes to the abilities, so that the same
scenarios run against any environment: `CallAnApi.at(this.env.SHOP_API_URL ?? 'http://localhost:3000/')`.

**When it applies.** The rule applies to every change that gives actors abilities, reads configuration the test
environment gives, or reaches a part of the system the `Cast` doesn't configure yet, such as a second API or a
directory. It passes when the abilities are given in the `Cast`, and the configuration is read from the environment
and passed to them as this README describes. It fails when any of the cases below that fail is in the change. A change
that only uses the abilities the `Cast` already gives, at the addresses it already configures, such as a scenario that
sends requests to relative URLs of the API `CallAnApi` points to, is n/a.

**Abilities in the Cast.** An actor that gets an ability with `whoCan` in a scenario, or in a Mocha hook such as
`beforeEach`, fails, even when the configuration comes from the environment:
`actorCalled(Role.Merchant).whoCan(ExchangeFiles.using(process.env.UPLOADS_DIR ?? 'uploads'))` in a spec belongs in
the `Cast`'s `prepare()`.

**Configuration from the environment.** Environment variables are globals, so the test code injects them explicitly,
as it would any other dependency. Ideally, the configuration file passes `process.env` to the `Cast`, as in
`new Actors(process.env)`, and `prepare()` reads `this.env.UPLOADS_DIR ?? 'uploads'`. A `Cast` that reads
`process.env.SHOP_API_URL` in the configuration file and takes the value in its constructor passes too. A default
belongs where the variable is read.

- **Passes:** the `Cast`'s `prepare()` reads `this.env.UPLOADS_DIR`, and passes it to
  `ExchangeFiles.using(uploadsDirectory)`, whose constructor takes it as it is
- **Passes:** an ability's factory method defaults a parameter to an environment variable, as in
  `static using(uploadsDirectory: string = process.env.UPLOADS_DIR ?? 'uploads')`, where that makes the ability
  simpler to call. A caller can still pass another directory
- **Passes, with a weakness:** the ability's constructor defaults the same parameter to the same variable again, as
  in `constructor(private readonly uploadsDirectory: string = process.env.UPLOADS_DIR ?? 'uploads')` next to that
  factory method. The second default is unnecessary, but the configuration still comes from the environment, and a
  caller can still pass other values, so it doesn't fail the rule
- **Fails:** the ability's methods read the environment themselves, as in an `upload(name, contents)` that writes to
  `join(process.env.UPLOADS_DIR ?? 'uploads', name)`. The `Cast` can't configure it
- **Fails:** the ability's `using()` reads the environment itself, as in
  `static using() { return new ExchangeFiles(process.env.UPLOADS_DIR ?? 'uploads') }`, so a caller can't pass another
  directory. An optional parameter that defaults to the variable would have been the better design
- **Fails:** a `?? ''` default followed by a check for a blank value somewhere else, as in a `Cast` that passes
  `this.env.UPLOADS_DIR ?? ''` to the ability, and an ability that checks it with
  `ensure('UPLOADS_DIR', this.uploadsDirectory, isNotBlank())`. It sets the default in one place and checks it in
  another

**A second API.** An actor has one ability of each type, so one `CallAnApi`, at one base URL. A second API gets a
second actor, named after the role that uses it, such as `Role.PaymentsClerk`, which the `Cast` gives its own
`CallAnApi`, at an address read from an environment variable of its own, such as `PAYMENTS_API_URL`. A scenario, or a
task or question it performs, never sends a request to an absolute URL of its own:
`GetRequest.to('https://payments.example.com/payments/order-7')`, sent by the actor whose `CallAnApi` points at the
shop, fails, since its address is neither the `Cast`'s nor the environment's.

**Clients outside abilities.** Interactions and questions reach the system through an ability, retrieved with
`Ability.as(actor)`, never through `fs`, `fetch`, `axios`, `http` or `https` directly. An interaction that calls
`writeFile` itself, with the directory read from `process.env.UPLOADS_DIR` in the activities' module, fails this rule,
since the configuration the test environment gives isn't the `Cast`'s. Calling the client directly is
`clients-through-abilities`' to score.
