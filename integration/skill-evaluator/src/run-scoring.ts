// A run's scoring, once its agent has finished: what its stream says the agent did, whether its code compiles and
// passes the project's tests, as the harness's own sandboxed tsc and npm test say, whether it read the skill files
// its case needs, and each pattern rule's verdict on what it changed. Its record is the run's result.json.
import { basename } from 'node:path';

import type { PerformedRun } from './agent-runs.ts';
import { adapterOf, type Agent } from './agents/index.ts';
import type { ApiServerUrls, ServerRequest } from './api-server.ts';
import type { CaseProjects, CheckCommand, CheckResult } from './case-references.ts';
import { type FailureEvidence, failureOf, findingsOf, said } from './failures.ts';
import type { Filesystem } from './filesystem.ts';
import { scoreReads } from './loading.ts';
import { exitedWithError, outcomeOf, probesFor } from './outcome.ts';
import { redact } from './redaction.ts';
import type { ResultsDirectory } from './results/results-directory.ts';
import type { PlannedRun, RunRecord } from './results/schemas.ts';
import type { Rule } from './rules.ts';
import { modelProblem } from './runs.ts';
import type { SkillDirectories } from './skill-directories.ts';
import type { Case, Project } from './specs.ts';
import type { Trace } from './streams.ts';
import type { WorkingCopy } from './working-copy-paths.ts';

/**
 * What stops every run, not only the one being scored: the local API server no longer answering, which every later
 * run's tests would fail for too, or an agent answering with another model than the one config.json pins
 */
export class StopsTheEvaluation extends Error {
    override readonly name = 'StopsTheEvaluation';
}

export interface RunScoringDependencies {
    /** Finds the project's directories in a working copy, to empty before the checks */
    projects: Pick<CaseProjects, 'directoriesIn'>;
    filesystem: Pick<Filesystem, 'readFile' | 'writeFile' | 'remove'>;
    /** Runs tsc and npm test, sandboxed, without credentials */
    checks: CheckCommand;
    /** The URLs of `probes` that get no answer */
    probe: (probes: string[]) => Promise<string[]>;
    results: ResultsDirectory;
    /** The model each agent is pinned to, as config.json has it */
    models: Readonly<Record<Agent, string>>;
    /** Where skills are kept, which the streams' reads of skill files are told by */
    skills: SkillDirectories;
    /** The specs directory's rules; those with patterns are scored */
    rules: readonly Rule[];
    testTimeoutMinutes: number;
    /** What an agent's CLI says its version is, for a stream that doesn't say */
    versionOf: (agent: Agent) => string;
    /**
     * The skill files a case needs that the prepared project's packages don't ship, as the case names them, which the
     * loading leaves out, and names next to its verdict, worked out once for each case, as InstalledSkills says
     */
    unshippedOf: (found: Case) => readonly string[];
}

/** The local API server, as a run's scoring uses it: its URLs, which the probes are made of, its port, and the requests it logged */
export interface ScoringServer {
    urls: ApiServerUrls;
    /** The port it listens on, which a connection that failed names */
    port: number;
    requests(): ServerRequest[];
}

export class RunScoring {

    private readonly dependencies: RunScoringDependencies;

    constructor(dependencies: RunScoringDependencies) {
        this.dependencies = dependencies;
    }

    /**
     * Scores `performed`, the planned run of `found`, its case, on `project`, and saves its record, its reply, and
     * its checks' logs. `agentRequests` is how many requests the local API server, `server`, got while the agent ran.
     * Throws StopsTheEvaluation when the stream names another model than the pinned one, or the server doesn't answer
     * the harness's probe; and another error when the agent exited with 0, and its stream, if it left one, isn't one
     * its adapter reads. After an agent that exited with an error, or that the timeout stopped, such a stream makes
     * the run an agent failure, without a trace.
     */
    async score(planned: PlannedRun, found: Case, project: Project, performed: PerformedRun, server: ScoringServer, agentRequests: number): Promise<RunRecord> {
        const { filesystem, results, models, rules, versionOf } = this.dependencies;
        const files = results.run(planned.id);

        // the stream first: another model stops the scoring before the checks run, and nothing of the run's is saved
        const { trace, unreadable } = this.streamOf(planned, performed, files.stream);
        const { credentials } = performed;
        const model = trace && modelProblem(models[planned.agent], trace.models);
        if (model?.stop) {
            throw new StopsTheEvaluation(`run ${ planned.id }: ${ model.stop }`);
        }

        const before = server.requests().length;
        const { tsc, test } = this.withoutCredentials(await this.checked(planned, found, project, performed.workingCopy, files, server.urls), files, credentials);
        const checks = server.requests().slice(before).filter(request => ! request.probe).length;

        // what the run's files say went wrong around it, and which of it stopped the run, as whose problem it was
        const findings = findingsOf(this.evidenceOf(performed, files.agentLog, test, checks, server.port));
        const unreadableSaid = trace ? undefined : `${ unreadable }; see ${ basename(files.agentLog) }`;
        const failure = failureOf({ findings, exitCode: performed.exitCode, timedOut: performed.timedOut, attemptedToolCalls: trace?.attemptedToolCalls, unreadable: unreadableSaid });

        const record: RunRecord = {
            id: planned.id, agent: planned.agent, case: planned.case, repeat: planned.repeat,
            outcome: outcomeOf({ tsc, test, failure, changed: performed.changed }),
            failure: failure?.why ?? null,
            findings,
            agentExitCode: performed.exitCode, timedOut: performed.timedOut, durationMs: performed.durationMs,
            tsc: { exitCode: tsc.exitCode }, test: { exitCode: test.exitCode }, testAttempts: 1, unreachable: [],
            trace: trace && {
                agentVersion: trace.agentVersion || versionOf(planned.agent),
                models: trace.models, modelAnswered: trace.modelAnswered, modelUnreported: model!.unreported,
                autoMode: trace.autoMode ?? null,
                completedToolCalls: trace.completedToolCalls, attemptedToolCalls: trace.attemptedToolCalls, shellCommands: trace.shellCommands, skillReads: trace.skillReads,
                streamCutOff: trace.cutOff,
            },
            usage: {
                credits: trace?.credits ?? null, premiumRequests: trace?.premiumRequests ?? null, nanoAiu: trace?.totalNanoAiu ?? null,
                costUsd: trace?.costUsd ?? null, tokens: trace?.tokensReported ? trace.tokens : null,
            },
            loading: this.loadingOf(found, trace),
            verdicts: rules.flatMap(rule => rule.patterns ? [ { rule: rule.name, verdict: rule.patterns.verdictOn(performed.change) } ] : [])
                .map(({ rule, verdict }) => ({ rule, verdict: verdict.verdict.name, evidence: verdict.evidence.map(line => redact(line, credentials)) })),
            environment: {
                agent: [ ...performed.environment ],
                checksSandboxed: tsc.sandboxed === true && test.sandboxed === true,
                serverRequests: { agent: agentRequests, checks },
                testsSentTo: [ ...performed.testsSentTo ],
            },
        };
        filesystem.writeFile(files.reply, trace?.reply ? redact(`${ trace.reply }\n`, credentials) : '');
        results.saveResult(record);
        return record;
    }

    /** The checks' results, and their logs, without the `credentials` the evaluator passed, which the checks are not given, but the project's code could print */
    private withoutCredentials(checked: { tsc: CheckResult, test: CheckResult }, files: { tscLog: string, testLog: string }, credentials: readonly string[]): { tsc: CheckResult, test: CheckResult } {
        const { filesystem } = this.dependencies;
        for (const file of [ files.tscLog, files.testLog ]) {
            const written = filesystem.readFile(file);
            if (written !== undefined && redact(written, credentials) !== written) {
                filesystem.writeFile(file, redact(written, credentials));
            }
        }
        return { tsc: { ...checked.tsc, log: redact(checked.tsc.log, credentials) }, test: { ...checked.test, log: redact(checked.test.log, credentials) } };
    }

    /** What the run's files say, as findingsOf reads them: the agent's log, by its name, next to result.json, rather than by a path that names whoever ran the evaluation */
    private evidenceOf(performed: PerformedRun, agentLogFile: string, test: CheckResult, testRequests: number, port: number): FailureEvidence {
        return {
            exitCode: performed.exitCode, timedOut: performed.timedOut,
            agentLog: this.dependencies.filesystem.readFile(agentLogFile) ?? '',
            test: { exitCode: test.exitCode, log: test.log, requests: testRequests },
            port,
            sandboxDenials: performed.sandboxDenials, pointedElsewhere: performed.pointedElsewhere,
            testsSentTo: performed.testsSentTo, localServerUnreachable: performed.localServerUnreachable, credentials: performed.credentials,
        };
    }

    /**
     * What the agent's stream says it did, or, when the stream can't be read, or isn't there, why not, in a line. That's
     * an agent failure only for an agent that crashed, or that the timeout stopped: one that exited with 0
     * and left a stream its adapter can't read, or none, is a run that can't be scored, which this throws for.
     */
    private streamOf(planned: PlannedRun, performed: PerformedRun, file: string): { trace: Trace, unreadable: undefined } | { trace: null, unreadable: string } {
        const { filesystem, skills } = this.dependencies;
        const stream = filesystem.readFile(file);
        try {
            if (stream === undefined) {
                throw new Error(`the agent left no stream, in ${ file }`);
            }
            return { trace: adapterOf(planned.agent).parseStream(stream, { timedOut: performed.timedOut, skills }), unreadable: undefined };
        }
        catch (error) {
            const exited = exitedWithError(performed);
            if (! performed.timedOut && exited === undefined) {
                throw error;
            }
            const stopped = performed.timedOut ? 'the timeout stopped the agent, and it' : `${ exited }, and`;
            // the adapters' errors may quote the stream, as Copilot's session errors do, which the agent wrote
            const line = (error instanceof Error ? error.message : String(error)).split('\n')[0];
            const why = stream === undefined ? 'the agent left no stream' : said(line, performed.credentials);
            return { trace: null, unreadable: `${ stopped } left a stream that couldn't be read: ${ why }` };
        }
    }

    /**
     * Whether the run read the skill files its case needs that the packages ship, which are all it could have read, with
     * those they don't ship next to the verdict. n/a when the packages ship none of the files the case needs, and when
     * the run's stream couldn't be read, which says nothing of what it read. n/a too for a case that needs no skill
     * file, whatever the run read, which it records: reading a skill the case didn't need isn't wrong.
     */
    private loadingOf(found: Case, trace: Trace | null): RunRecord['loading'] {
        const unshipped = [ ...this.dependencies.unshippedOf(found) ];
        const shipped = found.skillFilesExcept(unshipped);
        const { needed, read, missing, right } = scoreReads(shipped, trace?.skillReads ?? []);
        if (! trace) {
            return { verdict: 'n/a', why: "the agent's stream couldn't be read, so it says nothing of the skill files it read", needed, read, missing: [], unshipped };
        }
        if (found.definition.skills.length === 0) {
            const files = read.length === 0 ? 'none' : `${ read.length } skill ${ read.length === 1 ? 'file' : 'files' }`;
            return { verdict: 'n/a', why: `the case needs no skill file; the run read ${ files }`, needed, read, missing, unshipped };
        }
        if (shipped.length === 0) {
            return { verdict: 'n/a', why: `the packages ship none of the skill files the case needs: ${ unshipped.join(', ') }`, needed, read, missing, unshipped };
        }
        const shippedOnly = unshipped.length > 0 ? ' that the packages ship' : '';
        return {
            verdict: right ? 'pass' : 'fail',
            why: right ? `read every skill file the case needs${ shippedOnly }` : `didn't read ${ missing.join(', ') }`,
            needed, read, missing, unshipped,
        };
    }

    /**
     * tsc, then npm test, in the run's working copy, with the project's directories emptied first, so that nothing the
     * agent's own test runs left there can make a scenario pass. It refuses a directory of the project's that leads out of
     * the working copy. When npm test fails, the harness probes the APIs the case calls
     * on the local API server, which stops the evaluation when one doesn't answer.
     */
    private async checked(planned: PlannedRun, found: Case, project: Project, workingCopy: WorkingCopy, files: { tscLog: string, testLog: string }, urls: ApiServerUrls): Promise<{ tsc: CheckResult, test: CheckResult }> {
        const { projects, filesystem, checks, probe, testTimeoutMinutes } = this.dependencies;
        const directories = project.definition.directories ?? {};
        for (const each of projects.directoriesIn(workingCopy, project)) {
            each.emptyWith(path => filesystem.remove(path));
        }
        const directory = workingCopy.root;
        const options = (logFile: string) => ({ cwd: directory, logFile, timeoutMinutes: testTimeoutMinutes, directories });
        const tsc = checks('npx', [ 'tsc', '--noEmit' ], options(files.tscLog));
        const test = checks('npm', [ 'test' ], options(files.testLog));
        const down = test.exitCode === 0 ? [] : await probe(probesFor(found.definition.apis, urls));
        if (down.length > 0) {
            throw new StopsTheEvaluation(`run ${ planned.id }: the local API server doesn't answer: ${ down.join(', ') }`);
        }
        return { tsc, test };
    }
}
