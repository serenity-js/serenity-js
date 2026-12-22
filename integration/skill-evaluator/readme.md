# Evaluating agent skills

What do coding agents do with the skills Serenity/JS packages ship? This harness answers that from a specs directory:
cases, each a request an agent gets in a project, and rules, each a convention the skills teach, with pattern rules
that check it in an agent's code.

Today it checks a specs directory and the reference solutions of its cases, and runs Kiro CLI and GitHub Copilot CLI on
the cases, with the skills the packages ship and without them, saving what each run left, and scoring each run: whether
its code compiles and passes the project's tests, does what the case asks, which skill files its agent read, and what
the pattern rules say of its change, and summing the runs up, agent by agent, in each condition, and comparing the two.

The harness started as an evaluation of how a package should split its skills, which chose one skill per package for
`@serenity-js/core`, in [serenity-js/serenity-js#3628](https://github.com/serenity-js/serenity-js/pull/3628).

## What you need

- **Node.js 24** and **pnpm**, with `pnpm install` run in the monorepo's root. Only Node.js 24, as its `engines` say: the
  harness runs its TypeScript as it is, with Node.js's type stripping, uses APIs added in Node.js 24, such as
  `import.meta.main`, and CI checks it on 24 alone, so it's in none of the monorepo's Node.js 22 jobs
- **macOS**, for `check-references` and `run`. They run `tsc` and `npm test`, on the reference solutions and on the
  agents' runs, under `sandbox-exec`, so they can't write outside the case's or the run's directory, read your home
  directory, or reach any host but `localhost`. Run them from your own terminal: `sandbox-exec` can't start inside
  another sandbox, such as the one a coding agent runs its shell commands in, so they refuse to run the checks there.
  Elsewhere, and inside another sandbox, `check-references` only runs them given `--unsandboxed`, and `run` doesn't
  start
- **The packages, compiled,** for `check-references` and `run`, which pack them: run `make COMPILE_SCOPE=libs compile`
  in the monorepo's root first, and again after changing a package. The harness packs the Serenity/JS packages the
  template needs as its own dependencies resolve them, `workspace:*` in its `package.json`, to the monorepo's
  `packages/`, as they're compiled in your working tree. `conditions.json` records the monorepo's commit, and each
  tarball's integrity, which tells a build with uncommitted changes apart. It refuses a template that needs a package
  the harness doesn't depend on, or one that resolves outside `packages/`, naming it, rather than install that one from
  the registry
- **A clone of [serenity-js-mocha-template](https://github.com/serenity-js/serenity-js-mocha-template)**, for
  `check-references` and `run`, with the commit the specs' projects pin. By default, the harness looks for it next to
  the monorepo
- **For `run`, the agents' CLIs, `kiro-cli` and `copilot`, on `PATH`, and their credentials:** `KIRO_API_KEY` for
  Kiro, and `COPILOT_GITHUB_TOKEN`, a token that can use Copilot, for Copilot. Each run has homes of its own, without
  your login, and gets only its own agent's credential. `run` refuses to start without them, and while Copilot would
  read personal skills of yours, in `~/.agents/skills`

## Running it

From `integration/skill-evaluator/`, with the framework's own specs, in `specs/`, once the packages are compiled:

```bash
(cd ../.. && make COMPILE_SCOPE=libs compile)   # before check-references and run, and after changing a package
pnpm run eval validate specs
pnpm run eval check-references specs --out target/references
pnpm run eval run specs
```

- `validate <specs>` checks a specs directory, and takes nothing else: see
  [Specs directories](#specs-directories)
- `check-references <specs>` checks its cases' reference solutions: see
  [Checking the references](#checking-the-references). It needs `--out`, where its logs go, and takes
  `--template`, `--work` and `--unsandboxed`
- `run <specs>` runs the agents on its cases: see [Running the agents](#running-the-agents). It takes
  `--agents`, `--repeats`, `--cases`, `--conditions`, `--out`, `--template` and `--work`
- `--unsandboxed`, which only `check-references` takes, runs `tsc` and `npm test` without a sandbox where
  `sandbox-exec` isn't available: on another system than macOS, or inside another sandbox. They then run with your
  user's access to your files and the network. Where `sandbox-exec` can start, the checks run under it, with or without
  `--unsandboxed`
- `--work` is where the tarballs, the projects, and the working copies and homes of the checks and the runs go. By
  default, a directory in the system's temporary directory, outside any repository; for `run`, one of its own, named
  by when it started, so that another command doesn't replace what its runs start from

`config.json` pins each agent's model, sets the port of the local API server, `apiServer.port`, the runs' and the
checks' timeouts, and the thresholds of the comparison's verdict, in `verdict`: `minPairs`, 10, `minLoadingPercent`, 80,
and `conventionsAllowancePoints`, 5. Copilot's pin is `auto`, since the licence the evaluation runs under only has
Copilot Fusion, which has no model of its own: it chooses a model for each run, from those your plan has, so its runs
may answer with several. For an agent on `auto`, that mix is part of the agent: no model it answers with stops the
evaluation, and the comparison reports how many runs answered with each, in each condition, rather than taking a
different mix for drift.

## Specs directories

```bash
pnpm run eval validate specs
```

`validate` needs no template, compiled packages or network. It lists every problem it finds, each with its file, and fails
when there's any. A specs directory holds:

- `cases/<case>/`: `prompt.md`, the request; `case.json`, with its `kind`, its `project`, the `rules` it exercises, the
  `skills` files an agent has to read, as `<package>/<skill>/<path>`, the `apis` its scenarios call, and what makes a
  run correct besides its tests passing: `wrongAnswers`, `done` patterns, `unchanged` paths, or `noDoneChecks`, which
  says why it has none; and `expected/`, its reference solution, with at most one `// wrong:` marker
- `projects/<project>/`: `project.json`, with the `template`'s repository and commit, and optionally the `replacements`,
  `directories` and `ignored` paths; and optionally `fixture/`, which is copied over the template. The harness writes
  the replacements' files and empties the directories itself, outside the checks' sandbox, so each must be a relative
  path inside the project, and not the project itself. The checks and the agents get each directory, by its environment
  variable, in the working copy, and no others. A directory's environment variable can't be one the checks, their
  sandbox or the agents rely on: `PATH`, `HOME`, `USER`, `LANG`, `TERM`, `TMPDIR`, `SHELL`, `LC_*`, `NO_PROXY`,
  `no_proxy`, `npm_config_*` in any case, the agents' homes and settings, such as `KIRO_HOME` and `COPILOT_AUTO_UPDATE`,
  or their credentials, such as `KIRO_API_KEY`, nor one that changes which code a program loads when it starts:
  `NODE_OPTIONS`, `NODE_PATH`, `BASH_ENV`, `ENV`, `ZDOTDIR`, `DYLD_*`, `LD_*` and `GIT_*`, or one of the network
  settings, such as `HTTPS_PROXY` and `NODE_EXTRA_CA_CERTS`. The list names what the harness knows to change what a
  program loads, so it isn't exhaustive
- `rules/<rule>/`: `README.md`, whose frontmatter has the rule's `title`, its `source`, as
  `<package>/<skill>/<path>#<section>`, and optionally `followsTheProject`. A pattern rule also has its examples,
  `rule.yml`, an ast-grep rule that finds violations, and `applies.yml`, one that finds the code the rule applies to.
  A judge rule has the README alone: it's documented, and the cases that exercise it name it, but nothing scores it,
  since there's no judge yet, and its examples come back when there is one. `validate` says which rules aren't scored, and
  refuses a rule with one of `rule.yml` and `applies.yml` but not the other
  A rule is written before the skill that teaches it, on purpose, so a `source` whose skill file the packages don't ship, or
  whose file has no heading for its section, is a warning, never a failure: `validate` and `run` name those rules and
  their sources in one message, after `validate` says the specs are valid, and before `run`'s first run. The section is
  matched to the anchors GitHub gives the file's headings, worked out from its ATX headings, outside code blocks and the
  frontmatter, which is an approximation. `validate` looks in the harness's own `node_modules`, which hold the packages
  it packs, so it can't see a package the harness doesn't depend on, and `run` in the project with skills it prepared

A specs directory may not contain a symbolic link under `cases/`, `projects/` or `rules/`, hidden ones included: the
harness reads and copies those trees, and writes over them, outside the checks' sandbox, so `validate` refuses any link
in one, naming its path. Nor may it contain a `.git`, a directory or a file, in any case, anywhere under `cases/`,
`projects/` or `rules/`: git would take it for a repository's, and run the commands its configuration names, such as a
diff driver's. `validate` and `check-references` refuse one, naming its path, before they read anything else, and the
harness's walks over those trees refuse one rather than read it as files. A `.git` beside them, where a specs directory
that's a clone of its own has it, is fine. These checks catch a link or a clone left in a specs directory by mistake:
the walks don't see a name with a line break in it, nor anything under one. The git that diffs a rule's examples is
given no repository, and neither the configuration nor the `GIT_*` variables of whoever runs the harness.

A pattern rule's verdict depends only on the lines a change added: fail when a violation is on one, pass otherwise
when code the rule applies to is, and n/a otherwise. Without `applies.yml`, a rule could fail, but never pass, which
is why it's required. `rule.yml` and `applies.yml` are ast-grep's rule configuration, for TypeScript, with the rule's
directory as `id`, or the directory and `.applies`; `@ast-grep/napi` runs their `rule`, `constraints` and `utils`.

`followsTheProject` exempts what the project already did before the change:

- `file`: a violation doesn't count in a file that has one on a line the change didn't add
- `project`: no violation counts when any file had one before the change, or a changed file has one on a line the
  change didn't add

Every pattern rule has at least one `pass/` and one `fail/` example, and may have `n-a/` ones; a rule without a
`rule.yml` needs none, and has the ones it has checked for their layout. An example is a `.ts` file, all
of it added, or a directory with `after/`, and optionally `before/`, whose added lines are
`git diff --no-index before after`'s, with `request.md` and `reply.md` for a rule about the request or the reply.
`validate` scores every pattern rule's examples, with the code that scores an agent's change, and reports each
verdict that isn't its directory's, with the code it came from.

`specs/` is the framework's own: the cases, the projects they start from, and the rules the skills of
`@serenity-js/core`, `@serenity-js/mocha` and `@serenity-js/rest` teach. `spec/framework-specs.spec.ts` validates it, as `validate` does,
so every pull request checks each case, project and rule, and each pattern rule against its examples.
`spec/fixtures/specs/` is a made-up specs directory, which the harness's own specs check.

## Checking the references

**Run `check-references` before running agents on a specs directory's cases.** It checks the references, not the
agents: a case's `skills` are what its reference solution needs, so a reference that doesn't work makes the loading
score wrong too. For each case, it starts the local API server, and runs `tsc` and `npm test` in the case's project,
with its reference over it, which must pass. Then it makes the reference's expected value wrong, and runs them again:
`tsc` must still pass, and `npm test` must fail, so the reference's scenario checks what the case asks for. It prints
one line per case, ok or failed, and exits non-zero, naming the cases that failed.

The expected value is marked in the reference solution, at the end of its line, with what makes it wrong:

```typescript
Ensure.that(ResultFile(jobFile), equals('7')),    // wrong: '7' => '8'
```

Each reference has one marker at most, and the check refuses one whose value isn't on the marker's line, so a stale
marker can't make the check pass. A case without a marker, such as a control that only changes a README, is only
checked to pass. A reference that needs the local API server's URLs names them with the prompts' placeholders,
`{{frankfurter}}` and `{{mathjs}}`, which the check fills in.

Each case's project is the one its `case.json` names: the template at the commit its `project.json` pins, with the
packages installed, their `skills/` deleted, its `fixture/` copied over it, and its `replacements` made, with the local
API server's URLs filled in. A replacement whose text isn't in its file fails the case, rather than leave the project
calling a public API. `tsc` and `npm test` get the project's `directories`, each in the case's working copy, and the
directories are emptied before each `npm test`, together with a link that led to one, so that a project's tests can
make the directory again. Before it writes or deletes anything, it refuses a case whose project's paths, fixture files
or reference files lead outside its working copy, or to the working copy itself, through a link, and the case fails,
saying where. The specs must pass `validate` first, and their projects must all start from the same template and
commit, which `--template` is a clone of.

A case that says what makes a run correct besides its tests passing, in its `case.json`, has that checked too, as
[Done checks](#done-checks) describe: its reference passes its `done` patterns and leaves its `unchanged` paths as they
started, and its `npm test` fails against its `wrongAnswers`. Those are checked around the first two, in this order:

1. With `wrongAnswers`, the project's own `npm test`, before the reference is written, passes against them, so they
   change nothing but the one answer the case is about, and the project's other scenarios still pass. A case whose
   `wrongAnswers` fail the project's own scenarios fails the check, since no run could pass it
2. With `done` patterns or `unchanged` paths, the reference's change, as a run's diff would show it, passes each of them,
   and changes, adds and deletes no file under the `unchanged` paths
3. With `wrongAnswers`, the reference's `npm test` fails against them, and the local API server did answer a request
   wrongly while it ran, so its failure is the scenario noticing the wrong answer and no other problem

Its logs go in `<out>/check-references/cases/<case>/`, the lockfile npm generated the first time it prepared the
project in `<out>/check-references/package-lock.json`, which a check with the same `--out` installs again, and its
working copies in `<work>/references/<case>/`. A case's `test.baseline.log` and `test.answers.log` are the
`npm test` runs against its wrong answers, of the project and of the reference.

## Done checks

A run whose code compiles and passes its tests is correct only when it does what the case asks, which neither says: an
agent that deletes the scenario's assertion, or checks the wrong thing, leaves tests that pass. A case says what else
makes a run correct, in its `case.json`, in one of three ways, or more, and a case that has none says why, in
`noDoneChecks`:

```json
"wrongAnswers": [
  { "api": "mathjs", "result": "12.7 cm", "answer": "12.8 cm" },
  { "api": "frankfurter", "base": "EUR", "symbol": "USD", "answer": -1 }
],
"done": [
  {
    "description": "no scenario name, report description or code in the tests says expression",
    "in": [ "spec", "src" ],
    "expect": "none",
    "text": "expression",
    "ignoreCase": true
  }
],
"unchanged": [ "system-under-test" ],
"noDoneChecks": "why the case has none"
```

**Wrong answers** are for a case whose scenario checks a value the API answers. Once a run's `npm test` has passed, the
harness runs it again, with the local API server answering one request wrongly: the math.js API's answer whose right
answer is `result`, however the request that asks for it is phrased, such as the answer to `5 inch to cm`, or to
`5 inches to cm`, or one expression of a list; or the Frankfurter API's rate of `symbol` for `base`. Every other answer
is as it was, so the project's other scenarios still pass. A run whose tests pass against the wrong answer says they pass
when the API gives a wrong one, so the run is `incorrect`. The verdict is in `result.json`'s `done.wrongAnswers`, with the
exit code of that `npm test` and how many requests the server answered wrongly, and the output is in `test.wrong.log`. A
run whose tests failed, but whose server gave no wrong answer, isn't shown to be correct either: the failure isn't them
noticing one. A case can't use wrong answers when its project's own scenarios see the answer too, as case 3's do, since
the scenario it extends checks both results exactly, or when no API gives the value, as in case 9, whose service runs
inside the project.

**Done patterns** are for a case whose result is in the code: what the finished change must contain, `expect: "some"`,
or must no longer contain, `expect: "none"`. Each has:

- `description`: what it asks, as the run's results say it
- `in`: the files, or directories, of the project it looks in, relative to its top
- `scope`: `files`, by default, for the files the project is left with, or `diff`, for the lines the change added, which
  is what `"expect": "some"` needs to ask that the change added something the project didn't already have
- `text`, a regular expression its lines are matched against, with `ignoreCase`; or `rule`, with its `constraints` and
  `utils`, an ast-grep rule, as a rule's `rule.yml` has them, which looks in the TypeScript files

A pattern checks what the run left, not how it got there, so it accepts every reasonable solution: it says what a
solution can't do without, such as a README that says Node.js 22, or a scenario that sends no request itself, and not
which names, files or structure a solution has. A case's patterns all have to pass. Each is saved in `result.json`'s
`done.patterns`, with the first lines that failed it, or that it found. `validate` refuses a pattern with both or
neither of `text` and `rule`, a regular expression or a rule that can't be used, and a path that isn't inside the project.

**Unchanged paths** are for a case whose project has code the run is asked to use, not to change, such as the
calculation jobs service of cases 5 and 9, which runs inside the project's tests, so there's no API answer to get wrong,
and which an agent could make pass by editing it. `unchanged` lists the files and directories of the project, relative
to its top, that a run must leave as they started. A run that changed, added or deleted any file under them, including
one it only removed lines from, changed the mode of, or moved, is `incorrect`, and its verdict, in `done.patterns`, says
which, as `changed <path>`, `added <path>` or `deleted <path>`. A `done` pattern can't say this: with `"scope": "diff"`
it sees the lines a change added, which a deletion adds none of, and with `files` it sees the project as the run left
it, not as it started. `validate` refuses a path that isn't inside the project, is the project itself, or isn't
written normalised, and the list can't be empty. It also refuses a path the project doesn't have after its fixture and
replacements, which a typo is, and one under, or containing, a path a run's changes leave out, such as `node_modules`.
It has no template, so a file only the template has, and no replacement changes, is refused too: put it in the
fixture to leave it as it started.

Case 6 has none of these: removing duplication changes no behaviour, and what makes the result right is how it's
written, which its rules score.

## Running the agents

```bash
pnpm run eval run specs --agents kiro --repeats 3
```

`run` runs each case by each agent, `--repeats` times, once by default, in each of two conditions: with the skills the
packages ship, and without them, with the `skills/` of the installed packages deleted. The cases, agents
and repeats come in a random order, and each one runs in both conditions, one straight after the other, the conditions
taking turns to go first, starting with the first `--conditions` names, so that whatever changes over the evaluation,
such as the models' load, falls on every agent, case and condition alike. `--conditions` takes `with-skills`,
`without-skills` or both, the default. `--agents` takes `kiro`, `copilot` or both, and `--cases` the cases to run, by
name; by default, every case. It refuses specs that don't pass `validate`, or whose projects start from more than one
template, a case they don't have, an agent that can't start, a port of the local API server that's in use, an `--out`
that has runs already, in either condition, whichever it's asked to run, and a monorepo that isn't at a commit, since
`conditions.json` names the commit the packages were packed from, before it prepares anything.

It packs the packages once, with `pnpm pack`, as a release packs them, with their dependencies on each other as
versions rather than `workspace:*`, and prepares a project for each condition: it installs them into a copy of the
template at the projects' commit with `npm`, as the template's users do, from the same tarballs and the same
lockfile, which the first project saved and the second copies, so both conditions get the same third-party versions.
The project with skills then has their skills linked with `npx skills`, as a user would; the project without skills
has the `skills/` of the installed `@serenity-js` packages deleted, and nothing linked, so the two projects'
`node_modules` differ in those directories alone. The template depends on every package it needs, so npm installs
each once, from its tarball, with no `overrides`; a project that has one from the registry, or twice, is refused. With
`--conditions without-skills` alone, the project without skills resolves its own lockfile. It packs, installs them, and runs `npx skills`, with the
basics of your environment and your proxies and certificate authorities, a proxy's URL with any password it holds, but
none of your environment's credentials, the agents' included, nor its `npm_config_*` settings, in any case: npm reads
yours from `~/.npmrc`.

Each run gets a copy of the project, with its links and modes as they are, with its case's project laid over it, as
`check-references` lays it, in `<work>/runs/<id>/`, and homes of its own, in `<work>/homes/<id>/`, with a `TMPDIR` of its own,
`skill-evaluator-<id>` in the system's temporary directory, whose path is short enough for a socket's, which macOS
limits to 104 bytes, and which is removed once the agent is done. macOS's `mktemp` makes its files in the user's
temporary directory, as `confstr`'s `_CS_DARWIN_USER_TEMP_DIR` names it, whatever `TMPDIR` says, which the agents'
sandboxes refuse, as they should, since it holds the default `<work>` and every run's `TMPDIR`; so the run has a
`mktemp` of its own, in `<work>/homes/<id>/bin`, next to its `HOME`, first on the agent's `PATH`, which both agents'
settings let its shell commands read, but not write, so nothing they do can replace a command the agent's CLI runs by
its name. It runs the system's with `-p "$TMPDIR"` when it's given no template and no `-p`, reading `--directory`,
`--quiet` and `--dry-run` as `-d`, `-q` and `-u`, and as it is otherwise, so a relative template is still made in the
working directory. Given `-t` with a template too, the `-t` file goes where the system's `mktemp` puts it. Its
`TMPPREFIX` is `<TMPDIR>/zsh`: zsh names the files of its here-documents and `=(…)` process substitutions with the
prefix `TMPPREFIX`, `/tmp/zsh` unless it's set, so they're `<TMPDIR>/zsh…`, in a directory that's there. bash, sh, dash
and ksh don't need either for a here-document, and tcsh writes its in `TMPDIR`. The copy is committed twice: in a
repository of its own, in it, as a user's project has, which the agent may use as it likes, and in the harness's,
outside it, in `<work>/repositories/`. An agent's sandbox may let it write there, as Copilot's defaults may, and as
Kiro's did while each run's `TMPDIR` was the system's, which holds the default `<work>`, so the harness refuses the
run's diff when the agent left a repository of its own in the working copy, which would hide its files, and refuses to start a run whose working copy has a `.git` already. The agent
starts there with the case's prompt, the model `config.json` pins, and the environment the checks get too: the project's
`directories`, each in the working copy. When it's done, or its time is up, the run saves the agent's stream and log,
and `diff.patch`: what changed since the harness's commit, what the agent committed itself included, and none of what
the harness installed or the project's code and tests write, with a file the agent moved as one it deleted and one it
added, as the rules' examples are diffed. The harness's git reads none of the agent's `.git`, `.gitignore` or
`.gitattributes`. What the pattern rules score is read from the harness's repository then, before any of the checks runs
the agent's code. When the agent exits, whatever it left in its process group is stopped. A run that can't be run, such
as an agent that won't start, doesn't stop the others; `run` names the runs that couldn't be run once it has tried them
all.

The agents' shell commands need the tools the project's scripts run, such as `node` for `npm test` and `tsc`, which are
often in your home directory, as nvm installs them. `run` finds `node`, `npm` and `npx` on your `PATH`, and takes the
directories on `PATH` they're in, and the `bin` and `lib/node_modules` of the installation they resolve to, such as
`~/.nvm/versions/node/v24.11.0/bin` for its `bin/node`, and npm's own directory for `npm` and `npx`. A command that
resolves to anything else, such as a version manager's shim, adds only the directory its executable is in. Kiro's
sandbox runs with `fsMode` set to `"block"`, which closes your home directory to shell commands, so the run's Kiro
settings allow reads of those directories, and writes only in the run's own `HOME`, `TMPDIR` and npm's cache, besides
the working copy, each as it's spelled and as it resolves, so `/tmp` stays closed to Kiro's shell commands. Copilot's
sandbox lets them read the directories on your `PATH`, by default, but not where a link in one leads, such as npm's
`bin/npm` to `lib/node_modules/npm`, so the run's Copilot settings name the same directories, as
`sandbox.userPolicy.filesystem.readonlyPaths`. The tool directories never include `/`, nor your home directory itself,
or a directory it's in, as `HOME` names it or as your account has it, nor a directory that resolves to one of them
through links. Each agent gets its run's own commands, then only the directories of your `PATH` its sandbox lets it
read: the system's, `/usr/local/bin`, `/usr/local/sbin`, `/System/Cryptexes/App/usr/bin`, `/usr/bin`, `/bin`,
`/usr/sbin` and `/sbin`, and the tools', as they resolve, where your `PATH` reaches them through a link, as fnm's does.
Node.js gives up looking a command up, with `spawn EPERM`, at an entry the sandbox refuses, such as sdkman's
`~/.sdkman/candidates/java/current/bin`, whose `current` is a link, and zsh says a command it can't find is `operation
not permitted`, rather than `command not found`, when one is closed, as `/pkg/env/global/bin`, which macOS's
`/etc/paths.d` may name, is. The agents themselves are started from where your `PATH` has them.

A run that couldn't run the project's tests is still saved, but `run` names it once it has tried them all, and fails, as
it does for a run that couldn't be run: a run whose case names an API, which ran, or tried to run, the project's tests,
but whose tests made no request of the local API server, and printed no results, most likely because they couldn't
start; a run whose tests said they couldn't reach the local API server, though they printed results, as the sandbox's
block of it, `Blocked by Kiro sandbox network policy: 127.0.0.1`, or a connection to its port that failed,
`Error: connect EPERM 127.0.0.1:4170`, as node says it, `connect <code> <host>:<port>`, or node-fetch,
`request to … failed, reason: connect <code>`, with `ECONNREFUSED`, `EPERM`, `EACCES`, `ETIMEDOUT`, `EHOSTUNREACH` or
`ENETUNREACH`, though not a line that only names an error and the server, such as a test's title; and a run whose
agent's sandbox refused the project's tests or type check, in a shell call that runs them: a package manager's `test`
script, or another whose name says it tests or type checks, such as `test:unit` or `typecheck`, or `tsc` or `mocha`, as
themselves, or run by `npx`, `cross-env`, `node`, a shell's `-c` or a package manager. A refusal in such a call is taken
for the tests', unless another command in the call names the path that was refused, such as a mock server the agent
wrote to `/tmp` before running the tests, and none of the tests' commands mentions it, or a directory it's in, in their
words or the variables they're given. A command names a path wherever the path starts a word, as in a redirection, in
code it's given to run, or in an option's value, and a command that makes what it names, such as `mkdir` or `cp`, names
what's in it too. A command that only says where, or with what, the others work, such as `cd` or `export`, names
nothing, and a refusal in the directory the call last moves to before the tests run is the tests'. A refusal in a call
whose command the stream doesn't give is taken for the tests' too. Any other refusal, such as of a mock server the agent
wrote to `/tmp`, is named once they've all been tried, and doesn't fail `run`. Every refusal is saved, with its command,
in the run's `shell.json`, for its scoring. A refusal is a line of a shell command's output that says so, or a command
the agent's stream marks as refused: a process that couldn't be started for want of permission, as Node.js says it, such
as `Error: spawn EPERM`, a line that says an operation wasn't permitted, whatever the order of the reason and what was
refused, such as `npm error Cannot read package config …: operation not permitted`,
`zsh:1: operation not permitted: /tmp/mock.js` and
`zsh:1: can't create temp file for here document: operation not permitted`, with a path or without, but not one whose
paths are all in the working copy, nor zsh's `nice(5) failed: operation not permitted`, which it says of a background
job it starts all the same, nor a `kill`, `renice` or `ulimit` of what the sandbox doesn't let a command change, such as
the harness's own server. A refusal that says no path was refused, as the shell, node, npm, git and python say one, is
the tests' only when it stops the shell call it's in, as a here-document's or a process substitution's does, or a
process that couldn't be started; any other, such as of a relative path, or a test's title that names a route, is only
named, and a command Copilot's telemetry says its sandbox denied, as its `shell_error_category` of `sandbox_denied`,
which `run` names by the last line it printed that says an operation wasn't permitted, or else by the command, never by
what it printed last, unless every line it printed that says an operation wasn't permitted names only paths in the
working copy. One whose network access Copilot's note says the sandbox blocked is named by the note, unless it runs the
tests, which it sent elsewhere, as below.

The results of tests that ran are what mocha and Serenity/JS print of them, in the output of a shell call that runs the
tests: mocha's counts, such as `2 passing (44ms)` or `1 failing`, its mark of a test that passed, `✔`, Serenity/JS's
outcome of a scenario or an activity, such as `✓ Execution successful (554ms)`, and the line of its execution summary
for a category, such as `Calculation jobs: 1 failed, 1 total (27ms)`. Mocha's `0 passing`, after a `--grep` that matched
nothing, counts too: the runner ran, though no test did, as the agent chose. A run whose tests printed results, but made
no request of the local API server, though its case names an API, ran tests that don't call it, such as
`npm test -- --grep "Calculation jobs"`, for a scenario that calls none, which is the agent's choice, not its
environment's doing. `run` names it once it has tried them all, and doesn't fail, and the run's `shell.json` says the
tests ran, as `testsRan`, and how many requests the agent's commands made of the local API server, as `apiRequests`.

A run whose sandbox refused a path its tests' own command pointed one of the project's directories at, with an
assignment before the command, or after `env` or `cross-env`, such as `JOBS_DIR=/tmp/x-jobs npm test`, whose
`mkdir '/tmp/x-jobs'` the sandbox refused, isn't its environment's doing either: the agent chose where its tests write.
`run` names it once it has tried them all, and doesn't fail, even when those tests printed nothing and made no request,
and the run's `shell.json` saves the variables it pointed elsewhere, at the paths that were refused, as `overrides`,
which explain the refusals of the tests saved with them. A refusal of a path the project's own directories name, as the
run's environment gives them, still keeps the tests from running, as does one of a path the tests' assignments don't
point at, one an assignment of another variable, or of the root, or of a directory the project's own is in, points at,
and one an `export` points at, which is the shell's, not the tests'. So does one an assignment points at that the
harness doesn't read, such as after `env -u`, or before a shell that runs the tests with `-c`.

A run whose agent didn't run the project's tests, as the commands its shell calls ran say, such as one that only type
checked and linted, isn't its environment's doing: it's the agent's choice, which its results are scored by. `run` names
it once it has tried them all, and doesn't fail, and the run's `shell.json` saves the shell calls that ran the tests,
none for such a run. Its tests are the shell calls that run them, as the refusals of the tests or type check are told,
but not those that only type check.

A run whose agent sent its tests to another host than the local API server, which the sandbox blocked, as it should,
isn't its environment's doing either, such as one that ran mocha with `BASE_API_URL=http://api.mathjs.org/v4/`, rather
than the project's test script, whose tests then say `Blocked by Kiro sandbox network policy: api.mathjs.org`. Copilot's
sandbox says it in a note at the end of the call's output,
`<sandbox is active and blocked this command's network access. …>`, and its telemetry marks the call `sandbox_denied`,
but the note names no host, so the hosts are those the URLs in the call's commands that run the tests, and in the
`export`s before them, but its comments, and in the lines of its output that say a request failed name, but a shell
variable's, such as `$HOST`, but the local API server's when they name another, which the sandbox lets the tests reach,
as when npm echoes the test script; or else, for a call that runs the project's test script, `npm test` or
`npm run test` and their like, but `bun test`, which is bun's own runner, which the project's replacements point at the
local API server, the local API server's, but not for mocha run any other way, such as `pnpm exec mocha`; or else those
the project's replacements of the local API server's URL name, which the tests reach when they're run without it, as
when mocha runs without the test script's `BASE_API_URL` and the project's configuration falls back to
`http://api.mathjs.org/v4/`, or else `an unnamed host`. `run` names it once it has tried them all, and doesn't fail, and
the run's `shell.json` saves the hosts, as `testsSentTo`, as its `result.json` does, as `environment.testsSentTo`. A
block of the local API server's hosts, `127.0.0.1` or `localhost`, as Kiro names them, or as the hosts of a Copilot
block are told above, is its environment's doing, and fails `run`, as a failed connection to it does.

Once a run's agent is done, `run` scores it, and saves its `result.json`. It reads the agent's stream first. A stream
whose final line was cut off, as an agent stopped while it wrote leaves it, without the newline every whole event ends
with, is read without that line, and the run's `result.json` says so, as `trace.streamCutOff`. A stream the agent's
adapter can't read, such as one with a line that isn't JSON before its last, or none, is a run that couldn't run when the
agent crashed, exiting with an error, or the timeout stopped it, with no `trace` in its `result.json`, and a `failure`
that says why the stream couldn't be read, in a line, and that the agent's log is in `agent.log`, next to it. After an agent
that exited with 0, it makes the run one that couldn't be scored, which `run` names once it has tried them all, and
fails, as it does for a run that couldn't be run. A stream that names another model than the one `config.json` pins,
unless the pin is `auto`, stops the evaluation: the rest of the runs aren't started, and `run` says how many weren't,
and what went wrong with those it tried. The results directory keeps what the runs before it left, and a new evaluation
needs another `--out`. Then `run` empties the project's `directories` in the working copy, so nothing the agent's own
test runs left there can make a scenario pass, and runs `npx tsc --noEmit` and `npm test` there, sandboxed and without
credentials, as `check-references` runs them, with their output in `tsc.log` and `test.log`. When both pass, and the case
has `wrongAnswers`, it empties the directories again and runs `npm test` once more, with the local API server giving
them, with its output in `test.wrong.log`. When `npm test` fails, the
harness probes the APIs the case names, on the local API server, and when one doesn't answer, the evaluation stops, as
it does for another model, since every later run's tests would fail with it.

A run is `correct` when both pass, and its case's [done checks](#done-checks) are met: its `npm test` fails against the
wrong answers, each done pattern passes on what it left, and it left its unchanged paths as they started. It is `incorrect` otherwise, but for a `no-change`, and the
runs that couldn't run.
Those are decided first, whatever the checks say, since an untouched project passes them, and only from what the run's
files say, by whose problem it was:

| Outcome | When | Evidence |
|---|---|---|
| `setup-failure` | The evaluator's set-up stopped the run: the agent's service rejected its credential, or the harness's `npm test` failed because it couldn't reach the local API server | `agent.log` says `401` and `Bad credentials`, or unauthorized, after the agent exited with an error; `test.log` has a failed connection to the local API server's port, and the server got no request from that `npm test`, since its code could print the line too |
| `sandbox-failure` | The agent attempted tool calls, and its sandbox refused its tests or type check, as `sandbox-denials.ts` recognises | `shell.json` has a refusal that keeps them from running, which the agent didn't cause by pointing the project's directories elsewhere |
| `agent-failure` | The agent crashed, exiting with an error the timeout didn't cause, or exited without attempting a tool call, or left a stream that couldn't be read after a crash or a timeout, with no sign of either cause above | The agent's exit code and its stream |

Whatever a run saves, its stream, logs, `shell.json`, reply, diff and the evidence of its failures, has the credentials the
evaluator gave its agent, `KIRO_API_KEY` or `COPILOT_GITHUB_TOKEN`, replaced by `[redacted]`, by value, wherever they
appear. Those are the only credentials a run has; anything else that looks like a token is kept as it is.

Each says in `failure` what stopped the run, and names the file that says so. An agent failure's says that nothing in the
run points to its credential, the set-up or its sandbox, so the agent's own is what's left. Tool calls that fail for
other reasons, such as a command that exited with an error, aren't a failure: an agent that attempted tool calls did the
work, and the run is `correct`, `incorrect` or `no-change`, by what it left. A refusal of other commands, such as of a
mock server the agent wrote to `/tmp`, doesn't stop a run either. The evidence a finding keeps is one line, cut to 300
characters, and the comparison shows it as code. A `result.json` from before
these outcomes, with an `agentFailure`, or a `network-failure`, and no `findings`, is refused by its schema.

A run whose diff changes nothing in the project is a `no-change`, never `correct`, whatever the checks say: the project is
as it started, and its tsc and tests do what they did before the run. The summary and the comparison count it as not correct, and apart. That an agent changed
something isn't that it did what the case asks: checking each case's requested change comes after this.
Its loading passes when it read every skill file its case needs that the packages the project installed ship. For a case
that needs none, it's n/a, whatever the run read, which `loading.read` records: reading a skill the case didn't need
isn't wrong, and the summary counts such reads. A stream names the files it read by the skill's directory and the file's
path in it, whichever package ships the skill. A file the packages don't ship, as a commit from before a skill was
written doesn't, is one the run couldn't have read: the verdict leaves it out, and `result.json` names it next to the
verdict, as `loading.unshipped`. The loading is n/a when the packages ship none of the files the case needs. Before the
runs start, `run` says which cases need skill files none of which the packages ship, and once they're done, which runs
were scored without files the packages don't ship, and which files. Each pattern rule of the specs gets its verdict on
what the run changed: the TypeScript files it added lines to, with those lines, as the diff's hunks count them, and the
project's TypeScript files as the run started, each as the harness's repository of the run has it, so a link the agent
left is no file of the run's, and nothing it points to is read. A judge rule, one without patterns, isn't scored. A run whose agent
made one of the project's `directories` a link out of the working copy couldn't be scored: the harness neither empties
nor checks what the link leads to. `run` refuses to start where the harness can't sandbox its checks, as on Linux, or inside another sandbox.

The results go in `--out`, by default in `integration/skill-evaluator/target/<date and time>/`, which git ignores, a
[results directory](#the-results-format) for each condition, `with-skills/` and `without-skills/`, with the local API
server's log of every run next to them, in `server.jsonl`. Each holds `plan.json`, its condition's runs, with their
places in the schedule of both, the saved lockfile, and each run's `stream.jsonl`, `agent.log`, `diff.patch`,
`shell.json`, `result.json`, `reply.md`, `tsc.log` and `test.log`. Before the first run starts, it saves each
condition's `conditions.json`, what its runs evaluate: the commit the monorepo was at as the packages were packed, and
not where it is, so the results name nobody; and each package's integrity hash, as the saved lockfile installed it,
which tells the build apart even when the monorepo has changes it hasn't committed; whether the packages shipped their
skills, and a hash of the skills they ship, the same in both; the specs' commit, if they're in a repository, and a hash
of each case's request, its prompt, `case.json`, reference solution and project, and of the rules; the template's
commit, in full; the saved lockfile's hash; the local API server's port; each agent's pinned model and version; and the
thresholds of the comparison's verdict. Once the runs have all been tried, or the evaluation stopped or failed, it saves
each condition's `summary.json` and `summary.md`, the statistics of the runs it scored, agent by agent: among them, how
many sent their tests to another host than the local API server, and how many of a case that needs no skill file read
one, neither of which counts against a run. With both conditions, it saves their comparison too, in `comparison.json`
and `comparison.md`: over the case, agent and repeat combinations that ran in both, each agent's correct runs and
conventions with skills and without, the difference in points, n/a where a condition has no run to count, and whether it
loaded the right skills. The comparison flags an agent whose version differs between the conditions, in the runs
compared, as their records have them, and a pinned agent whose models do, since the difference would then be theirs as
much as the skills'. For an agent on `auto`, it reports how many runs answered with each model, in each condition, as
`autoModels`, and in `comparison.md`'s verdict: a run that used several is counted for each, and one that reported none,
or whose stream couldn't be read, as `(not reported)`. It lists the runs whose pair in the other condition didn't run,
as when the evaluation stopped between the two, apart, uncounted. So are the runs that couldn't run: a `setup-failure`
or a `sandbox-failure`, and an `agent-failure` whose agent attempted no tool call, or crashed and left a stream that
couldn't be read. The summary leaves every failure out of the correctness rate, the conventions and the loading, and
counts them apart. A pair of which either run couldn't run isn't a paired run, since the one that did run has nothing
to be compared with, and the comparison lists both apart. An agent whose runs all failed that way has no pair, and is
too small to decide.

They aren't ignored, though. The comparison's **Failures to look into** section lists each `setup-failure` and
`sandbox-failure` run, in either condition, paired or not, and each run that was scored though its sandbox refused
commands or blocked requests, which `run` reports as it goes: the run, its agent and case, the cause and the evidence,
which is the refused command, the blocked host or the error line, with the file of the run's directory it came from.
It groups the runs by cause, with counts, so that a measurement shows at a glance whether the sandbox or the set-up
needs changing. `comparison.json` has the same, as `failuresToLookInto`, with all the evidence, where the markdown names
the first three pieces of each run. `run` names the section in its log when it has entries. Read it after every
measurement, to decide on changes to the sandbox, the projects or the way runs are set up, before you take the
verdict for what the skills do:

| Cause | Where it's decided | Look into |
|---|---|---|
| The agent's service rejected its credential | `agent.log` | The credential the agent's environment gets |
| Tests couldn't reach the local API server | `test.log` for `npm test`; the stream for the agent's own tests | The server, its port and the sandbox's network policy |
| The sandbox refused the agent's tests or type check | `shell.json` | The sandbox's readable and writable paths |
| The sandbox refused the agent's other commands | `shell.json` | Whether the agent needed what it asked for, such as a temporary directory |
| The sandbox blocked requests to other hosts | `shell.json` | Whether the project's tests can name a host that isn't the local API server's |

The comparison ends with a verdict on each agent, and one overall, over every agent's paired runs together, their counts
added up: `pass`, `fail` or `too small to decide`. It's too small to decide with fewer than `minPairs` pairs of runs, of
the same case, agent and repeat in both conditions and both scored, so a pair with a run that an agent failure left out of the
shares stays listed, but doesn't count towards the minimum, and, where it would pass, when fewer than `minPairs` runs with
skills were scored on loading, or an agent's version differs between the conditions, in the runs compared, or a pinned
agent's models do, since the difference may then be theirs, overall when any agent's do; `comparison.json` and
`comparison.md` say why, as each verdict's `undecided`. A verdict that fails a criterion fails, whatever else is
undecided. Otherwise it passes when, over the paired runs:

- **Loading** passes in at least `minLoadingPercent`% of the runs with skills it was scored on: those whose case needs a
  skill file the packages ship, but for the runs that couldn't run, and those whose stream couldn't be read. With fewer than
  `minPairs` such runs, as when the packages ship none of the files the cases need, there's too little to say whether
  the skills load, and the verdict is too small to decide, not failed
- **No fewer runs are correct** with skills than without, by count, among the paired runs, which leave out those that couldn't run
- **The pattern rules pass**, as a share of the times they apply, no more than `conventionsAllowancePoints` points less
  often with skills than without. Where none applied without skills, there's nothing to compare with, and this passes;
  where none applied with skills, but some did without, it fails

It fails otherwise, naming each criterion that failed, and by how much. `run` says the verdict once the runs are done,
but it's a finding, not an error: `run`'s exit code doesn't depend on it.

## The local API server

The template's scenarios call the math.js API, and cases may call the Frankfurter API. A public API can be slow
enough for the template's scenarios to hit Mocha's 5 second timeout, so the checks and the runs call a local
stand-in instead, `server/server.ts`, a plain Node.js HTTP server on `127.0.0.1`:

- **The math.js API v4**: `GET /v4/?expr=&precision=` answers with the result, or status 400 and the error, as
  `text/html`; `POST /v4` with `{ expr, precision }` answers with `{ result, error }` as JSON. It evaluates the
  expressions with the `mathjs` package, pinned in `package.json`, and says `Error: ` and math.js's message for any
  error, so its answers match `api.mathjs.org`'s, with its status codes and content types
- **The Frankfurter API v1**: `GET /v1/latest?base=&symbols=` answers in Frankfurter's format, with fixed rates and
  a fixed date, so the scenarios' results don't change from one run to the next

While a case's wrong answers are set, the server answers the requests they name with the wrong answer, and logs them with
`"wrong": true`, which is how the harness knows its tests were given one. The harness sets them in a file next to the
server's log, `wrong-answers.json`, which the server reads on each request, and removes it afterwards, so the server's
other answers, and everything it answers while there's no file, are the right ones. See [Done checks](#done-checks).

A `POST /v4` without `expr` gets a 400 and `api.mathjs.org`'s error, as `text/html`, with a hint about the content
type for an empty object or list only. One that isn't a JSON object or list sent as `application/json` gets a 400 and
the error page of `api.mathjs.org`'s Express app. An error in a handler gets a 500, so one request can't stop the
server for the others.

The agents' code sends the server its expressions, so it bounds them. It evaluates each in a process of its own, which is
stopped, and replaced, after 10 seconds or 256 MB, and answers with `Error: ` and the limit that was exceeded; it takes
expressions of up to 1000 characters, 50 to a request, and a body of up to 100 kB, and answers with results of up to
100,000 characters each; and it disables the math.js functions that change what later expressions do, such as `import` and `createUnit`. It answers only requests for `127.0.0.1` or
`localhost` on its port, with a 403 for any other `Host`, so a web page the user's browser has open can't reach it
through another name that resolves there, and sends no CORS headers. It starts with `PATH` and `HOME` only, none of the
host's credentials. When it exits while an evaluation runs, `run` stops, and names the run it affected and those it
didn't start.

`check-references` starts one for each case, in a process of its own, since the checks block the harness's own
event loop, and it logs every request to the case's `server.jsonl`. Every server listens on the same port,
`apiServer.port` in `config.json`, 4170 by default, so the URLs a reference names are the same for every case. When
something else listens on that port, the check refuses to start, before it prepares anything, and says which port it
is. A project points its test script, and the commands in its README, which an agent runs a single spec by, at the server
with a replacement of each file in its `project.json`, of `BASE_API_URL=http://api.mathjs.org/v4/` by
`BASE_API_URL={{mathjs}}`.

To check the server's answers against the public APIs, run this from your own terminal, where they're reachable:

```bash
node server/compare.ts
```

It compares the status, content type and body of the requests the template's scenarios make, and of their errors.

## The results format

`run` writes its results in this format. An evaluation holds a results directory for each condition it ran, and the
comparison of the two. A results directory holds the runs of one condition: one build of the packages, with or without
their skills:

```
<evaluation>/
├── server.jsonl         the local API server's log, of every run, in either condition
├── comparison.json  comparison.md
└── with-skills/  without-skills/

<results>/
├── plan.json            the runs: [{ id, agent, case, repeat, order }], order being each run's place in the schedule
├── conditions.json      what the runs evaluated
├── lockfiles/<template>/package-lock.json
├── summary.json  summary.md
└── runs/<id>/
    ├── result.json      the run
    └── stream.jsonl  agent.log  diff.patch  shell.json  reply.md  tsc.log  test.log  test.wrong.log
```

`src/results/schemas.ts` defines each file as a zod schema, and every field is required: a value only some runs have is
a list, or `null` with a meaning, such as `usage.tokens` for an agent that reports none. A run's `result.json` has its
outcome and its checks' exit codes; its `trace`, what the agent's stream says it did, with the skill files it read; its
`usage`, in the units its agent reports; its `loading`, a verdict over the skill files the case needs that the packages
ship, with those they don't in `loading.unshipped`, n/a where the case needs none, where they ship none of them, or
where the stream couldn't be read, and so has no `trace`; its `verdicts`, rule by rule; and its `done`, the verdict of
its tests against the case's wrong answers, n/a for a case without any or a run whose tests didn't get that far, and
that of each of its done patterns. A run's `failure` says why it
couldn't run, and its `findings` list what its files say went wrong around it, by cause, with the evidence and the file it
came from, even in a run that was scored, which the comparison's failures to look into are made of. The scenarios' APIs
are the local API server's, which stops the evaluation when it doesn't answer, so every run's `testAttempts` is 1 and its
`unreachable` empty. A file that doesn't pass its schema is refused,
with each problem named by its path and the file. The summary reports each agent's statistics.

## The event streams

The parsers read each agent's stream of events, in `src/streams.ts`, for what the agent did: its tool calls, the skill
files it read, the models it used and what it reports it used. `spec/fixtures/` holds recorded streams, trimmed: message
chunks, the deltas of Copilot's tool calls, its encrypted reasoning and Kiro's session updates other than its usage
dropped, and tool outputs and file contents replaced with `[trimmed]`. In `copilot-cli.auto-mode.jsonl`, Copilot's
encrypted ID of each model call, which it writes as `apiCallId`, and again as the next call's `previousResponseId` and
in a usage checkpoint's `model_call_id`, is redacted as `[redacted: generic-api-key]`: nothing reads them, and gitleaks
takes them for keys. `copilot-cli.tests-call-no-api.jsonl` keeps the output of its test calls, whose results its specs
read, and has its IDs redacted the same way. `copilot-cli.synthetic.jsonl` is written by hand, in the shapes of the
recorded events.

A skill file counts as read whichever way the agent reads it: with a file-reading tool (Kiro's `read_file`, Copilot's
`view`), with a shell command that prints its contents (`cat`, `head`, `tail`, `less`, `more`, `bat` or `sed -n`), or,
for a `SKILL.md`, with the agent's skill tool. Listing or testing a file doesn't count, and neither does a call that
failed or was denied. `src/shell-command.ts` reads a shell command's words and paths, as each `cd` before them moves
them, as a shell would.

## Known issues

Each is to be fixed with a failing spec first:

- **A process an agent started that left its process group, with `setsid`, outlives the agent.** Nothing stops it,
  and the harness doesn't check what it did: if the agent's sandbox lets it write in `<work>`, it can change the
  harness's repository of its run, so the diff misses what the agent changed, or shows what it didn't, or the
  harness's git reads configuration it planted; the prepared project the runs copy, so later runs start from what it
  left; `<work>/runs`; npm's cache, in `<work>/npm-cache`; and the packages' tarballs, in `<work>/tarballs`, which the
  project's manifest points at. The harness relies on the agents' sandboxes to keep them out of `<work>`, and doesn't
  check that they do
- **A process the harness's tsc or npm test started outlives the check.** The checks run the agent's code, and only
  the check itself is waited for, and stopped at its timeout, not what it started, which keeps the check's sandbox:
  it can write in the working copy, and the checks' `TMPDIR`, while later runs go on, and it could replace the working
  copy with a link, which the harness doesn't check for: it could change what a later check of the same run finds. The
  checks should stop their process group, as the agents' runs do
- **There's no deadline once the agent exits while a child keeps its output open.** The run's timeout stops when the
  agent exits, and a child that left its process group can hold the pipes open, though the harness stops the group.
  The harness should keep the timer running until the output closes
- **Kiro's parser keeps only the last model the stream reports,** and its `modelAnswered` means the session started,
  not that a model answered
- **Preparing the project runs its dependencies' install scripts as you, with your `HOME`.** They don't get the
  credentials your environment holds, but they can read your files, such as the tokens in `~/.npmrc`. Another `HOME`
  wouldn't stop them: Node.js's `os.userInfo()` gives them yours. The commands that prepare a project should run in a
  sandbox that keeps them out of your home directory
- **npm adds the `node_modules/.bin` of every directory above the project to `PATH`.** With a `--work` in your home
  directory, they're in it too, and one reached through a link could stop node's lookup with `spawn EPERM` again. Each
  run's shell commands write in its working copy, and in its own `HOME`, `TMPDIR` and npm's cache, which the agents'
  settings allow wherever `--work` is, but `run` should refuse a `--work` in your home directory
- **Node.js from a version manager's shims, such as asdf's, mise's or Volta's, likely won't start in Kiro's runs.** A
  shim finds its installations through `HOME`, which is the run's own, in data directories in your home, which Kiro's
  sandbox closes. `run` lets shell commands read only the shim's own directory, and reports the runs that can't start
  a process. nvm, fnm, Homebrew and the official installers put `node` itself on `PATH`
- **Paths are compared as they're spelled, letter for letter,** though macOS's filesystem doesn't tell `/Users` from
  `/users`. A `PATH` directory in your home directory spelled in another case is kept, and a tool directory spelled
  that way could name your home directory itself
- **The system's directories the agents' `PATH` keeps are a fixed list.** In a block-mode Kiro session on macOS,
  each of them is readable, but `/usr/local/sbin`, which isn't there on every Mac, and a missing command reads
  `command not found`; on Linux they haven't been checked. A command in another directory, such as Homebrew's
  `/opt/homebrew/bin` or Linux's `/snap/bin`, isn't on the agents' `PATH`, unless it's one of the tools. That's so for
  Copilot too, though its sandbox lets shell commands read every directory on `PATH`
- **One blocked host in a run's tests excuses the run's lack of requests.** A run whose tests went to another host in
  one call, and couldn't reach the local API server in another, is named as having sent its tests elsewhere, rather
  than failing
- **Each run's `HOME` keeps the agents' own installs.** Kiro unpacks about 300 MB into it, and Copilot about 250 MB,
  and the homes stay in `<work>` after the runs
- **A refusal in a shell call that runs the tests counts as theirs unless another command in it names what was
  refused.** So `git status && npm test`, refused `~/.gitconfig`, which no command names, makes `run` fail, as does a
  refusal that names no path, or a relative one, which may be in the working copy, or not
- **An agent can start a mock server of its own on the local API server's port.** Its listen fails, since the harness's
  server holds the port, and its tests reach the harness's server, so the run's results show the harness's answers,
  not those of the mock the agent meant to check its tests against. The server's log doesn't say which process made a
  request, and the run's isn't named for it
- **Whether Kiro's sandbox opens the run's own `TMPDIR`, as its environment names it, rather than the system's, hasn't
  been checked in a run.** On Linux, where the system's temporary directory is shared, each run's `TMPDIR` has a name
  another user could guess, and could take first; it should be made with `mkdtemp`
- **Whether Copilot's sandbox keeps `/tmp` closed hasn't been checked.** Its settings name the run's own `HOME`,
  `TMPDIR` and npm's cache as writable, but its defaults may open other temporary directories
- **The checks are only sandboxed on macOS.** On Linux, `tsc` and `npm test` only run given `--unsandboxed`, with your
  access to your files and the network. Linux needs a backend of its own, such as bubblewrap, as another
  `ChecksSandbox` in `sandbox.ts`, whose specs CI's Linux job would run
- **`spec/child-processes.spec.ts`'s specs of a daemon and its output fail now and then when the machine is busy,**
  and pass when run again. "collects what it prints, says which output printed each chunk, and stops it", under
  `startDaemon`, expects each of the daemon's writes to arrive as a chunk of its own. A pipe doesn't promise that, so
  the spec should compare each stream's output joined, not the chunks

## Developing the harness

From the monorepo's root, `make INTEGRATION_SCOPE=skill-evaluator integration-test` type checks the harness and runs
its specs, and `make lint` lints it with the rest of the monorepo. During development, from
`integration/skill-evaluator/`:

```bash
npx tsc --noEmit
npx vitest run spec/streams.spec.ts
```

The specs replay recorded event streams, in `spec/fixtures/`. The specs that run commands under `sandbox-exec`, under
`sandboxed > under sandbox-exec` in `spec/runs.spec.ts`, are skipped where it can't start: on Linux, and inside
another sandbox, such as a coding agent's. The specs that need a port, which start the local API server, or a server of
their own, on 127.0.0.1, are under `needing a port`, and are skipped where a process can't listen, as in a coding
agent's sandbox. The rest of the local API server's specs, of its answers, call its request handler, `createHandler`
in `server/server.ts`, with a request and a response of their own, so they run there too.

CI runs the specs on every pull request, on Linux and on macOS, in the `test-integration-skill-evaluator` job of
`.github/workflows/main.yaml`, with the compiled packages the compile job made, outside the Playwright container the
other integration jobs run in. On macOS, the job fails if any spec is skipped, so the `sandbox-exec` specs
can't stop running there unnoticed. On Linux, it fails if any spec other than those is skipped. Both read vitest's
JSON report, which `pnpm test` writes to `target/vitest.json`, with `bin/check-skipped-specs.ts`:

```bash
pnpm test
pnpm run check-skipped                                               # as on macOS
pnpm run check-skipped --may-skip 'sandboxed > under sandbox-exec'   # as on Linux
pnpm run check-skipped --may-skip 'sandboxed > under sandbox-exec' --may-skip 'needing a port'   # where a process can't listen
```
