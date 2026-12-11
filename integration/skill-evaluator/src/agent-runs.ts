// An agent's run on a case: a working copy of the prepared project, with the case's project laid over it and
// committed, the agent started in it with homes of its own and the run's environment, and what it left: its stream,
// its log, and the diff of what it changed since the run started.
import type { ToolDirectories } from './agent-tools.ts';
import { adapterOf, type Agent, type AgentHomes } from './agents/index.ts';
import { type ApiServerUrls, fillInUrls } from './api-server.ts';
import type { CaseProjects } from './case-references.ts';
import type { Finished } from './child-processes.ts';
import { type Filesystem, writeJsonTo } from './filesystem.ts';
import type { ResultsDirectory } from './results/results-directory.ts';
import type { PlannedRun } from './results/schemas.ts';
import type { Change } from './rules.ts';
import { RunEnvironment } from './run-environment.ts';
import { exclusionsOf, type RunRepository } from './run-repository.ts';
import { hostsBlockedIn, runsTheTests, type SandboxDenial } from './sandbox-denials.ts';
import type { Case, Project } from './specs.ts';
import type { Work } from './work.ts';
import type { WorkingCopy } from './working-copy-paths.ts';

/** Starts an agent's command, with its output in files, and stops it when it runs out of time, as spawnWithTimeout does */
export type StartAgent = (
    command: string,
    args: string[],
    options: { cwd: string, env: NodeJS.ProcessEnv, stdout: string, stderr: string, timeoutMs: number },
) => Promise<Finished>;

/** The project the runs start from, as it was prepared: where it is, and its fingerprint then */
export class PreparedProject {

    static of(directory: string, fingerprint: string): PreparedProject {
        return new PreparedProject(directory, fingerprint);
    }

    readonly directory: string;
    /** fingerprintOf the project, once it was prepared, which every run's copy of it is to have */
    readonly fingerprint: string;

    private constructor(directory: string, fingerprint: string) {
        this.directory = directory;
        this.fingerprint = fingerprint;
    }

    toString(): string {
        return this.directory;
    }

    toJSON(): { directory: string, fingerprint: string } {
        return { directory: this.directory, fingerprint: this.fingerprint };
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
    /** The hosts other than the local API server the tests were sent to, which the sandbox blocked, as its results save them */
    readonly testsSentTo: readonly string[];
    /** The run's working copy, with its real path as it was before the agent ran */
    readonly workingCopy: WorkingCopy;
    /**
     * What the pattern rules score of the run: the files its diff added lines to, and the project's as it started, read
     * from the harness's repository as soon as the diff is made, before anything else runs in the working copy
     */
    readonly change: Change;
}

export interface AgentRunsDependencies {
    projects: CaseProjects;
    filesystem: Pick<Filesystem, 'remove' | 'makeDirectory' | 'writeFile' | 'readFile' | 'resolve'>;
    /** Copies the prepared project, with its node_modules, keeping its links and modes as they are */
    copyProject: (from: string, to: string) => void;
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
    /** What fingerprintOf says of a directory: every entry's path, kind and mode, a file's contents and a link's target */
    fingerprint: (directory: string) => string;
}

export class AgentRuns {

    private readonly dependencies: AgentRunsDependencies;

    constructor(dependencies: AgentRunsDependencies) {
        this.dependencies = dependencies;
    }

    /** The project in `directory`, as it is now, once it's prepared and before any run, which every run's copy is to match */
    prepared(directory: string): PreparedProject {
        return PreparedProject.of(directory, this.dependencies.fingerprint(directory));
    }

    /**
     * Runs the planned run's agent on `found`, its case, in a copy of `prepared`, the project with the packages
     * installed, with `project` laid over it, and the local API server's `urls` filled in. Saves the agent's stream,
     * its log and the run's diff in the run's results. It refuses a project that isn't as it was prepared, which an
     * earlier run's agent could have changed, were its sandbox to let it write there, before copying it, and a copy
     * that isn't as the project is.
     */
    async perform(planned: PlannedRun, found: Case, project: Project, prepared: PreparedProject, urls: ApiServerUrls): Promise<PerformedRun> {
        const { projects, filesystem, copyProject, repository, prepareHomes, temporaryDirectory, tools, locate, startAgent, work, results, models, runTimeoutMinutes, host, fingerprint } = this.dependencies;

        // the project is checked before it's copied, since copying one an agent changed, such as to a link, or with a
        // directory no one can read, could change files elsewhere, or stop the harness, and its copy is checked after
        let now: string | undefined;
        let unreadable: Error | undefined;
        try {
            now = fingerprint(prepared.directory);
        }
        catch (error) {
            unreadable = error as Error;
        }
        if (now !== prepared.fingerprint) {
            const said = unreadable === undefined ? '' : `, as reading it says: ${ unreadable.message.split('\n')[0] }`;
            throw new Error(`the prepared project, in ${ prepared.directory }, isn't as it was prepared: an earlier run's agent may have changed it${ said }`, unreadable === undefined ? undefined : { cause: unreadable });
        }
        const directory = work.run(planned.id);
        filesystem.remove(directory);
        copyProject(prepared.directory, directory);
        if (fingerprint(directory) !== prepared.fingerprint) {
            throw new Error(`the copy of the prepared project in ${ directory } isn't as the project, in ${ prepared.directory }, is: it may have a named pipe or a socket, which aren't copied, or something changed one of them while it was copied`);
        }
        // its real path resolved now, before the agent runs, so the run's scoring can refuse one the agent moved
        const workingCopy = projects.at(directory);
        projects.layOver(workingCopy, project, urls);
        const start = repository.start(directory, exclusionsOf(project.definition));

        const homes = prepareHomes(work.homes(planned.id), work.npmCache, tools, temporaryDirectory(planned.id));
        const env = RunEnvironment.of(directory, project.definition.directories ?? {}).forAgent(planned.agent, homes, host, tools);
        const { command, args } = adapterOf(planned.agent).command(models[planned.agent], fillInUrls(found.prompt, urls));

        const files = results.run(planned.id);
        filesystem.makeDirectory(files.directory);
        // what the agent changed is saved however its run ended, such as with its output lost; when the diff is refused
        // too, the error says why, and why the agent's run failed
        // started from where the host's PATH has it, since the PATH it's given may not have it
        const finished = await startAgent(locate(command) ?? command, args, { cwd: directory, env, stdout: files.stream, stderr: files.agentLog, timeoutMs: runTimeoutMinutes * 60_000 })
            .catch((error: unknown) => error instanceof Error ? error : new Error(String(error)));
        let change: Change;
        try {
            const diff = repository.diffSince(directory, start);
            filesystem.writeFile(files.diff, diff);
            change = repository.changeSince(directory, start, diff);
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
        // the hosts the tests were sent to, rather than the local API server, which the sandbox blocked
        const testsSentTo = hostsBlockedIn(testCalls.flatMap(({ output }) => output));
        writeJsonTo(filesystem, files.shell, { testCommands, testsSentTo, sandboxDenials });
        return { id: planned.id, ...finished, environment: Object.keys(env).sort(), sandboxDenials, testCommands, testsSentTo, workingCopy, change };
    }
}
