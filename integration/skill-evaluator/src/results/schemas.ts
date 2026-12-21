// The results format: the files of a results directory, which holds the runs of one condition, as zod schemas, with
// their types inferred from them. Every field is required: a value only some runs have is a list, or null with a
// meaning, never an optional field. results-directory.ts says where each file is.

import { z } from 'zod';

import { AGENTS } from '../agents/index.ts';
import { CAUSES, FINDING_FILES } from '../failures.ts';
import { APIS, type Outcome } from '../outcome.ts';
import { isSafeName } from '../working-copy-paths.ts';

export const OUTCOMES = [ 'correct', 'incorrect', 'setup-failure', 'sandbox-failure', 'agent-failure', 'no-change' ] as const satisfies readonly Outcome[];
export const VERDICTS = [ 'pass', 'fail', 'n/a' ] as const;

const aString = z.string({ error: 'a string' });
const aBoolean = z.boolean({ error: 'true or false' });
const aNumber = z.number({ error: 'a number' });
const aCount = z.int({ error: 'a whole number' }).min(0, { error: 'a whole number, 0 or more' });
const aRepeat = z.int({ error: 'a whole number' }).min(1, { error: 'a whole number, 1 or more' });
const strings = z.array(aString, { error: 'a list' });

/** A name the harness joins onto a directory: a run's ID, a case's or a rule's name */
const name = aString.refine(isSafeName, { error: 'a name, without a slash, and not . or ..' });
const agentId = z.enum(AGENTS, { error: `one of ${ AGENTS.join(', ') }` });
const verdict = z.enum(VERDICTS, { error: `one of ${ VERDICTS.join(', ') }` });
const outcome = z.enum(OUTCOMES, { error: `one of ${ OUTCOMES.join(', ') }` });
const sha256 = aString.regex(/^sha256:[\da-f]{64}$/, { error: 'a SHA-256, as sha256:<64 hex digits>' });
const commit = aString.regex(/^[\da-f]{40}$/, { error: 'a commit, as 40 hex digits' });
const port = z.int({ error: 'a port, 1 to 65535' }).min(1, { error: 'a port, 1 to 65535' }).max(65_535, { error: 'a port, 1 to 65535' });

/** A run, as the plan has it, with its place in the round's schedule, across its conditions */
export const PlannedRun = z.strictObject({ id: name, agent: agentId, case: name, repeat: aRepeat, order: aRepeat }, { error: 'an object' });
export type PlannedRun = z.infer<typeof PlannedRun>;

export const Plan = z.array(PlannedRun, { error: 'a list' });

const Exit = z.strictObject({ exitCode: z.int({ error: 'a whole number' }) }, { error: 'an object' });

export const Tokens = z.strictObject({ input: aCount, cacheRead: aCount, cacheWrite: aCount, output: aCount }, { error: 'an object' });

export const AutoMode = z.strictObject({ chosenModel: aString, availableModels: strings }, { error: 'an object' });

/** What the agent reports it used: each agent fills its own units, and leaves the rest null */
export const Usage = z.strictObject({
    credits: aNumber.nullable(),            // Kiro
    premiumRequests: aNumber.nullable(),    // Copilot
    nanoAiu: aNumber.nullable(),            // Copilot, as its last usage checkpoint reports it, unconverted
    costUsd: aNumber.nullable(),
    tokens: Tokens.nullable(),              // null where the stream reports none, as Kiro's doesn't
}, { error: 'an object' });

export const SkillRead = z.strictObject({ file: aString, via: z.enum([ 'read', 'skill-tool', 'shell' ], { error: 'one of read, skill-tool, shell' }) }, { error: 'an object' });

/** The pattern rules' verdicts on a run, one for each rule at most */
const Verdicts = z.array(z.strictObject({ rule: name, verdict, evidence: strings }, { error: 'an object' }), { error: 'a list' })
    .superRefine((verdicts, context) => verdicts.forEach(({ rule }, index) => {
        if (verdicts.findIndex(other => other.rule === rule) < index) {
            context.addIssue({ code: 'custom', path: [ index, 'rule' ], input: rule, message: 'a rule no other verdict of the run names' });
        }
    }));

/** What a run's agent's sandbox refused its shell commands, as SandboxDenial's toJSON has each */
export const SandboxDenials = z.array(z.strictObject({
    command: aString,                                   // the shell command, as the agent ran it
    line: aString,                                      // the line of its output that says what was refused
    keepsChecksFromRunning: aBoolean,                   // it was refused in the project's tests or type check
}, { error: 'an object' }), { error: 'a list' });
export type SandboxDenials = z.infer<typeof SandboxDenials>;

/** What a run's agent did in its shell that its results are told by, in runs/<id>/shell.json */
export const ShellRecord = z.strictObject({
    testCommands: strings,                              // the shell calls that ran, or tried to run, the project's tests, none when the agent didn't
    testsRan: aBoolean,                                 // one of them printed mocha's or Serenity/JS's results, as evidence its tests ran
    apiRequests: aCount,                                // the requests the agent's commands made of the local API server
    testsSentTo: strings,                               // the hosts other than the local API server the tests were sent to, which the sandbox blocked
    // the variables the agent's calls pointed elsewhere, at paths the sandbox refused, before their tests' commands
    overrides: z.array(z.strictObject({ variable: aString, path: aString }, { error: 'an object' }), { error: 'a list' }),
    sandboxDenials: SandboxDenials,                     // what the agent's sandbox refused its shell commands
}, { error: 'an object' });
export type ShellRecord = z.infer<typeof ShellRecord>;

/** What a run's files say went wrong around it: the cause, the line, command or host that says so, and the file of the run's directory it's in */
const Finding = z.strictObject({
    cause: z.enum(CAUSES, { error: `one of ${ CAUSES.join(', ') }` }),
    evidence: aString,
    file: z.enum(FINDING_FILES, { error: `one of ${ FINDING_FILES.join(', ') }` }),
}, { error: 'an object' });

/**
 * What a case's done checks say of a run: its tests' verdict against the wrong answers, n/a for a case without any and
 * for a run whose tests didn't get that far, with the exit code of that npm test and how many requests the server
 * answered wrongly in it; and each done pattern's verdict on what the run left
 */
const Done = z.strictObject({
    wrongAnswers: z.strictObject({
        verdict,                                        // pass when the tests failed against the wrong answers, fail when they still passed
        why: aString,
        exitCode: z.int({ error: 'a whole number' }).nullable(),    // null when they weren't run
        answeredWrongly: aCount,
    }, { error: 'an object' }),
    patterns: z.array(z.strictObject({ description: aString, verdict, evidence: strings }, { error: 'an object' }), { error: 'a list' }),
}, { error: 'an object' });

export const RunRecord = z.strictObject({
    id: name, agent: agentId, case: name, repeat: aRepeat,
    outcome,
    failure: aString.nullable(),                        // why the run couldn't run, whose problem it was, for a setup, sandbox or agent failure
    findings: z.array(Finding, { error: 'a list' }),    // what the run's files say went wrong around it, even in a run that was scored, to look into
    agentExitCode: z.int({ error: 'a whole number' }), timedOut: aBoolean, durationMs: aNumber,
    tsc: Exit, test: Exit, testAttempts: aRepeat,
    unreachable: z.array(z.enum(APIS, { error: `one of ${ APIS.join(', ') }` }), { error: 'a list' }),
    // null for a failure whose stream couldn't be read, which says nothing of what the agent did
    trace: z.strictObject({
        agentVersion: aString, models: strings, modelAnswered: aBoolean, modelUnreported: aBoolean,
        autoMode: AutoMode.nullable(),                  // Copilot's choice, with a pin of "auto"
        completedToolCalls: aCount, attemptedToolCalls: aCount, shellCommands: strings,
        skillReads: z.array(SkillRead, { error: 'a list' }),
        streamCutOff: aBoolean,                         // the stream's final line was cut off, and left out
    }, { error: 'an object' }).nullable(),
    usage: Usage,
    // over the skill files the case needs that the packages ship, `needed`, with those they don't in `unshipped`, as
    // <package>/<skill>/<path>, which the run couldn't have read; n/a where the case needs none, whatever the run
    // read, where the packages ship none of those it needs, and where the run's stream couldn't be read
    loading: z.strictObject({ verdict, why: aString, needed: strings, read: strings, missing: strings, unshipped: strings }, { error: 'an object' }),
    verdicts: Verdicts,
    done: Done,
    environment: z.strictObject({
        agent: strings,                                 // the names of the variables the agent's environment held, not their values
        checksSandboxed: aBoolean,
        serverRequests: z.strictObject({ agent: aCount, checks: aCount }, { error: 'an object' }),
        testsSentTo: strings,                           // the hosts other than the local API server the agent's tests were sent to, as in shell.json
    }, { error: 'an object' }),
}, { error: 'an object' });
export type RunRecord = z.infer<typeof RunRecord>;

const integrities = z.record(aString, aString, { error: 'an object' });

/** The packages the runs installed: the monorepo's commit they were packed at, and each installed tarball's npm integrity hash */
export const PackagesRecord = z.strictObject({ commit, tarballs: integrities }, { error: 'an object' });

/** What the comparison's verdict needs to pass, as config.json sets it, and conditions.json records it */
export const VERDICT_THRESHOLDS = {
    // the fewest pairs of runs, of the same case, agent and repeat in both conditions, a verdict is decided on
    minPairs: z.number({ error: 'a whole number, 1 or more' }).refine(value => Number.isInteger(value) && value >= 1, { error: 'a whole number, 1 or more' }),
    // the share of the runs with skills whose case needs a skill file the packages ship whose loading passes, in percent
    minLoadingPercent: z.number({ error: 'a percentage, 0 to 100' }).refine(value => value >= 0 && value <= 100, { error: 'a percentage, 0 to 100' }),
    // how many points less often the runs with skills may pass the pattern rules that apply than those without
    conventionsAllowancePoints: z.number({ error: 'a number of points, 0 to 100' }).refine(value => value >= 0 && value <= 100, { error: 'a number of points, 0 to 100' }),
};
export type VerdictThresholds = z.infer<z.ZodObject<typeof VERDICT_THRESHOLDS>>;

/** What the runs of a results directory evaluated */
export const Conditions = z.strictObject({
    packages: PackagesRecord,
    skills: z.strictObject({
        shipped: aBoolean,                              // false for the condition without skills
        hash: sha256,                                   // of the skills the packages ship, or would
    }, { error: 'an object' }),
    specs: z.strictObject({
        commit: commit.nullable(),                      // null when the specs directory isn't in a repository
        cases: z.record(name, z.strictObject({
            request: sha256,                            // the prompt, case.json, expected/ and the project
            rules: sha256,                              // what scored the rules
        }, { error: 'an object' }), { error: 'an object' }),
    }, { error: 'an object' }),
    templates: z.record(aString, commit, { error: 'an object' }),        // repository → commit
    lockfiles: z.record(name, sha256, { error: 'an object' }),           // template → its saved lockfile's hash
    apiServer: z.strictObject({ port }, { error: 'an object' }),
    agents: z.partialRecord(agentId, z.strictObject({ model: aString, version: aString }, { error: 'an object' }), { error: 'an object' }),
    verdict: z.strictObject(VERDICT_THRESHOLDS, { error: 'an object' }),    // what the comparison's verdict was decided by, as config.json set it
}, { error: 'an object' });
export type Conditions = z.infer<typeof Conditions>;
