// An agent's run on a case: a working copy of the prepared project, with the case's project laid over it and
// committed, the agent started in it with homes of its own and the run's environment, and what it left: its stream,
// its log, and the diff of what it changed since the run started.
import { cpSync } from 'node:fs';

import type { ToolDirectories } from './agent-tools.ts';
import { adapterOf, type Agent, type AgentHomes } from './agents/index.ts';
import { type ApiServer, fillInUrls } from './api-server.ts';
import type { CaseProjects } from './case-references.ts';
import type { Finished } from './child-processes.ts';
import type { Filesystem } from './filesystem.ts';
import { redact } from './redaction.ts';
import type { ResultsDirectory } from './results/results-directory.ts';
import type { PlannedRun, ShellRecord } from './results/schemas.ts';
import type { Change } from './rules.ts';
import { RunEnvironment } from './run-environment.ts';
import { exclusionsOf, type RunRepository } from './run-repository.ts';
import { hostsBlockedBy, isLocalHost, localServerUnreachableIn, type Override, overridesBehind, runsTheTests, type SandboxDenial } from './sandbox-denials.ts';
import type { Case, Project } from './specs.ts';
import { showsTestResults } from './test-results.ts';
import type { Work } from './work.ts';
import type { WorkingCopy } from './working-copy-paths.ts';

/** The requests `server` answered that weren't the harness's probes */
const agentRequestsOf = (server: Pick<ApiServer, 'requests'>) => server.requests().filter(request => ! request.probe).length;

/** Starts an agent's command, with its output in files, and stops it when it runs out of time, as spawnWithTimeout does */
export type StartAgent = (
    command: string,
    args: string[],
    options: { cwd: string, env: NodeJS.ProcessEnv, stdout: string, stderr: string, timeoutMs: number },
) => Promise<Finished>;

/** The project the runs start from, as it was prepared: where it is */
export class PreparedProject {

    static of(directory: string): PreparedProject {
        return new PreparedProject(directory);
    }

    readonly directory: string;

    private constructor(directory: string) {
        this.directory = directory;
    }

    toString(): string {
        return this.directory;
    }

    toJSON(): { directory: string } {
        return { directory: this.directory };
    }
}

/** How an agent's run went, as the harness saw it */
export interface PerformedRun extends Finished {
    readonly id: string;
    /** The names of the variables the agent's environment held, sorted, without their values, for the run's record */
    readonly environment: readonly string[];
    /** What the agent's sandbox refused its shell commands, by the lines of their output that say so, as its results save them */
    readonly sandboxDenials: readonly SandboxDenial[];
    /** The shell calls that ran, or tried to run, the project's tests, none when the agent didn't, as its results save them */
    readonly testCommands: readonly string[];
    /** Whether a shell call that ran the tests printed mocha's or Serenity/JS's results, even of none, as evidence the runner ran, as its results save it */
    readonly testsRan: boolean;
    /** The requests the agent's commands made of the local API server during the run, but the harness's probes, as its results save them */
    readonly apiRequests: number;
    /** The line of the tests' output that says they couldn't reach the local API server, which is the environment's doing, or undefined */
    readonly localServerUnreachable: string | undefined;
    /** The hosts other than the local API server the tests were sent to, which the sandbox blocked, as its results save them */
    readonly testsSentTo: readonly string[];
    /**
     * The refusals of the tests' paths the agent's own call pointed elsewhere, with variable assignments before its
     * command, such as JOBS_DIR=/tmp/x-jobs, which are its choice, not its environment's doing
     */
    readonly pointedElsewhere: readonly SandboxDenial[];
    /** The variables those calls pointed elsewhere, at the paths the sandbox refused, as its results save them */
    readonly overrides: readonly Override[];
    /** The values of the credentials the agent was given, which the run's results don't have: the only ones a run has */
    readonly credentials: readonly string[];
    /** The run's working copy */
    readonly workingCopy: WorkingCopy;
    /** Whether the run's diff changes anything in the project: it doesn't when the agent left it as it was */
    readonly changed: boolean;
    /**
     * What the pattern rules score of the run: the files its diff added lines to, and the project's as it started, read
     * from the harness's repository as soon as the diff is made, before anything else runs in the working copy; and the
     * files its case's done patterns look in, as the run left them
     */
    readonly change: Change;
}

export interface AgentRunsDependencies {
    projects: CaseProjects;
    filesystem: Pick<Filesystem, 'remove' | 'makeDirectory' | 'writeFile' | 'readFile' | 'resolve'>;
    repository: RunRepository;
    /** Empty homes for a run, in `directory`, with npm's cache, which every run shares, in `npmCache`, and settings that let the agent's shell commands run `tools` */
    prepareHomes: (directory: string, npmCache: string, tools: ToolDirectories, temporary: string) => AgentHomes;
    /** The TMPDIR of the run with ID `id`, its own, short enough for a socket's path in it */
    temporaryDirectory: (id: string) => string;
    /** The tools the agents' shell commands run, such as node, which their sandboxes are to let them read */
    tools: ToolDirectories;
    /** Where the host's PATH has a command, such as an agent's CLI, which the agent's own PATH may not have, or `undefined` */
    locate: (command: string) => string | undefined;
    startAgent: StartAgent;
    work: Work;
    results: ResultsDirectory;
    /** The model each agent is pinned to, as config.json has it */
    models: Readonly<Record<Agent, string>>;
    runTimeoutMinutes: number;
    /** The environment the harness runs in, whose basics and credentials the agents get some of */
    host: NodeJS.ProcessEnv;
}

export class AgentRuns {

    private readonly dependencies: AgentRunsDependencies;

    constructor(dependencies: AgentRunsDependencies) {
        this.dependencies = dependencies;
    }

    /** The project in `directory`, once it's prepared and before any run, which every run copies */
    prepared(directory: string): PreparedProject {
        return PreparedProject.of(directory);
    }

    /**
     * Runs the planned run's agent on `found`, its case, in a copy of `prepared`, the project with the packages
     * installed, with `project` laid over it, and the URLs of the local API server, `server`, filled in, counting the
     * requests the agent's commands make of it. Saves the agent's stream, its log and the run's diff in the run's
     * results.
     */
    async perform(planned: PlannedRun, found: Case, project: Project, prepared: PreparedProject, server: Pick<ApiServer, 'port' | 'urls' | 'requests'>): Promise<PerformedRun> {
        const { projects, filesystem, repository, prepareHomes, temporaryDirectory, tools, locate, startAgent, work, results, models, runTimeoutMinutes, host } = this.dependencies;

        const directory = work.run(planned.id);
        filesystem.remove(directory);
        // with its node_modules, keeping its links as they are
        cpSync(prepared.directory, directory, { recursive: true, verbatimSymlinks: true });
        const workingCopy = projects.at(directory);
        projects.layOver(workingCopy, project, server.urls);
        const start = repository.start(directory, exclusionsOf(project.definition));

        const homes = prepareHomes(work.homes(planned.id), work.npmCache, tools, temporaryDirectory(planned.id));
        const environment = RunEnvironment.of(directory, project.definition.directories ?? {});
        const env = environment.forAgent(planned.agent, homes, host, tools);
        const credentials = Object.values(adapterOf(planned.agent).credentialOf(host));
        const { command, args } = adapterOf(planned.agent).command(models[planned.agent], fillInUrls(found.prompt, server.urls));

        const files = results.run(planned.id);
        filesystem.makeDirectory(files.directory);
        // the requests of the agent's commands are those the server answers while it runs
        const before = agentRequestsOf(server);
        // what the agent changed is saved however its run ended, such as with its output lost; when the diff is refused
        // too, the error says why, and why the agent's run failed
        // started from where the host's PATH has it, since the PATH it's given may not have it
        const finished = await startAgent(locate(command) ?? command, args, { cwd: directory, env, stdout: files.stream, stderr: files.agentLog, timeoutMs: runTimeoutMinutes * 60_000 })
            .catch((error: unknown) => error instanceof Error ? error : new Error(String(error)));
        // what the agent wrote is saved without the credentials it was given, from which everything else is read
        for (const file of [ files.stream, files.agentLog ]) {
            const written = filesystem.readFile(file);
            if (written !== undefined && redact(written, credentials) !== written) {
                filesystem.writeFile(file, redact(written, credentials));
            }
        }
        let change: Change;
        let changed: boolean;
        try {
            const diff = redact(repository.diffSince(directory, start), credentials);
            filesystem.writeFile(files.diff, diff);
            changed = diff.trim() !== '';
            change = repository.changeSince(directory, start, diff, found.donePaths());
        }
        catch (error) {
            if (finished instanceof Error) {
                throw new Error(`${ (error as Error).message }; and the agent's run failed: ${ finished.message }`, { cause: finished });
            }
            throw error;
        }
        finally {
            // the run's TMPDIR is outside --work, in the system's, and nothing of it is part of the run's results. One the
            // agent left something in that can't be removed, such as a directory no one can read, is left as it is,
            // rather than lose the run's diff, or why it failed
            try {
                filesystem.remove(homes.TMPDIR);
            }
            catch {
                // left in the system's temporary directory
            }
        }
        if (finished instanceof Error) {
            throw finished;
        }
        const spellings = [ ...new Set([ directory, filesystem.resolve(directory) ]) ];
        const stream = filesystem.readFile(files.stream) ?? '';
        const sandboxDenials = adapterOf(planned.agent).sandboxDenials(stream, spellings);
        const testCalls = adapterOf(planned.agent).shellCalls(stream).filter(call => runsTheTests(call.command));
        const testCommands = testCalls.map(({ command }) => command);
        // the hosts the sandbox blocked the tests from reaching: the local API server's are its environment's doing, and
        // any other is where the agent sent them; a host Copilot's note doesn't name is the project's fallback
        const fallbacks = (project.definition.replacements ?? []).map(({ text }) => text);
        const blocked = testCalls.flatMap(call => hostsBlockedBy(call, fallbacks));
        const testsSentTo = [ ...new Set(blocked.filter(({ host }) => ! isLocalHost(host)).map(({ host }) => host)) ];
        const testsRan = testCalls.some(({ output }) => showsTestResults(output));
        const apiRequests = agentRequestsOf(server) - before;
        const localServerUnreachable = localServerUnreachableIn(testCalls.flatMap(({ output }) => output), server.port)
            ?? blocked.find(({ host }) => isLocalHost(host))?.line;
        // a refusal of a path the call's own assignments pointed at is the agent's choice
        const pointedElsewhere = sandboxDenials.filter(denial => denial.keepsChecksFromRunning() && overridesBehind(denial, environment.directories).length > 0);
        const overrides = [ ...new Map(pointedElsewhere.flatMap(denial => overridesBehind(denial, environment.directories)).map(override => [ `${ override.variable }=${ override.path }`, override ])).values() ];
        const shell = { testCommands, testsRan, apiRequests, testsSentTo, overrides, sandboxDenials: sandboxDenials.map(denial => denial.toJSON()) } satisfies ShellRecord;
        filesystem.writeFile(files.shell, redact(`${ JSON.stringify(shell, null, 2) }\n`, credentials));
        return { id: planned.id, ...finished, environment: Object.keys(env).sort(), credentials, sandboxDenials, testCommands, testsRan, apiRequests, localServerUnreachable, testsSentTo, pointedElsewhere, overrides, workingCopy, changed, change };
    }
}
