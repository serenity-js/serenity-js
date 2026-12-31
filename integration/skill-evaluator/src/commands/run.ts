// run <specs>: runs the agents on the cases of a specs directory, each case by each agent, as many times as it's
// repeated, in a random order, each in a working copy of its own, and saves what each run left: the agent's stream and
// log, and the diff of what it changed. Then it scores each run, as run-scoring.ts does, and saves its result. It runs
// each case, agent and repeat in each condition, with the skills the packages ship and without them, in turn, and
// compares the two.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';

import type { CommandModule } from 'yargs';

import { AgentRuns, type PerformedRun, type StartAgent } from '../agent-runs.ts';
import type { ToolDirectories } from '../agent-tools.ts';
import { adapterOf, type Agent, AGENTS, NOT_INSTALLED, prepareAgentHomes } from '../agents/index.ts';
import type { ApiServer } from '../api-server.ts';
import { CaseProjects, type CheckCommand } from '../case-references.ts';
import { run } from '../child-processes.ts';
import { type Config, evalRoot, workspaceRoot } from '../config.ts';
import type { Filesystem } from '../filesystem.ts';
import { harnessSkillDirectories } from '../harness-skills.ts';
import { InstalledSkills } from '../installed-skills.ts';
import { Planner, type Randomness } from '../plan.ts';
import { checkTemplateCommit, type Packed, packPackages, prepareProject, shippedSkillDirectories } from '../project.ts';
import { Comparison } from '../results/comparison.ts';
import { EvaluationDirectory } from '../results/evaluation-directory.ts';
import { failuresToLookIntoSaid } from '../results/failures-to-look-into.ts';
import { ResultsDirectory } from '../results/results-directory.ts';
import type { PlannedRun, RunRecord } from '../results/schemas.ts';
import { Summary } from '../results/summary.ts';
import { unshippedSourcesOf } from '../rule-sources.ts';
import { RunConditions } from '../run-conditions.ts';
import { RunRepository } from '../run-repository.ts';
import { RunScoring, StopsTheEvaluation } from '../run-scoring.ts';
import { preflightProblems } from '../runs.ts';
import type { Override, SandboxDenial } from '../sandbox-denials.ts';
import { type ProjectName, Work } from '../work.ts';
import { WorkingCopyPaths } from '../working-copy-paths.ts';
import { counted, templateOf, validSpecs } from './specs-directory.ts';
import { notEmpty } from './usage.ts';

export interface RunArguments {
    /** The specs directory whose cases the agents run */
    specs: string;
    /** Where the results go */
    out: string;
    /** A clone of the template the specs' projects start from */
    template: string;
    /** Where the project and the runs' working copies and homes go, outside any repository */
    work: string;
    agents: Agent[];
    /** How many times each agent runs each case */
    repeats: number;
    /** The cases to run, by name; every case of the specs directory when undefined */
    cases: string[] | undefined;
    /** The conditions to run them in: with the skills the packages ship, without them, or both, in turn */
    conditions: ProjectName[];
}

/** What runCases is given: the configuration, the host it runs on, and what it runs and writes with */
export interface RunCasesDependencies {
    config: Config;
    host: NodeJS.ProcessEnv;
    /** The user's home directory, whose personal skills would reach Copilot's runs */
    userHome: string;
    /** The project the runs start from: the template at `template.commit`, with the packages and their skills installed */
    prepare: (condition: ProjectName, template: { directory: string, commit: string }, savedLockfile: string) => string;
    /** Starts the local API server, logging to `log`, for as long as `use` takes, which can read the requests it logged, and ask why it stopped, if it has */
    withServer: <T>(log: string, use: (server: Pick<ApiServer, 'port' | 'urls' | 'requests' | 'stopped' | 'answeringWrongly'>) => Promise<T>) => Promise<T>;
    /** The tools the agents' shell commands run, as the host's PATH has them, such as node */
    tools: ToolDirectories;
    /** The TMPDIR of the run with ID `id`, its own, as runTemporaryDirectory has it */
    temporaryDirectory: (id: string) => string;
    /** Where the host's PATH has a command, such as an agent's CLI, or `undefined` */
    locate: (command: string) => string | undefined;
    startAgent: StartAgent;
    /** What an agent's CLI says its version is, or `not installed` when it can't start, as versionOf in agents/ says */
    versionOf: (agent: Agent) => string;
    /** Refuses a port of the local API server that something else listens on */
    checkPort: () => Promise<void>;
    /** Runs one of the harness's checks, tsc or npm test, sandboxed, without credentials, as resultOf in runs.ts does */
    checks: CheckCommand;
    /** What keeps the harness from sandboxing its checks here, such as a system without sandbox-exec */
    checksSandboxProblems: () => string[];
    /** The URLs, of the harness's probes of the local API server, that get no answer */
    probe: (urls: string[]) => Promise<string[]>;
    /** The commit a revision of a directory's repository stands for, HEAD by default, as git.ts' commitOf has it */
    commitOf: (directory: string, revision?: string) => string | undefined;
    /** A SHA-256 of a file, or of a directory's files, as tree.ts' hashOf has it, for conditions.json */
    hashOf: (path: string) => string;
    randomness: Randomness;
    filesystem: Filesystem;
    log: (message: string) => void;
}

/** Why a run couldn't be run, in a line: what a command it ran said went wrong, such as git's fatal error, or else the error's own first line */
function whyOf(error: Error & { stderr?: unknown }): string {
    const said = String(error.stderr ?? '').split('\n').find(line => /^(fatal|error):/.test(line));
    return said ?? error.message.split('\n')[0];
}

/** The name the template's repository has, such as serenity-js-mocha-template, which its saved lockfile is kept under */
const templateNameOf = (repository: string) => basename(repository.replace(/\/+$/, '')).replace(/\.git$/, '');

/**
 * Runs the agents on the cases of the specs directory, and saves each run's stream, log, diff and result in `args.out`.
 * It stops at a run whose agent answered with another model than the pinned one, or whose checks the local API server
 * didn't answer. Before it prepares anything, it refuses specs that aren't valid, a case they don't have, an agent
 * without its pinned model or its credential, or whose CLI isn't installed, Copilot while it would read the user's
 * personal skills, a system where the harness can't sandbox its checks, results that already have runs, specs whose
 * projects don't start from one template, and a port of the local API server that's in use.
 */
export async function runCases(args: RunArguments, dependencies: RunCasesDependencies): Promise<void> {
    const { config, host, userHome, prepare, withServer, tools, temporaryDirectory, locate, startAgent, versionOf, checkPort, checks, checksSandboxProblems, probe, commitOf, hashOf, randomness, filesystem, log } = dependencies;

    const specs = validSpecs(args.specs);
    const names = [ ...specs.cases.keys() ];
    const unknown = (args.cases ?? []).filter(name => ! specs.cases.has(name));
    if (unknown.length > 0) {
        throw new Error(`the specs directory has no case ${ unknown.join(', ') }: it has ${ names.join(', ') }`);
    }
    const conditions = new RunConditions({ commitOf, hashOf, filesystem });
    const problems = [
        ...conditions.commitProblems(workspaceRoot),
        ...preflightProblems(args.agents, config, host, { home: userHome, sandboxProblems: checksSandboxProblems }),
        ...args.agents.filter(agent => versionOf(agent) === NOT_INSTALLED).map(agent => `${ adapterOf(agent).executable }, the CLI of ${ agent }, isn't installed, or doesn't start`),
    ];
    if (problems.length > 0) {
        throw new Error(`nothing run: ${ problems.join('; ') }`);
    }
    const evaluation = new EvaluationDirectory(args.out, filesystem);
    // in either condition, whichever this one runs, or from before the conditions had directories of their own, since the
    // local API server's log, which both share, is started afresh
    const withRuns = CONDITIONS.filter(condition => filesystem.exists(join(evaluation.condition(condition).directory, ResultsDirectory.planFile)));
    if (withRuns.length > 0 || filesystem.exists(join(args.out, ResultsDirectory.planFile)) || filesystem.exists(evaluation.serverLog)) {
        throw new Error(`${ args.out } has runs already${ withRuns.length > 0 ? `, in ${ withRuns.join(', ') }` : '' }: give another --out, or none, for a new one in target/`);
    }

    const { repository, commit } = templateOf(specs, 'run runs the cases in one');
    await checkPort();
    // the commit the packages are packed from, as they're packed
    const packedCommit = commitOf(workspaceRoot);
    if (packedCommit === undefined) {
        throw new Error(`the monorepo, ${ workspaceRoot }, is no longer at a commit`);
    }
    // the project with skills first, whichever condition goes first, so the one without skills installs from its lockfile
    const projectsPrepared = CONDITIONS.filter(condition => args.conditions.includes(condition)).map(condition => {
        const results = evaluation.condition(condition);
        const lockfile = { template: templateNameOf(repository), path: results.lockfile(templateNameOf(repository)) };
        return { condition, results, lockfile, directory: prepare(condition, { directory: args.template, commit }, lockfile.path) };
    });
    const templateCommit = commitOf(args.template, commit);
    if (templateCommit === undefined) {
        throw new Error(`${ args.template } doesn't have commit ${ commit }, which the projects start from`);
    }
    // what each condition's runs evaluate, saved with its plan, before any run starts, so the results of an evaluation
    // that stops say it too
    const evaluated = projectsPrepared.map(({ condition, lockfile }) => conditions.of({
        root: workspaceRoot, commit: packedCommit, specs, cases: args.cases ?? names, template: { repository, commit: templateCommit }, lockfile,
        skillDirectories: shippedSkillDirectories(workspaceRoot), skillsShipped: condition === 'with-skills', port: config.apiServer.port,
        agents: Object.fromEntries(args.agents.map(agent => [ agent, { model: config.models[agent], version: versionOf(agent) } ])),
        thresholds: config.verdict,
    }));
    const schedule = new Planner(randomness).plan({ cases: args.cases ?? names, agents: args.agents, repeats: args.repeats, conditions: args.conditions });
    for (const [ index, { condition, results } ] of projectsPrepared.entries()) {
        results.savePlan(schedule.filter(scheduled => scheduled.condition === condition).map(({ run }) => run));
        results.saveConditions(evaluated[index]);
    }
    log(`${ counted(schedule.length, 'run') } planned, in ${ args.out }`);

    const projects = new CaseProjects({ filesystem, paths: new WorkingCopyPaths(filesystem) });
    const runRepository = new RunRepository({ run, filesystem, host, repositories: new Work(args.work).repositories });
    const casesRun = [ ...new Set(schedule.map(({ run: planned }) => planned.case)) ];
    // each condition's runs, scoring and project, as it's now, before any run, so a run whose copy of it isn't can be
    // refused; and the skill files each case needs that its packages don't ship, which its loading can't be scored on
    const inCondition = new Map(projectsPrepared.map(({ condition, results, directory }) => {
        const installed = new InstalledSkills(directory, filesystem);
        const skillFiles = new Map(casesRun.map(name => {
            const needed = specs.cases.get(name)!.definition.skills;
            return [ name, { needed, unshipped: installed.missingOf(needed) } ];
        }));
        // only of the condition with skills: the one without has none to read, by design
        if (condition === 'with-skills') {
            // rules come before the skills that teach them, so a source the packages don't ship is a warning
            const unshippedSources = unshippedSourcesOf(specs.rules.values(), installed);
            if (unshippedSources !== undefined) {
                log(`warning: ${ unshippedSources }`);
            }
            for (const [ name, { needed, unshipped } ] of skillFiles) {
                if (needed.length > 0 && unshipped.length === needed.length) {
                    log(`the packages ship none of the skill files ${ name } needs, ${ needed.join(', ') }, so its runs' loading is n/a`);
                }
            }
        }
        const runs = new AgentRuns({
            projects,
            filesystem,
            repository: runRepository,
            prepareHomes: prepareAgentHomes,
            temporaryDirectory,
            tools,
            locate,
            startAgent,
            work: new Work(args.work),
            results,
            models: config.models,
            runTimeoutMinutes: config.runTimeoutMinutes,
            host,
        });
        const scoring = new RunScoring({
            projects,
            filesystem,
            checks,
            probe,
            results,
            models: config.models,
            skills: harnessSkillDirectories(),
            rules: [ ...specs.rules.values() ],
            testTimeoutMinutes: config.testTimeoutMinutes,
            versionOf,
            unshippedOf: found => {
                const files = skillFiles.get(found.name);
                if (files === undefined) {
                    throw new Error(`${ found.name } isn't a case the plan runs, whose skill files were checked when the project was prepared`);
                }
                return files.unshipped;
            },
        });
        return [ condition, { results, runs, scoring, project: runs.prepared(directory) } ] as const;
    }));
    // a run that can't be run, such as an agent that won't start, or a working copy its agent left without a diff,
    // stops only itself: the others are still run, and the runs that couldn't be are named once they've all been tried
    const failed: Array<{ id: string, why: string }> = [];
    // a run whose loading leaves out skill files its case needs that the packages don't ship, by the files
    const unshipped: Array<{ id: string, case: string, files: readonly string[] }> = [];
    // a run whose agent finished, but whose stream its adapter can't read, so there's nothing to score it by
    const unscored: Array<{ id: string, why: string }> = [];
    // a run that couldn't run the project's tests is still saved, but named, and run fails, once they've all been tried,
    // so that its results don't pass for what the agent can do; a run whose sandbox refused only other commands is
    // named, as its results save them, for its scoring
    const untested: Array<{ id: string, what: string, problems: string[] }> = [];
    const refused: Array<{ id: string, what: string, denials: readonly SandboxDenial[] }> = [];
    // a run whose agent chose not to run the project's tests, which isn't its environment's doing, as its results say
    const notTested: Array<{ id: string, what: string }> = [];
    // a run whose tests ran, as their results say, but made no request of the local API server, though its case names
    // an API: the agent ran only tests that don't call it, such as one scenario, which isn't its environment's doing
    const missedTheApi: Array<{ id: string, what: string }> = [];
    // a run whose agent pointed one of the project's directories elsewhere, which the sandbox refused, as it should
    const pointed: Array<{ id: string, what: string, overrides: readonly Override[] }> = [];
    // a run whose agent sent its tests to another host than the local API server, which its sandbox blocked, as it should
    const sentElsewhere: Array<{ id: string, what: string, hosts: readonly string[] }> = [];
    // the error that stops the evaluation when the local API server has exited since it started: the run in progress,
    // whose requests it may have answered, or not, and those after it, which would be scored against nothing
    const serverStopped = (server: { stopped(): string | undefined }, planned: PlannedRun): StopsTheEvaluation | undefined => {
        const why = server.stopped();
        if (why === undefined) {
            return undefined;
        }
        const notStarted = schedule.slice(planned.order).map(({ run }) => run.id);
        return new StopsTheEvaluation(`run ${ planned.id }: the local API server stopped, ${ why }; it affected ${ planned.id }, whose results can't be trusted${
            notStarted.length > 0 ? `, and ${ notStarted.join(', ') }, which ${ notStarted.length === 1 ? 'was' : 'were' } not started` : '' }`);
    };
    // what to say of the runs that were tried, once they all have been, or the evaluation stopped: it logs those it
    // names, and returns what it fails for
    const concluded = (): string[] => {
        if (unshipped.length > 0) {
            const byCase = Map.groupBy(unshipped, ({ case: name, files }) => `${ name } (${ files.join(', ') })`);
            const one = unshipped.length === 1;
            const withSkills = schedule.filter(({ condition }) => condition === 'with-skills').length;
            log(`${ unshipped.length } of ${ counted(withSkills, 'run') } with skills ${ one ? 'was' : 'were' } scored without skill files ${ one ? 'its case needs' : 'their cases need' }, which the packages don't ship: ${
                [ ...byCase ].map(([ files, runs ]) => `${ files }: ${ runs.map(({ id }) => id).join(', ') }`).join('; ') }`);
        }
        if (notTested.length > 0) {
            const one = notTested.length === 1;
            log(`${ notTested.length } of ${ counted(schedule.length, 'run') } didn't run the project's tests, as ${ one ? 'its' : 'their' } results say: ${
                notTested.map(({ id, what }) => `${ id } (${ what })`).join(', ') }`);
        }
        if (missedTheApi.length > 0) {
            const one = missedTheApi.length === 1;
            log(`${ missedTheApi.length } of ${ counted(schedule.length, 'run') } ran tests that made no request of the local API server, such as only scenarios that don't call the case's API, as ${ one ? 'its' : 'their' } results say: ${
                missedTheApi.map(({ id, what }) => `${ id } (${ what })`).join(', ') }`);
        }
        if (pointed.length > 0) {
            const one = pointed.length === 1;
            log(`${ pointed.length } of ${ counted(schedule.length, 'run') } pointed a directory of the project elsewhere, which the sandbox refused, as ${ one ? 'its' : 'their' } results say: ${
                pointed.map(({ id, what, overrides }) => `${ id } (${ what }: ${ overrides.map(({ variable, path }) => `${ variable }=${ path }`).join(', ') })`).join(', ') }`);
        }
        if (sentElsewhere.length > 0) {
            const one = sentElsewhere.length === 1;
            log(`${ sentElsewhere.length } of ${ counted(schedule.length, 'run') } sent ${ one ? 'its' : 'their' } tests to another host than the local API server, which the sandbox blocked, as ${ one ? 'its' : 'their' } results say: ${
                sentElsewhere.map(({ id, what, hosts }) => `${ id } (${ what }: ${ hosts.join(', ') })`).join(', ') }`);
        }
        if (refused.length > 0) {
            const one = refused.length === 1;
            log(`${ refused.length } of ${ counted(schedule.length, 'run') } ${ one ? 'was' : 'were' } refused commands other than the project's tests and type check, as ${ one ? 'its' : 'their' } results say: ${
                refused.map(({ id, what, denials }) => `${ id } (${ what }: ${ said(denials) })`).join(', ') }`);
        }
        return [
            ...failed.length === 0 ? [] : [ `${ failed.length } of ${ counted(schedule.length, 'run') } couldn't be run: ${ failed.map(({ id, why }) => `${ id } (${ why })`).join(', ') }` ],
            ...unscored.length === 0 ? [] : [ `${ unscored.length } of ${ counted(schedule.length, 'run') } couldn't be scored: ${ unscored.map(({ id, why }) => `${ id } (${ why })`).join(', ') }` ],
            ...untested.length === 0 ? [] : [ `${ untested.length } of ${ counted(schedule.length, 'run') } couldn't run the project's tests, so their results don't show what the agents can do: ${
                untested.map(({ id, what, problems }) => `${ id } (${ what }: ${ problems.join('; ') })`).join(', ') }` ],
        ];
    };
    // the statistics of the runs that were scored, once they've all been tried, or the evaluation stopped, or failed;
    // one that can't be saved, such as for a result.json that doesn't read, is said, rather than hide why runs failed
    const summarised = (): string | undefined => {
        const problems: string[] = [];
        const scored = new Map<ProjectName, RunRecord[]>();
        // each condition's on its own, so that one whose result.json doesn't read leaves the other's summary saved
        for (const [ condition, { results } ] of inCondition) {
            try {
                const records = schedule
                    .filter(scheduled => scheduled.condition === condition && results.hasResult(scheduled.run.id))
                    .map(({ run: planned }) => results.result(planned.id));
                results.saveSummary(Summary.of(records));
                scored.set(condition, records);
            }
            catch (error) {
                problems.push(`couldn't save the summary of the runs ${ CONDITIONS_SAID[condition] }: ${ error instanceof Error ? error.message.split('\n')[0] : String(error) }`);
            }
        }
        if (scored.has('with-skills') && scored.has('without-skills')) {
            let comparison: Comparison | undefined;
            try {
                comparison = Comparison.of(scored.get('with-skills')!, scored.get('without-skills')!, config.verdict, config.models);
                evaluation.saveComparison(comparison);
            }
            catch (error) {
                comparison = undefined;
                problems.push(`couldn't save the comparison: ${ error instanceof Error ? error.message.split('\n')[0] : String(error) }`);
            }
            // a finding, not an error: whatever it is, it doesn't change how the command exits
            if (comparison !== undefined) {
                log(`the comparison's verdict, in ${ evaluation.comparisonFile }: ${ [ ...[ ...comparison.byAgent ].map(([ agent, { verdict } ]) => `${ agent } ${ verdict }`), `overall ${ comparison.overall }` ].join(', ') }`);
                const lookInto = failuresToLookIntoSaid(comparison.failuresToLookInto);
                if (lookInto !== undefined) {
                    log(`the comparison's "Failures to look into" section, in ${ evaluation.comparisonFile }, has entries, by cause: ${ lookInto }`);
                }
            }
        }
        problems.forEach(problem => log(problem));
        return problems.length > 0 ? problems.join('; ') : undefined;
    };
    try {
        await withServer(evaluation.serverLog, async server => {
            for (const { condition, run: planned } of schedule) {
                const { runs, scoring, project } = inCondition.get(condition)!;
                const found = specs.cases.get(planned.case)!;
                const what = `${ planned.agent } on ${ planned.case }, ${ CONDITIONS_SAID[condition] }`;
                const ran = `${ planned.order }/${ schedule.length } ${ planned.id }: ${ what }`;
                let performed: PerformedRun;
                try {
                    performed = await runs.perform(planned, found, specs.projects.get(found.definition.project)!, project, server);
                    const namesAnApi = found.definition.apis.length > 0;
                    const problems = untestedBecause(performed, namesAnApi ? performed.apiRequests : undefined);
                    const others = performed.sandboxDenials.filter(denial => ! denial.keepsChecksFromRunning());
                    if (performed.overrides.length > 0) {
                        pointed.push({ id: planned.id, what, overrides: performed.overrides });
                    }
                    if (problems.length > 0) {
                        untested.push({ id: planned.id, what, problems });
                    }
                    if (others.length > 0) {
                        refused.push({ id: planned.id, what, denials: others });
                    }
                    const tested = performed.testCommands.length > 0;
                    if (! tested) {
                        notTested.push({ id: planned.id, what });
                    }
                    const missed = namesAnApi && performed.testsRan && problems.length === 0 && performed.apiRequests === 0 && performed.testsSentTo.length === 0;
                    if (missed) {
                        missedTheApi.push({ id: planned.id, what });
                    }
                    const elsewhere = performed.testsSentTo;
                    if (elsewhere.length > 0) {
                        sentElsewhere.push({ id: planned.id, what, hosts: elsewhere });
                    }
                    log(`${ ran }, exit ${ performed.exitCode }${ performed.timedOut ? ', timed out' : '' }, ${ Math.round(performed.durationMs / 1000) } s${
                        problems.length > 0 ? `, but ${ problems.join(', and ') }` : '' }${ tested ? '' : ", and it didn't run the project's tests" }${
                        missed ? ', and the tests it ran made no request of the local API server' : '' }${
                        elsewhere.length > 0 ? `, and it sent its tests to ${ elsewhere.join(', ') }, which its sandbox blocked` : '' }${
                        others.length > 0 ? `, and its sandbox refused other commands: ${ said(others) }` : '' }`);
                }
                catch (error) {
                    const why = whyOf(error as Error & { stderr?: unknown });
                    failed.push({ id: planned.id, why });
                    log(`${ ran }, couldn't be run: ${ why }`);
                    const stopped = serverStopped(server, planned);
                    if (stopped !== undefined) {
                        log(`${ ran }, stopped the evaluation: ${ stopped.message }`);
                        throw stopped;
                    }
                    continue;
                }
                const diedDuringRun = serverStopped(server, planned);
                if (diedDuringRun !== undefined) {
                    log(`${ ran }, stopped the evaluation: ${ diedDuringRun.message }`);
                    throw diedDuringRun;
                }
                try {
                    const record = await scoring.score(planned, found, specs.projects.get(found.definition.project)!, performed, server, performed.apiRequests);
                    const applicable = record.verdicts.filter(({ verdict }) => verdict !== 'n/a');
                    // without skills, every file is unshipped, by design
                    if (condition === 'with-skills' && record.loading.unshipped.length > 0) {
                        unshipped.push({ id: planned.id, case: planned.case, files: record.loading.unshipped });
                    }
                    log(`${ ran }, scored: ${ record.outcome }, its loading ${ record.loading.verdict }, and ${ applicable.filter(({ verdict }) => verdict === 'pass').length } of the ${ applicable.length } rules that apply to its change passed${
                        record.trace?.streamCutOff ? ', from a stream cut off at its last line' : '' }`);
                }
                catch (error) {
                    if (error instanceof StopsTheEvaluation) {
                        log(`${ ran }, stopped the evaluation: ${ error.message }`);
                        const left = schedule.length - planned.order;
                        throw new StopsTheEvaluation(`${ error.message }${ left > 0 ? `; ${ left } of ${ counted(schedule.length, 'run') } ${ left === 1 ? "wasn't" : "weren't" } started` : '' }`, { cause: error });
                    }
                    const why = whyOf(error as Error & { stderr?: unknown });
                    unscored.push({ id: planned.id, why });
                    log(`${ ran }, couldn't be scored: ${ why }`);
                }
                const diedWhileScoring = serverStopped(server, planned);
                if (diedWhileScoring !== undefined) {
                    log(`${ ran }, stopped the evaluation: ${ diedWhileScoring.message }`);
                    throw diedWhileScoring;
                }
            }
        });
    }
    catch (error) {
        if (error instanceof StopsTheEvaluation) {
            const reports = concluded();
            summarised();
            throw new StopsTheEvaluation(`${ error.message }${ reports.length > 0 ? `; and of the runs it tried, ${ reports.join('; ') }` : '' }`, { cause: error });
        }
        summarised();
        throw error;
    }
    const reports = concluded();
    const unsummarised = summarised();
    // results without a summary aren't complete, whatever their runs did
    if (unsummarised !== undefined) {
        reports.push(unsummarised);
    }
    if (reports.length > 0) {
        throw new Error(reports.join('; '));
    }
}

/** The conditions run can run the cases in: with the skills the packages ship, and without them */
const CONDITIONS: readonly ProjectName[] = [ 'with-skills', 'without-skills' ];

/** How the log names each condition's runs */
const CONDITIONS_SAID: Record<ProjectName, string> = { 'with-skills': 'with skills', 'without-skills': 'without skills' };

/** How many of what a run's sandbox refused its shell commands the harness names */
const SAID_DENIALS = 3;

/** The first SAID_DENIALS of `denials`, by their lines, and how many more there were */
const said = (denials: readonly SandboxDenial[]) => `${ denials.slice(0, SAID_DENIALS).join(' | ') }${ denials.length > SAID_DENIALS ? `, and ${ denials.length - SAID_DENIALS } more` : '' }`;

/**
 * Why a run couldn't run the project's tests, which its results wouldn't show: it ran them, or tried to, but none of
 * them made any of the `requests` of the local API server a case that names an API expects of them, and none of its
 * test calls printed mocha's or Serenity/JS's results, as evidence its tests ran, so its environment kept them from
 * running, or from reaching the server; its tests couldn't reach the local API server, as they said; or its sandbox
 * refused its tests or type check, such as a read of node's installation. A run whose agent didn't run the tests isn't
 * one: it's the agent's choice. Nor is one whose tests ran, but called no API, as a run of one scenario that calls none
 * does, nor one whose agent sent its tests to another host, which the sandbox blocked, as it should. `requests` is
 * undefined for a case that names no API.
 */
function untestedBecause(performed: PerformedRun, requests: number | undefined): string[] {
    const checks = performed.sandboxDenials.filter(denial => denial.keepsChecksFromRunning() && ! performed.pointedElsewhere.includes(denial));
    return [
        ...requests === 0 && performed.testCommands.length > 0 && ! performed.testsRan && performed.testsSentTo.length === 0 && performed.overrides.length === 0
            && performed.localServerUnreachable === undefined
            ? [ "it ran, or tried to run, the project's tests, and they made no request of the local API server, nor printed any results" ]
            : [],
        ...performed.localServerUnreachable === undefined ? [] : [ `its tests couldn't reach the local API server: ${ performed.localServerUnreachable }` ],
        ...checks.length === 0 ? [] : [ `its sandbox refused the project's tests or type check: ${ said(checks) }` ],
    ];
}

/**
 * The TMPDIR of the run with ID `id`, in the system's temporary directory, `system`, rather than in --work, whose path
 * is long enough that a socket's in it would be longer than the 104 bytes macOS allows
 */
export function runTemporaryDirectory(system: string, id: string): string {
    return join(system, `skill-evaluator-${ id }`);
}

/** `items`, as a sentence lists them: a, b and c */
const andJoined = (items: readonly string[]) => items.length < 2 ? items.join('') : `${ items.slice(0, -1).join(', ') } and ${ items.at(-1) }`;

/** What run says as it installs the packages into the template, with the skills the packages' `skillDirectories` hold */
export function installingSaid(template: { directory: string, commit: string }, skillDirectories: readonly string[]): string {
    const into = `installing the packages into a copy of ${ template.directory }, at ${ template.commit }`;
    return skillDirectories.length === 0
        ? `${ into }: none of them ships a skill`
        : `${ into }, with the skills ${ andJoined(skillDirectories.map(directory => basename(dirname(directory)))) } ${ skillDirectories.length === 1 ? 'ships' : 'ship' }`;
}

/** What preparedProjects packs and prepares the projects with, which a spec can stand in for */
export interface ProjectTools {
    checkCommit: typeof checkTemplateCommit;
    pack: typeof packPackages;
    prepare: typeof prepareProject;
}

/**
 * The project each condition's runs start from: the packages the template needs, packed once, as the harness's own
 * dependencies resolve them, installed into a copy of the template from the same tarballs and, for the second
 * condition, the same lockfile, which the first saved, so both get the same third-party versions. The project with
 * skills has their skills linked; the project without them has the skills/ of the installed packages deleted, so the
 * two differ in nothing else.
 */
export function preparedProjects(
    args: Pick<RunArguments, 'work'>, log: (message: string) => void,
    tools: ProjectTools = { checkCommit: checkTemplateCommit, pack: packPackages, prepare: prepareProject },
) {
    let packed: Packed | undefined;
    let installedFrom: string | undefined;
    return (condition: ProjectName, template: { directory: string, commit: string }, savedLockfile: string): string => {
        tools.checkCommit(template.directory, template.commit);
        if (packed === undefined) {
            log(`packing the packages the template needs, from ${ workspaceRoot }`);
            packed = tools.pack(template, args.work);
        }
        const skillDirectories = condition === 'with-skills' ? shippedSkillDirectories(workspaceRoot) : [];
        log(condition === 'with-skills'
            ? installingSaid(template, skillDirectories)
            : `installing the packages into a copy of ${ template.directory }, at ${ template.commit }, with the skills/ of the packages that ship skills deleted`);
        // the lockfile the first project saved is the second's too, unless a resume has saved its own already
        if (installedFrom !== undefined && ! existsSync(savedLockfile) && existsSync(installedFrom)) {
            mkdirSync(dirname(savedLockfile), { recursive: true });
            copyFileSync(installedFrom, savedLockfile);
        }
        const project = tools.prepare(template, packed.tarballs, args.work, savedLockfile, { name: condition, skillDirectories });
        installedFrom ??= savedLockfile;
        return project;
    };
}

interface Options {
    'specs': string;
    'out'?: string;
    'template'?: string;
    'work'?: string;
    'agents': string;
    'repeats': number;
    'cases'?: string;
    'conditions': string;
}

/** A list of names, given as a,b,c */
const listOf = (value: string) => value.split(',').map(item => item.trim()).filter(Boolean);

/**
 * The run command, which resolves the directories it's given against `cwd`, and gives them to `handler`. Without
 * --out, the results go in integration/skill-evaluator/target/<when>/, named by `now`.
 */
export function runCommand(cwd: string, now: () => Date, handler: (args: RunArguments) => Promise<void>): CommandModule<object, Options> {
    return {
        command: 'run <specs>',
        describe: "Runs the agents on the specs directory's cases, and saves each run's stream, log and diff",
        builder: yargs => yargs
            .positional('specs', { type: 'string', demandOption: true, describe: 'The specs directory' })
            .option('agents', { type: 'string', default: AGENTS.join(','), requiresArg: true, describe: `The agents to run, of ${ AGENTS.join(', ') }` })
            .option('repeats', { type: 'number', default: 1, requiresArg: true, describe: 'How many times each agent runs each case' })
            .option('cases', { type: 'string', requiresArg: true, describe: 'The cases to run, by name, as a,b; by default, every case' })
            .option('conditions', { type: 'string', default: CONDITIONS.join(','), requiresArg: true, describe: `The conditions to run them in, of ${ CONDITIONS.join(', ') }, each case, agent and repeat in each, in turn` })
            .option('out', { type: 'string', requiresArg: true, describe: 'Where the results go; by default, integration/skill-evaluator/target/<date and time>' })
            .option('template', { type: 'string', requiresArg: true, describe: 'A clone of the template the projects start from; by default, serenity-js-mocha-template next to the monorepo' })
            .option('work', { type: 'string', requiresArg: true, describe: "Where the project and the runs' working copies and homes go; by default, a directory of its own in the system's temporary directory" })
            .check(notEmpty('specs', 'out', 'template', 'work'))
            .check(argv => {
                const unknown = listOf(argv.agents).filter(agent => ! (AGENTS as readonly string[]).includes(agent));
                if (unknown.length > 0 || listOf(argv.agents).length === 0) {
                    throw new Error(`--agents names ${ unknown.join(', ') || 'none' }, not of ${ AGENTS.join(', ') }`);
                }
                const unknownConditions = listOf(argv.conditions).filter(condition => ! (CONDITIONS as readonly string[]).includes(condition));
                if (unknownConditions.length > 0 || listOf(argv.conditions).length === 0) {
                    throw new Error(`--conditions names ${ unknownConditions.join(', ') || 'none' }, not of ${ CONDITIONS.join(', ') }`);
                }
                if (argv.cases !== undefined && listOf(argv.cases).length === 0) {
                    throw new Error('--cases names none: give it the cases to run, as a,b');
                }
                if (! Number.isInteger(argv.repeats) || argv.repeats < 1) {
                    throw new Error(`--repeats is ${ argv.repeats }, not a whole number, 1 or more`);
                }
                return true;
            }),
        handler: argv => {
            const when = now().toISOString().replace(/[:.]/g, '-');
            return handler({
                specs: resolve(cwd, argv.specs),
                out: resolve(cwd, argv.out ?? join(evalRoot, 'target', when)),
                template: resolve(cwd, argv.template ?? join(dirname(workspaceRoot), 'serenity-js-mocha-template')),
                // a directory of its own, so that another run, or check-references, doesn't replace the tarballs and
                // the project its runs start from
                work: resolve(cwd, argv.work ?? join(tmpdir(), 'skill-evaluator', `run-${ when }`)),
                agents: [ ...new Set(listOf(argv.agents)) ] as Agent[],
                repeats: argv.repeats,
                cases: argv.cases === undefined ? undefined : [ ...new Set(listOf(argv.cases)) ],
                conditions: [ ...new Set(listOf(argv.conditions)) ] as ProjectName[],
            });
        },
    };
}
