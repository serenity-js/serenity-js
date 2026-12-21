// Whether a run's code works: tsc --noEmit and npm test both pass. When something other than the code stopped the run,
// tsc and npm test say nothing of what the agent can do, so the run is a failure, which the correctness rate and the
// comparison leave out, by whose it was: the evaluator's set-up, such as a credential its service rejected, or an npm
// test that couldn't reach the local API server; the agent's sandbox, which refused its tests or type check; or the
// agent's own, when it crashed or never attempted a tool call. failures.ts tells which, from the run's files. The
// scenarios call the local API server, which the harness also probes when npm test fails: one that doesn't answer stops
// the evaluation.

import { Agent as HttpAgent, get as httpGet } from 'node:http';
import { Agent as HttpsAgent, get as httpsGet } from 'node:https';

export type Outcome = 'correct' | 'incorrect' | 'setup-failure' | 'sandbox-failure' | 'agent-failure' | 'no-change';

/** The outcomes of a run that couldn't run, by whose problem it was */
export type FailureOutcome = 'setup-failure' | 'sandbox-failure' | 'agent-failure';

/** Why a run couldn't run, and whose problem it was */
export interface Failure {
    outcome: FailureOutcome;
    why: string;
}

export interface CommandResult {
    exitCode: number;
    /** What the command printed, stdout and stderr together */
    log: string;
    /** It ran under sandbox-exec */
    sandboxed?: boolean;
}

/** The APIs the local server stands in for, which a request's scenarios can call. */
export const APIS = [ 'mathjs', 'frankfurter' ] as const;
export type Api = typeof APIS[number];

/** What the harness requests of the local API server to check that each API is up. */
const PROBES: Record<Api, (urls: { mathjs: string, frankfurter: string }) => string> = {
    mathjs: urls => `${ urls.mathjs }?expr=1`,
    frankfurter: urls => `${ urls.frankfurter }/latest`,
};

/** The probes of the APIs a run's case needs, as its case.json lists them, on the run's local API server. */
export function probesFor(apis: Api[], urls: { mathjs: string, frankfurter: string }): string[] {
    return apis.map(api => PROBES[api](urls));
}

/** The header the harness's probes send, so the server's log tells them from the agent's and npm test's requests. */
export const PROBE_HEADER = 'x-skill-evaluator-probe';

/** The HTTP client the probe requests with: `http.get`, and `https.get` for an https URL, with an agent of its own, as `httpGet` has them */
export type HttpGet = (
    url: string,
    options: { timeout?: number, headers?: Record<string, string> },
    onResponse: (response: { resume(): unknown }) => void,
) => { on(event: 'timeout' | 'error', listener: () => void): unknown, destroy(): unknown };

// an agent of its own, so a proxy the environment names doesn't stand between the harness and the local server
const httpGetOfItsOwn: HttpGet = (url, options, onResponse) => url.startsWith('https:')
    ? httpsGet(url, { ...options, agent: new HttpsAgent() }, onResponse)
    : httpGet(url, { ...options, agent: new HttpAgent() }, onResponse);

/**
 * A probe that requests with `get`: the URLs that get no response within the timeout. Any response, even an error status,
 * means the host is reachable.
 */
export function probeWith({ get }: { get: HttpGet }): (urls: string[], timeoutMs?: number) => Promise<string[]> {
    return async (urls, timeoutMs = 10_000) => {
        const reached = await Promise.all(urls.map(url => new Promise<boolean>(resolve => {
            const request = get(url, { timeout: timeoutMs, headers: { [PROBE_HEADER]: '1' } }, response => {
                response.resume();
                resolve(true);
            });
            request.on('timeout', () => request.destroy());
            request.on('error', () => resolve(false));
        })));
        return urls.filter((_, index) => ! reached[index]);
    };
}

/** The URLs that get no response within the timeout. Any response, even an error status, means the host is reachable. */
export const unreachable = probeWith({ get: httpGetOfItsOwn });

/** What an agent failure says of its cause, when nothing else the harness can tell from the run's files explains it */
const NO_OTHER_CAUSE = "with no sign that its credential, the evaluator's set-up or its sandbox stopped it";

/**
 * Why the agent didn't do the run's work, or `undefined` when it did, as its stream says, once nothing else explains
 * it: it exited without attempting a tool call, or it crashed, exiting with an error the timeout didn't cause. One that
 * attempted none left the project as it started, which compiles and passes its tests, so tsc and npm test can't tell the
 * run from a correct one. An agent that the timeout stopped isn't a failure, unless it never attempted a tool call. One
 * that attempted tool calls, all of which failed, such as a command that exited with an error, did the work, and is
 * scored by what it left. A run whose agent crashed, or was stopped, and left a stream that can't be read is an agent
 * failure too, which run-scoring.ts says why of.
 */
export function agentFailureOf({ exitCode, timedOut, attemptedToolCalls }: { exitCode: number, timedOut: boolean, attemptedToolCalls: number }): string | undefined {
    if (attemptedToolCalls === 0) {
        return `${ timedOut ? 'the timeout stopped the agent before it attempted a tool call' : 'the agent exited without attempting a tool call' }, ${ NO_OTHER_CAUSE }`;
    }
    const crashed = exitedWithError({ exitCode, timedOut });
    return crashed === undefined ? undefined : `${ crashed }, ${ NO_OTHER_CAUSE }`;
}

/** That the agent crashed, exiting with an error, or `undefined` when it didn't, or the timeout stopped it */
export function exitedWithError({ exitCode, timedOut }: { exitCode: number, timedOut: boolean }): string | undefined {
    return exitCode !== 0 && ! timedOut ? `the agent crashed: it exited with ${ exitCode }` : undefined;
}

/**
 * The outcome of a run, given its tsc, its npm test, and why it couldn't run, if it couldn't, which comes first: the
 * run says nothing about the code or the skills. Then whether its diff changed anything in the project, which it does
 * unless `changed` says it didn't: a project the agent left as it was passes what it passed before, so a run that
 * changed nothing is never correct, whatever tsc and npm test say. A run whose code compiles and passes its tests is
 * correct when it's `done`, as its case's done checks say, which is when its tests fail against the case's wrong
 * answers, and what the case says it must leave is there.
 */
export function outcomeOf({ tsc, test, failure, changed = true, done = true }: { tsc: CommandResult, test: CommandResult, failure?: Failure, changed?: boolean, done?: boolean }): Outcome {
    if (failure) {
        return failure.outcome;
    }
    if (! changed) {
        return 'no-change';
    }
    if (tsc.exitCode !== 0) {
        return 'incorrect';
    }
    return test.exitCode === 0 && done ? 'correct' : 'incorrect';
}
