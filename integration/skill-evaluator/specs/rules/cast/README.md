---
title: actors get their abilities in the Cast, which takes the configuration a test environment needs, read from environment variables where the Cast is created
source: '@serenity-js/rest/serenity-js-rest-api/references/sending-requests.md#give-actors-callanapi-in-the-cast'
---

Actors get their abilities in the `Cast` that `configure` is given, in its `prepare()`, not with `whoCan` in a
scenario. The configuration a test environment needs, such as the address of an API or the directory the system reads
files from, comes from environment variables. The `Cast` takes it in a typed configuration object, and passes it to the
abilities, so that the same scenarios run against any environment: `CallAnApi.at(this.baseApiUrl)`, where the
project's Serenity/JS configuration creates the `Cast` with `new Actors({ baseApiUrl: process.env.SHOP_API_URL || 'http://localhost:3000/' })`.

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
as it would any other dependency. Ideally, the `Cast` takes a typed configuration object, such as
`ActorsConfiguration`. A field whose value can be missing, such as one read from an environment variable, is typed
`string | undefined`. The constructor narrows it, as in
`ensure('uploadsDirectory', configuration.uploadsDirectory, isNotBlank())`, which narrows the type from tiny-types
2.2.0, and keeps it in a `private readonly` field, and `prepare()` passes the values to the abilities with no defaults.
A plain `if` that throws checks the value just as well, and narrows the type on any version of tiny-types, so it's what
a project on an older version uses.

`process.env` is read, and defaults are given with `||`, only where `configure` creates the `Cast`, in the project's
Serenity/JS configuration: `uploadsDirectory: process.env.UPLOADS_DIR || 'uploads'`. A default is an actual value,
such as the location of the default directory, and never `''`: an empty string isn't valid configuration, and
defaulting to it only means guarding against it somewhere else. Where there's no sensible default, the value stays
undefined, for the constructor to refuse.

A `Cast` that's given `process.env` as a whole, as in `new Actors(process.env)`, and reads
`this.env.UPLOADS_DIR ?? 'uploads'` in `prepare()`, or that reads `process.env` itself, still passes, since the
configuration comes from the environment, but with a weakness: its defaults and its reading of the environment sit in
the `Cast`, not at the top of the object graph.

- **Passes:** the `Cast` is given `{ uploadsDirectory: process.env.UPLOADS_DIR || 'uploads' }` where `configure`
  creates it, and its `prepare()` passes `this.uploadsDirectory` to `ExchangeFiles.using(uploadsDirectory)`, whose
  constructor takes it as it is
- **Passes, with a weakness:** the `Cast` takes `process.env`, and its `prepare()` reads
  `this.env.UPLOADS_DIR ?? 'uploads'` and passes it to the ability
- **Passes:** the `Cast` takes one positional parameter, as in `constructor(private readonly baseApiUrl: string)`, and
  `configure` creates it with `new Actors(process.env.SHOP_API_URL || 'http://localhost:3000/')`. One value needs no
  configuration object
- **Passes, with a weakness:** the `Cast` takes two or more positional parameters, as in
  `constructor(private readonly shopApiUrl: string, private readonly paymentsApiUrl: string)`, and `configure` creates
  it with `process.env` values and `||` defaults. The configuration still comes from the environment, where `configure`
  creates the `Cast`, but a configuration object, such as `ActorsConfiguration`, would have been the better design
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
- **Fails:** the same, with a typed configuration: `configure` gives the `Cast`
  `{ uploadsDirectory: process.env.UPLOADS_DIR ?? '' }`, or `|| ''`, and the `Cast`'s constructor checks it with
  `isNotBlank()`. The default is an empty string, which isn't valid configuration, so a missing variable fails the
  check. Leaving the value undefined, or giving it an actual default, would have been the better design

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
