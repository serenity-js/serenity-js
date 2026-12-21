# The framework's specs

What should an agent do with the skills `@serenity-js/core` and `@serenity-js/mocha` ship? These specs say, in a
form the skill evaluator can run: each case is a request an agent gets in a project, and each rule is a convention the
skills teach, with a pattern that checks it in the agent's change. The evaluator's
[readme](../readme.md#specs-directories) describes the format in full.

- `cases/<case>/`: `prompt.md`, the request; `case.json`, with the `project` it starts from, the `rules` it
  exercises, the skill files an agent has to read for it, as `<package>/<skill>/<path>`, and the APIs its scenarios
  call; and `expected/`, its reference solution, which `check-references` makes sure passes, and fails once its
  `// wrong:` marker makes its expected value wrong. `8-control` is a control: a change that needs no skill
- `projects/<project>/`: the template a case starts from, at a pinned commit, and what's laid over it: a `fixture/`,
  the `replacements` that point its tests at the local API server, and the `directories` its tests write to
- `rules/<rule>/`: a `README.md`, whose frontmatter names the skill section the rule comes from, and which is all a
  judge rule has: it's documented, and the cases that exercise it name it, but nothing scores it, since there's no judge
  yet, so it has no examples either. Their examples come back with a judge: they're in the history, in the parent of
  the commit that removed them. A pattern rule has, besides the README,
  its `pass/`, `fail/` and `n-a/` examples, `rule.yml`, an ast-grep rule that finds violations, and `applies.yml`, one
  that finds the code the rule applies to; `validate` scores each of its examples

## Following the project

An agent that changes existing code is asked to fit in with it. So a rule whose frontmatter has `followsTheProject`
doesn't fail a change for what the project already did:

- `followsTheProject: file` ignores a violation in a file that had one before the change, on a line the change
  didn't add
- `followsTheProject: project` ignores every violation when any file had one before the change

Its README says what that means for the rule, as `scenario-names` does for a name written the way the names around
it are.

## Checking a change

From `integration/skill-evaluator/`:

```bash
pnpm run eval validate specs            # the format, every pattern rule's examples, scored, and which rules aren't scored
pnpm run eval check-references specs --out target/references   # on macOS, with the packages compiled
```
