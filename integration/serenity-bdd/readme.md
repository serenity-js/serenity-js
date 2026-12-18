# Serenity BDD

This module tests `@serenity-js/serenity-bdd` end to end: Serenity/JS writes the reports, the `serenity-bdd` command line interface turns them into a Serenity BDD report, and the specs check that the report says what happened.

> **Requires Java 17 or later.** The Serenity BDD CLI is a Java application, so `java` must be on the `PATH`, or `JAVA_HOME` must point to a JRE or JDK. The module is checked on Java 25, the latest long-term support release, and this is the only integration module that needs Java.

## How it works

1. The scenarios in `examples/` are run with Mocha, `@serenity-js/mocha` and `SerenityBDDReporter`. Some of them fail on purpose, so their outcomes are known in advance.
2. `serenity-bdd run` turns the JSON reports the examples produced into a Serenity BDD HTML report. It uses the CLI jar that the `@serenity-js/serenity-bdd` compile step caches in `packages/serenity-bdd/cache`.
3. The specs in `spec/` read the generated report and compare it with what the examples are known to do.

The reports are written to `target/site/serenity` and the HTML report to `target/site/serenity-bdd`.

## What the specs check

- the number of scenarios per result: passed, failed, errored and pending
- the result of every scenario
- the message of the assertion error and of the error that failed a scenario
- the names of the activities of each scenario, in the order they were performed, with nested tasks and interactions
- the tags of a scenario, including issue tags, and the capability and feature it belongs to
- a photo attached to a scenario by an interaction, which doesn't need a browser

## What the specs read from the report

The Serenity BDD CLI writes only one machine-readable file next to the HTML report, `summary.txt` with the number of scenarios per result, and the specs use it for the counts. The JSON files in the report directory are copies of the files the CLI was given, so they can't show what the CLI made of them.

Everything else is read from the HTML page of each scenario, and only from the elements that carry it: the title, the steps, the error message, the tags, the breadcrumbs and the result. See `src/ScenarioPage.ts`.

## Running the specs

```bash
pnpm install
make COMPILE_SCOPE=libs compile
make INTEGRATION_SCOPE=serenity-bdd integration-test
```
