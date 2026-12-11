// What the harness needs to know about an agent to run it, and to read what it did: one adapter per agent, in a module
// of its own, registered in index.ts.
import type { ToolDirectories } from '../agent-tools.ts';
import type { SandboxDenial } from '../sandbox-denials.ts';
import type { SkillDirectories } from '../skill-directories.ts';
import type { ShellCall, Trace } from '../streams.ts';

/**
 * The hosts the agents' sandboxes let shell commands reach: the local API server, which stands in for the template's
 * math.js API and the exchange rates API, as the cases' `apis` name them. The public APIs themselves aren't reachable.
 */
export const ALLOWED_HOSTS = [ '127.0.0.1', 'localhost' ];

export interface AgentAdapter<Id extends string = string> {
    readonly id: Id;
    /** The agent's executable, on PATH: what the runs start, and what --version is asked of */
    readonly executable: string;
    /**
     * The command that runs the agent on a request, as close to the other agents' as each allows: every tool allowed,
     * shell commands in the agent's OS sandbox, the scenarios' APIs reachable from it, and the model pinned
     */
    command(model: string, prompt: string): { command: string, args: string[] };
    /** The variable that names the agent's home, such as KIRO_HOME */
    readonly homeVariable: string;
    /** Constant variables every run gets for this agent, such as COPILOT_AUTO_UPDATE=false */
    readonly environment: Readonly<Record<string, string>>;
    /**
     * Writes the agent's settings into its empty home, with its sandbox on, letting its shell commands read `tools`,
     * and write in `writable`, the run's own HOME, TMPDIR and npm's cache, as well as in the working copy
     */
    prepareHome(home: string, tools: ToolDirectories, writable: readonly string[]): void;
    /** The variables the agent authenticates with, without the user's login */
    readonly credentials: readonly string[];
    /** The agent's credential in the user's environment, the only one its runs get */
    credentialOf(env: NodeJS.ProcessEnv): Record<string, string>;
    /** Why the agent can't authenticate, when the user's environment doesn't have its credential */
    credentialProblem(env: NodeJS.ProcessEnv): string | undefined;
    /** Anything else of the user's, in their home directory, that would reach the agent's runs */
    otherProblems(userHome: string): string[];
    /** What the agent did, from its event stream, with its reads of the files in `skills` as its skill reads */
    parseStream(stream: string, run: { timedOut: boolean, skills: SkillDirectories }): Trace;
    /**
     * What its sandbox refused its shell commands, by the lines of their output, in its event stream, once each, in
     * order: a process that couldn't be started for want of permission, a path outside the run's working copy,
     * `workingCopy`, as each of its spellings has it, that the command wasn't permitted, and what the agent's own
     * stream marks as refused. Lines that don't parse are skipped, so a stream cut off at its last line still says
     * what's in the rest.
     */
    sandboxDenials(stream: string, workingCopy: readonly string[]): SandboxDenial[];
    /** The shell calls it made, run or not, in its event stream, in order, each with what it printed, skipping lines that don't parse */
    shellCalls(stream: string): ShellCall[];
    /**
     * Where the agent finds skills, and how a user links their dependencies' skills for it with `npx skills`:
     * - reads: the project directories the agent reads skills from
     * - cliAgent: the skills CLI's ID for the agent
     * - directory: the project directory the CLI links them into, one of `reads`
     * - needs: a directory the project needs before the CLI links into it at all
     * - agentDirectories: the project directories that hold agents' own configuration and skills, rather than the
     *   project's, which the command that runs the cases is to leave out of a run's diff whole
     */
    readonly skills: { readonly reads: readonly string[], readonly cliAgent: string, readonly directory: string, readonly needs?: string, readonly agentDirectories: readonly string[] };
}
