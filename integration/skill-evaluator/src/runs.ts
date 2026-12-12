// What keeps the runs from starting, the model a run used, and how the harness's checks run: sandboxed, in the
// environment run-environment.ts gives them. check-references and run run their checks with these.
import { writeFileSync } from 'node:fs';

import { type Agent, credentialProblems, otherProblems } from './agents/index.ts';
import { complete } from './child-processes.ts';
import type { Config } from './config.ts';
import type { CommandResult } from './outcome.ts';
import { RunEnvironment } from './run-environment.ts';
import { checksSandboxFor, SANDBOX_EXEC } from './sandbox.ts';

/**
 * What keeps the runs from starting, for the agents about to run only: their pins and credentials, Copilot's personal
 * skills, and the sandbox of the harness's checks. So a Kiro-only run starts without anything of Copilot's.
 */
export function preflightProblems(
    agents: Agent[], config: Config, env: NodeJS.ProcessEnv,
    { home, sandboxProblems: sandbox }: { home: string, sandboxProblems: () => string[] },
): string[] {
    const unpinned = agents.filter(agent => ! config.models[agent]);
    return [
        ...(unpinned.length > 0 ? [ `pin the model of ${ unpinned.join(' and ') } in integration/skill-evaluator/config.json before the runs` ] : []),
        ...credentialProblems(agents, env),
        ...otherProblems(agents, home),
        ...sandbox(),
    ];
}

/** A pin that takes whichever model the agent picks, for a robustness check, rather than a model of its own. */
export const AUTO = 'auto';

/**
 * Whether the model a run's stream reports is the pinned one: another model stops the evaluation, none is flagged.
 * With a pin of "auto", any model the stream reports is fine; result.json records it, and the summary breaks it down.
 */
export function modelProblem(pinned: string, reported: string[]): { stop: string | undefined, unreported: boolean } {
    if (reported.length === 0) {
        return { stop: undefined, unreported: true };
    }
    const others = reported.filter(model => model !== pinned);
    if (pinned === AUTO || others.length === 0) {
        return { stop: undefined, unreported: false };
    }
    return { stop: `the run used ${ others.join(', ') }, but config.json pins ${ pinned }`, unreported: false };
}

export interface CheckOptions {
    env?: NodeJS.ProcessEnv;
    /** Run without sandbox-exec: only given --unsandboxed, where sandbox-exec isn't available */
    unsandboxed?: boolean;
    /** The sandbox-exec to run the checks under; another only in the specs, to stand in for its refusal */
    sandboxExec?: string;
    /** The directories the project's code reads and writes, by environment variable, as its project.json names them */
    directories?: Record<string, string>;
    /** The real path of `cwd`, as the harness resolved it before anything sandboxed ran in it, for the sandbox to open as it is */
    realDirectory?: string;
}

/**
 * One of the harness's commands, such as tsc or npm test, in a run's directory, sandboxed, without credentials.
 * Throws CommandDidNotStart when the command couldn't start: a spawn error, such as ENOENT or EACCES, or sandbox-exec's
 * refusal. A command its timeout stopped returns a failure, whose log says it timed out.
 */
export function resultOf(command: string, args: string[], cwd: string, logFile: string, timeoutMinutes: number, { env = process.env, unsandboxed = false, sandboxExec = SANDBOX_EXEC, directories = {}, realDirectory }: CheckOptions = {}): CommandResult {
    const run = RunEnvironment.of(cwd, directories);
    const [ environment, paths ] = [ run.forChecks(env), run.sandboxPaths(env, realDirectory) ];
    const isSandboxed = ! unsandboxed;
    const done = complete(command, args, {
        cwd, env: environment, timeoutMs: timeoutMinutes * 60_000, maxBuffer: 64 * 1024 * 1024,
        ...(isSandboxed ? { sandbox: { checks: checksSandboxFor(process.platform, { executable: sandboxExec }), paths } } : {}),
    });
    // a command killed by its timeout ran, and failed; that's the run's to answer for
    if (done.timedOut) {
        const log = `${ done.stdout }${ done.stderr }\n${ command } ${ args.join(' ') } timed out after ${ timeoutMinutes * 60 } s${ done.signal ? `, and was stopped with ${ done.signal }` : '' }\n`;
        writeFileSync(logFile, log);
        return { exitCode: done.status ?? 124, log, sandboxed: isSandboxed };
    }
    const result: CommandResult = done.failed
        ? { exitCode: done.status ?? 1, log: `${ done.stdout }${ done.stderr }`, sandboxed: isSandboxed }
        : { exitCode: 0, log: done.stdout, sandboxed: isSandboxed };
    writeFileSync(logFile, result.log);
    return result;
}

