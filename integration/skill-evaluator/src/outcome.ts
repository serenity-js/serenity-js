// Whether a run's code works: tsc --noEmit and npm test both pass. When an agent errored or made no tool calls, tsc and
// npm test say nothing of what it can do, so that run is an agent failure, which the correctness rate leaves out. The
// scenarios call the local API server, which the harness probes when npm test fails: one that doesn't answer is the
// harness's failure, not the run's. network-failure is the outcome the results format keeps for a run whose tests
// couldn't reach the APIs, which no run gets while they're the local server's.

import { Agent as HttpAgent, get as httpGet } from 'node:http';
import { Agent as HttpsAgent, get as httpsGet } from 'node:https';

export type Outcome = 'correct' | 'incorrect' | 'network-failure' | 'agent-failure' | 'no-change';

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

/**
 * Why the agent didn't do the run's work, or `undefined` when it did, as its stream says: it exited with an error, or
 * made no tool calls. One that made none left the project as it started, which compiles and passes its tests, so tsc
 * and npm test can't tell the run from a correct one. An agent that the timeout stopped isn't a failure, unless it
 * never called a tool. A run whose agent exited with an error, or was stopped, and left a stream that can't be read
 * is an agent failure too, which run-scoring.ts says why of.
 */
export function agentFailureOf({ exitCode, timedOut, completedToolCalls }: { exitCode: number, timedOut: boolean, completedToolCalls: number }): string | undefined {
    if (completedToolCalls === 0) {
        return 'the agent made no tool calls';
    }
    return exitedWithError({ exitCode, timedOut });
}

/** That the agent exited with an error, or `undefined` when it didn't, or the timeout stopped it */
export function exitedWithError({ exitCode, timedOut }: { exitCode: number, timedOut: boolean }): string | undefined {
    return exitCode !== 0 && ! timedOut ? `the agent exited with ${ exitCode }` : undefined;
}

/**
 * The outcome of a run, given its tsc, its npm test, whether npm test failed with the APIs down, and why the agent
 * failed, if it did, which comes first: the run says nothing about the code or the skills. Then whether its diff
 * changed anything in the project, which it does unless `changed` says it didn't: a project the agent left as it was
 * passes what it passed before, so a run that changed nothing is never correct, whatever tsc and npm test say.
 */
export function outcomeOf({ tsc, test, networkFailure, agentFailure, changed = true }: { tsc: CommandResult, test: CommandResult, networkFailure: boolean, agentFailure?: string, changed?: boolean }): Outcome {
    if (agentFailure) {
        return 'agent-failure';
    }
    if (! changed) {
        return 'no-change';
    }
    if (tsc.exitCode !== 0) {
        return 'incorrect';
    }
    if (test.exitCode === 0) {
        return 'correct';
    }
    return networkFailure ? 'network-failure' : 'incorrect';
}
