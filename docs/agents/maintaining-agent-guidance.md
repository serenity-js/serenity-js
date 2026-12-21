# Maintaining the Agent Guidance

The agent guidance captures what the code doesn't make obvious: conventions, architecture decisions, commands and the
mistakes that cost someone time. It's written for AI agents and contributors alike, and it works with any agent that
reads `AGENTS.md` and Agent Skills.

## Where guidance lives

| Location | Loaded | Holds |
|---|---|---|
| `AGENTS.md` | In every session | The index: structure, commands, workflow and the rules that always apply. At most 150 lines |
| `CLAUDE.md` | In every Claude Code session | A pointer to `AGENTS.md`, nothing else |
| `docs/agents/*.md` | When `AGENTS.md` sends an agent there | Detailed conventions that apply across packages |
| `.agents/contributing-skills/<name>/` | When the skill's `description` matches the task | What a contributor needs to change one area of the code |
| `packages/<package>/skills/<name>/` | Shipped with the package; linked here too | What users of the package need to know |

`AGENTS.md` lists every document and skill, and says when to read it. When you add, rename or remove one, update
that list in the same pull request.

Every fact lives in one place. If two documents need it, one of them links to the other.

## How skills reach your agent

Agents only discover skills in their own skill directories. The root package's `postinstall` script runs
`bin/link-skills.ts` whenever `pnpm install` installs or changes dependencies, as in a fresh clone or in CI. It links
every skill in `.agents/contributing-skills/` and `packages/*/skills/` into `.agents/skills/`, `.claude/skills/` and
`.kiro/skills/`. Those directories are generated and gitignored, so each skill has one source.

pnpm skips `postinstall` when the dependencies are already up to date, so run `pnpm link-skills` yourself after
adding, renaming or removing a skill, or switching to a branch that does. It adds the missing links and removes the
ones whose source is gone. It links nothing until every skill follows the rules below, so a broken skill also fails
`pnpm install` in a fresh clone or in CI. On Windows, the links are directory junctions, which need no extra
permissions.

## Writing a skill

- **The directory name is the skill's `name`.** Names are unique across the repository. Contributor skills
  start with `serenity-js-contributing-`, and framework skills with `serenity-js-`.
- **The `description` decides when the skill loads.** Say what the skill covers, then when to use it:
  "Use when changing packages/web, …". Name the task, not just the package.
- **`SKILL.md` stays focused.** Move detail an agent only sometimes needs into `references/*.md`, and tell the
  reader in `SKILL.md` when to read each one.
- **Links are relative**, and `pnpm lint` checks that every one of them resolves, including links to headings,
  in `AGENTS.md`, `docs/agents/` and the skills.

## Writing a skill a package ships

Framework skills, in `packages/<package>/skills/<name>/`, are published with the package and installed into users'
projects, so they follow a few more rules:

- **They're for users of the package.** Describe how to use its public API, not how it's implemented; that belongs
  in a contributor skill.
- **Refer to other skills by name, not by link.** Agents reach installed skills through links in their skill
  directories, so a relative link to another skill's files may lead outside the project. A skill may only refer to
  skills of its own package, or of a package it depends on. `link-skills` checks both, and refuses relative links
  to other skills' files.
- **Every TypeScript example compiles.** The package's `test:skills` script, part of its `test`, type-checks each
  `typescript`, `ts` and `tsx` code block on its own against the compiled package, with `typescript-docs-verifier`,
  in `SKILL.md` and in the skill's supporting files alike. Write examples that import what they use, and declare
  what they don't show. Tag a fragment that can't compile on its own with another language, such as `text`.
- **They're released with the package.** A new skill is `feat(<package>)` and a change to one is `fix(<package>)`;
  see [commit-conventions.md](commit-conventions.md#skill-changes).
- **A package with skills runs the shared script.** Its `test:skills` script is
  `node --import tsx ../../bin/test-skills.ts`, which `test:no-coverage` runs, like `@serenity-js/core`'s. The script
  finds every Markdown file under the package's `skills/`, so new skills and supporting files need no change to it.
- **A package with skills is checked for being published by the skill evaluator's specs.** They pack the packages with
  `pnpm pack` and check that each tarball holds every file under the package's `skills/`, so a `files` field or an
  `.npmignore` can't drop them. Add a new package that ships skills to `PACKAGES_WITH_SKILLS` in
  `integration/skill-evaluator/src/project.ts`, which that spec and the evaluator's projects read.

### How a package lays out its skills

[`@serenity-js/core`'s `serenity-js-screenplay`](../../packages/core/skills/serenity-js-screenplay/SKILL.md)
is the example to copy.

```text
packages/<package>/skills/serenity-js-<name>/
├── SKILL.md
└── references/
    └── <kind-of-work>.md
```

`link-skills` and `test:skills` check the rules above. The rest of this section is convention, which review enforces.

- **One skill per area of a package,** published with it. Name it after the work it helps with, not only after the
  package or the pattern: since Codex CLI 0.176.0, Codex sees a skill's name but not its description, so a name that
  says what the skill is for is what gets it picked.
- **The `description` is at most 1024 characters, and is written for people first,** since
  [serenity-js.org](https://serenity-js.org/handbook/integration/ai-agents/) shows it in its table of available
  skills. Its first sentence says what the skill is. Its second sentence starts "Use when" and
  - names the kinds of change that should load the skill: adding, fixing, extending, renaming, deduplicating,
    debugging, refactoring
  - names the project signal: a project that uses `@serenity-js/*` modules
  - covers small changes, such as adding one more scenario or check
  - says the skill applies even when the request doesn't mention Serenity/JS
- **`SKILL.md` has four parts:** an overview; "Read the files for your change before you start", with one instruction
  per kind of change that names every file in `references/` that change needs, and says the reading isn't optional,
  even for a one-line change; the rules for every change; and one compiled example of how the building blocks fit
  together.
- **`references/` holds one file per kind of work,** one level deep, linked with relative links. Never link to another
  skill's files; [refer to the skill by name](#writing-a-skill-a-package-ships).
- **A package that ships skills has no `install`, `preinstall` or `postinstall` script, and no `binding.gyp`.**
  `pnpm approve` approves a package's builds as well as its skills, and the build of serenity-js.org refuses a
  package with either.
- **Don't name or list skills in the package's README or in other user-facing documentation.** The index in
  `AGENTS.md` is the exception. Link to
  [AI coding agents](https://serenity-js.org/handbook/integration/ai-agents/), which lists them from the published
  packages, as the [`@serenity-js/core` README](../../packages/core/README.md#ai-coding-agents) does.

### Adding a file, or a skill

Add a file to `references/` when the work is the same area and an agent would load it for the same reasons as the
skill's other files: a new kind of building block, or a topic that only some changes need. Add a skill when the work
belongs to another area of the package, so that its description names other changes and needs its own wording.

### Measuring a change to a skill

Run [the skill evaluator](skill-evaluator.md), with and without skills, before a pull request merges that adds a skill
or changes a description or which `references/` files `SKILL.md` sends an agent to. Put the results in the pull
request. Include cases the change wasn't written for, so the measurement isn't tuned to the cases it was written
against, and for a new skill, add cases to the evaluator's `specs/`. Its
[readme](../../integration/skill-evaluator/readme.md#running-the-agents) says how to run it, from
`integration/skill-evaluator/`.

## Capturing what you learn

When something non-obvious costs you time, record it where the next person will be when it matters. A lesson in
a shared file either loads in every session or, more often, isn't there when it's needed. A lesson in the skill for
its area loads exactly when an agent works on that area.

1. **Add it to the Gotchas of the area it concerns**, in the same pull request as the change that taught it.
   The HTML reporter's are in its skill's [references/gotchas.md](../../.agents/contributing-skills/serenity-js-contributing-html-reporter/references/gotchas.md); elsewhere, use an "Implementation Gotchas"
   section of the skill or document.
2. **If no skill covers the area, that's the signal to create one.** There's no general inbox.
3. **Write the rule in the heading, then why.** "`isPresent()` and `isVisible()` aren't interchangeable",
   followed by what went wrong and what to do instead. Keep it to a few sentences.
4. **Retire lessons the code has made obsolete.** When a lint rule, a type or a test prevents the mistake,
   delete the lesson. When it turns into a convention that applies widely, move it into the relevant document.

## When to update the guidance

- A convention was unclear and led to a wrong implementation
- A pattern should be followed consistently from now on
- Commands, paths or tooling changed
- An example is out of date and led someone astray
- A package was added, renamed or removed

Propose the change with its reason ("this led to X because Y"), and check that the examples still match the code.

## What belongs here

Project-specific conventions, architecture decisions and their rationale, commands with their common variations,
and patterns to follow consistently.

Not generic TypeScript knowledge, nor what `README.md` or `CONTRIBUTING.md` already say: link to them instead.
Step-by-step tutorials belong in the Serenity/JS Handbook on serenity-js.org.

## Good guidance is

- **Opinionated:** it says what to do, not every possible option
- **Concise:** reference material, not essays
- **Accurate:** its examples match the code
- **Durable:** it changes when conventions change, not with every commit
