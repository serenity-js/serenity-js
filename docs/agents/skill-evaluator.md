# The skill evaluator

`integration/skill-evaluator/` evaluates what coding agents do with the skills the Serenity/JS packages ship: it runs
Kiro CLI and GitHub Copilot CLI on the cases in its `specs/`, with the skills and without them, and scores each run.
Its [readme](../../integration/skill-evaluator/readme.md) says what it measures and how to run it. This document is
for changing it.

## Commands

The harness is TypeScript that Node.js 24 runs as it is, with vitest for its specs. From the monorepo's root:

```bash
make INTEGRATION_SCOPE=skill-evaluator integration-test   # type check and every spec
npx eslint integration/skill-evaluator                    # the monorepo's ESLint configuration
```

From `integration/skill-evaluator/`, during development:

```bash
npx tsc --noEmit
npx vitest run spec/streams.spec.ts
pnpm run eval validate specs                              # after changing specs/
pnpm run check-skipped --may-skip 'sandboxed > under sandbox-exec'   # after pnpm test, as CI's Linux job does
pnpm run check-skipped --may-skip 'sandboxed > under sandbox-exec' --may-skip 'needing a port'   # in a sandbox that can't listen
```

A change is done when the type check, the specs and the lint pass. The specs that run commands under `sandbox-exec`
are skipped on Linux and inside another sandbox, such as a coding agent's, which also skips the specs `needing a port`, so a change to the checks' sandbox also
needs the macOS job of `test-integration-skill-evaluator`, in `.github/workflows/main.yaml`. That job only runs when the
change touches `integration/skill-evaluator/`, as `bin/affected-modules.mts` works out. The harness packs the
packages it depends on, so compile them first, with `make COMPILE_SCOPE=libs compile`: one spec packs
`@serenity-js/core`.

## Changes

- A failing spec first, then the change that makes it pass
- Conventional Commits with the `skill-evaluator` scope: `test(skill-evaluator): …`, since the harness is part of
  `integration/`, which releases nothing
- The code follows the monorepo's ESLint conventions: four-space indents, sorted imports, and strings in single
  quotes, with double quotes only for a string that has a single quote in it, such as `"the agent's reply"`, and
  template literals for strings with values in them. ESLint doesn't lint `specs/` or `spec/fixtures/`, which hold
  the projects and the code the harness scores, as they are
- A refactoring changes no behaviour. Show that it doesn't: compare what the code writes, before and after, byte for
  byte, rather than relying on the specs alone
- A spec restores any global state it changes, such as an environment variable, with `vi.stubEnv` and
  `vi.unstubAllEnvs`, or in a `finally`, so that a spec that fails doesn't change the ones that run after it

## What the harness must get right

The harness runs agents, and git and the checks, on content it doesn't own, and scores what it finds. These are the
ways it has gone wrong, each with what keeps it from going wrong again.

- **An evaluation needs positive evidence that what it measures happened**, not only exit codes and the absence of
  errors. A run whose tests never ran exits 0 and prints no error, as does one whose tests couldn't reach the local API
  server, or whose sandbox refused the command that runs them. So `run` looks in each run's stream for a shell call that
  ran the project's tests, and for their results in its output, counts the requests the local API server got during the
  run, for a case that names an API, and names the commands each agent's sandbox refused. It fails when the environment
  kept the tests from running: they made no request and printed no results, or the sandbox refused them, or they said
  they couldn't reach the local API server, as a block of it, or a failed connection to its port. It reports a run whose
  agent didn't run them, or ran only tests that call no API, rather than scoring either as if it had worked, or blaming
  its environment
- **Passing tsc and npm test doesn't make a run correct**: an agent that deletes a scenario's assertion leaves tests
  that pass. A case's `case.json` says what else it needs: `wrongAnswers`, which the local API server gives to a second
  `npm test` that must fail, and `done` patterns, which check what the run left in its files or its diff, `unchanged`, the paths it must
  leave as they started, even when it only deleted from them, or `noDoneChecks`, with the reason it has none. `check-references` checks them against each reference, so a done check
  that the reference doesn't meet, or an `unchanged` path it changes, or a wrong answer the project's own scenarios fail, fails the case before any agent
  runs. A new done check is written to accept every reasonable solution, and checks the result, not the names or the
  structure the reference happens to have. They're in `done.ts`, and the readme's "Done checks" says how to write them
- **A run that couldn't run is told by whose problem it was, from what its files say, and isn't ignored.** An untouched
  project passes tsc and its tests, so a run the evaluator's set-up stopped, such as one whose agent's service rejected
  its credential, or whose `npm test` couldn't reach the local API server, or one whose sandbox refused the agent's tests
  or type check, would otherwise score as correct, or as a failure of the skills. `failures.ts` reads the agent's log, the
  harness's `npm test` log and what the sandbox refused, and gives the run a `setup-failure`, a `sandbox-failure`, or,
  with no sign of either, an `agent-failure`, each with the line that says so and the file it's in. Tool calls that fail
  for other reasons aren't a failure. The scoring and the comparison leave the first two out, with their pair. They
  aren't dropped: the comparison's "Failures to look into" section lists them by cause, with counts and evidence, together
  with the scored runs whose sandbox refused commands or blocked requests. Read it after every measurement, to decide on
  changes to the sandbox, the projects or the way runs are set up. A new cause needs a `Finding` in `failures.ts`, with a
  spec that reads a recorded run's files, from `spec/fixtures/`, not a line written to match the code
- **git runs with explicit settings on content the harness doesn't own**, so that only its arguments decide what it
  does: not a `.git` in the content or around it, nor the configuration or `GIT_*` variables of whoever runs the
  harness. That means no user or system configuration, no `GIT_*` variables, no hooks or fsmonitor, no attributes,
  external diffs or textconv, and an explicit `--git-dir` and `--work-tree`, or a repository of the harness's own.
  Where every file must count, as in a run's diff, ignore rules are off too, and paths are literal. `GIT_SETTINGS` and
  `gitEnvironment`, in `git.ts`, hold the settings; `gitDirectoryDiff`, in `rules.ts`, diffs with `--git-dir=/dev/null`,
  and `RunRepository`, in `run-repository.ts`, keeps its repository outside the working copy, and refuses a working copy
  that already has a `.git`
- **A walk of a directory says what it does with links and modes**, since Node.js's defaults surprise:
  `Dirent.isFile()` is false for a link to a file, `readdirSync`'s `recursive` option follows links to directories,
  and a recursive `cpSync` masks each copied file's mode with the umask, though a single file's copy keeps it. `tree.ts`
  walks without following links, and a run's copy of the prepared project is made with `verbatimSymlinks`, so its links
  stay as they are
- **`String.replace` and `replaceAll` take a callback when the replacement comes from data**, as in
  `text.replaceAll(from, () => to)`, since in a string replacement `$&`, `$1` and `$$` expand
- **A check that compares two sides fails when either side is missing something**: it checks both sides against each
  other, not one side against the other. `problemsWithLinkedSkills`, in `project.ts`, checks that a project links the
  skills its packages ship and no others, and compares every file that either copy of a skill has
- **An agent's sandbox is configured explicitly, never left to its defaults**, which change between releases: how it
  treats the filesystem, such as Kiro's `fsMode` or Copilot's lists of readable and writable paths, the tool directories
  it may read, the agent's `PATH`, and the run's own `TMPDIR` and `TMPPREFIX`. The `PATH` has only the run's own
  commands, the system's directories and the tools': Node.js stops looking a command up at the first entry a sandbox
  refuses, with EPERM, so a command installed further along isn't found, and zsh says a command it can't find there is
  "operation not permitted". zsh's here-documents use `TMPPREFIX` rather than `TMPDIR`, and macOS's `mktemp` the user's
  temporary directory, whatever `TMPDIR` says, so each run has a `mktemp` that passes it `-p "$TMPDIR"`, in a directory
  next to its `HOME`, first on the agent's `PATH`, which the sandboxes let it read, but not write: a directory on the
  `PATH` that the agent's commands can write would let them replace a command the agent's CLI runs by its name. Each
  agent's adapter, in `agents/`, writes its settings, and `agent-tools.ts` finds the tools

## How the code is designed

**Prefer an open-source library to code of our own** for anything that isn't specific to evaluating skills: validating
files with zod, the command line, running processes, walking directories, parsing. Write code of our own only for what
is, such as the checks' sandbox, how each agent runs and what its stream says it did, and the scoring, and keep it as
small as it can be, since every line of it is ours to maintain.

New code is written as a domain model: the concepts of the evaluation, such as a verdict, a results directory or a
summary, as types that hold their data and the behaviour that uses it. `src/results/` is written this way.

- **Values are small, immutable classes with static factories**, as `@serenity-js/core`'s `Duration` and `Timestamp`
  are: `Verdict.of('pass')`, `PatternVerdict.of(verdict, evidence)`, `Summary.of(records)`. Their fields are
  `readonly`, their constructors private, and each says how it's rendered and serialised, with `toString()` and
  `toJSON()`
- **A static factory builds a value from data in memory only.** Anything that reads or writes files, runs a process
  or uses the clock is an instance method of an object given those dependencies at construction. `Summary.of` works
  out the statistics of the records it's given, and `ResultsDirectory.saveSummary` writes them, with the filesystem
  operations the directory was constructed with
- **Behaviour lives with the data it uses.** A summary works out its own statistics, and a pattern rule its own
  verdict on a change, rather than functions elsewhere filtering plain structs. Compute a derived value once, where
  its data is, rather than every time it's needed
- **Dependencies are given at construction**: the process runner, the clock, the log, random names, the
  environment, and the filesystem. A class doesn't import them, and they don't travel in options bags. A command is
  where they're chosen, as `checkCaseReferences`, in `commands/check-references.ts`, composes a `CaseReferenceChecks`.
  A class that reads or writes files takes only the operations of `Filesystem`, in `filesystem.ts`, that it uses, as a
  `Pick<Filesystem, …>`. The command gives it `nodeFilesystem()`; a spec can give it an in-memory one, as
  `spec/memory-filesystem.ts` is
- **Each command is a module of its own**, in `commands/`, as yargs composes them in `cli.ts`: its arguments, its
  options and what it does, as `validate.ts` and `check-references.ts` are. Adding a command adds a module, and one
  `.command(…)` in `cli.ts`
- **No module-level mutable state, and no module-level configuration.** Only true constants live at a module's top
  level, such as a validator or a file's fixed name. A timeout, a number of repeats or a model is configuration: a
  constructor argument, with its default where the class is defined, or a field of `config.json`
- **A decision with several outcomes is a list, or a polymorphic type, not a chain of ifs.** An example's expected
  verdict is one of a list of directories, each with its verdict, so adding one adds an entry, and each agent is an
  adapter of its own
- **Files the harness reads are validated field by field**, so that a malformed field is reported by its path in the
  file, whichever file it's in: each with a zod schema, such as those in `src/results/schemas.ts`, whose issues
  `src/schemas/problems.ts` reports as the harness's problem lines. Every schema says what it expects as its error,
  objects and lists too, such as `z.string({ error: 'a string' })` and
  `z.strictObject({ … }, { error: 'an object' })`, or the line shows zod's own message. In the specs directory's
  files, an object whose keys are anything and whose values are checked is a `recordOf`, not a `z.record`, which
  skips a key `__proto__` without checking its value, since the harness uses the file as it read it, not zod's
  output. They're read as strictly as their schema says, but for `config.json`, which keeps fields it doesn't take, so
  a file from before a field was removed still reads. Don't make the harness's other files lenient, nor stricter than
  what the harness does with them needs: check a field for what the harness relies on, not for a format it never uses
- **Parameter properties aren't allowed**: the TypeScript configuration has `erasableSyntaxOnly`, since Node.js runs
  the sources as they are. Declare each field, and assign it in the constructor

The older modules, such as `runs.ts`, `project.ts` and `commands/check-references.ts`, are written as functions over
plain structs. **They move to this style when a pull request changes them**, one module at a time, as part of that
change. Don't rewrite them in one sweep.
