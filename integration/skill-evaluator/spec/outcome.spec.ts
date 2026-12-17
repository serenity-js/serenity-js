import { execFile } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { agentFailureOf, exitedWithError, type HttpGet, outcomeOf, PROBE_HEADER, probesFor, probeWith } from '../src/outcome.ts';
import { describeNeedingAPort } from './needs-a-port.ts';

describe('outcomeOf', () => {

    const passed = { exitCode: 0, log: '' };
    const failed = (log: string) => ({ exitCode: 1, log });

    it('is correct when tsc --noEmit and npm test both pass', () => {
        expect(outcomeOf({ tsc: passed, test: passed, networkFailure: false })).toBe('correct');
    });

    it('is never correct when the agent changed nothing in the project, whatever tsc and npm test say of what it started as', () => {
        expect(outcomeOf({ tsc: passed, test: passed, networkFailure: false, changed: false })).toBe('no-change');
        expect(outcomeOf({ tsc: { exitCode: 2, log: 'error TS2322' }, test: failed('x'), networkFailure: false, changed: false })).toBe('no-change');
        expect(outcomeOf({ tsc: passed, test: passed, networkFailure: false, changed: true })).toBe('correct');
    });

    it('is an agent failure, not no change, when the agent errored or made no tool calls, whose project is unchanged too', () => {
        expect(outcomeOf({ tsc: passed, test: passed, networkFailure: false, changed: false, agentFailure: 'the agent made no tool calls' })).toBe('agent-failure');
    });

    it('is incorrect when either fails for a reason of its own', () => {
        expect(outcomeOf({ tsc: { exitCode: 2, log: 'error TS2322' }, test: passed, networkFailure: false })).toBe('incorrect');
        expect(outcomeOf({ tsc: passed, test: failed('AssertionError: Expected the rate to be greater than 0'), networkFailure: false })).toBe('incorrect');
    });

    it('is a network failure when npm test failed while the APIs were unreachable', () => {
        expect(outcomeOf({ tsc: passed, test: failed('Error: getaddrinfo ENOTFOUND api.mathjs.org'), networkFailure: true })).toBe('network-failure');
    });

    it('is incorrect when npm test fails while the APIs are reachable, as with a host the agent got wrong', () => {
        expect(outcomeOf({ tsc: passed, test: failed('Error: getaddrinfo ENOTFOUND api.frankfurter.app'), networkFailure: false })).toBe('incorrect');
    });

    it("is an agent failure when the agent errored or made no tool calls, however the untouched template's tsc and npm test do", () => {
        expect(outcomeOf({ tsc: passed, test: passed, networkFailure: false, agentFailure: 'the agent made no tool calls' })).toBe('agent-failure');
        expect(outcomeOf({ tsc: { exitCode: 2, log: '' }, test: failed('x'), networkFailure: true, agentFailure: 'the agent exited with 1' })).toBe('agent-failure');
    });

    it('is incorrect when tsc fails, whatever happens to npm test', () => {
        expect(outcomeOf({ tsc: { exitCode: 2, log: 'error TS2322' }, test: failed('Error: getaddrinfo ENOTFOUND api.mathjs.org'), networkFailure: true })).toBe('incorrect');
    });
});

describe('agentFailureOf', () => {

    it('is none when the agent exited with 0 after completing tool calls', () => {
        expect(agentFailureOf({ exitCode: 0, timedOut: false, completedToolCalls: 4 })).toBeUndefined();
    });

    it('is none when the agent was stopped by the timeout after completing tool calls, which the run scores as far as it goes', () => {
        expect(agentFailureOf({ exitCode: 1, timedOut: true, completedToolCalls: 4 })).toBeUndefined();
    });

    it('says the agent exited with an error, naming the exit code', () => {
        expect(agentFailureOf({ exitCode: 1, timedOut: false, completedToolCalls: 4 })).toMatch(/exited with 1/);
    });

    it('says the agent made no tool calls, as when it refused to start, even when it exited with 0 or ran out of time', () => {
        expect(agentFailureOf({ exitCode: 0, timedOut: false, completedToolCalls: 0 })).toMatch(/no tool calls/);
        expect(agentFailureOf({ exitCode: 1, timedOut: true, completedToolCalls: 0 })).toMatch(/no tool calls/);
    });
});

describe('exitedWithError', () => {

    it('says the agent exited with its exit code, unless that was the timeout stopping it, or the exit code was 0', () => {
        expect(exitedWithError({ exitCode: 1, timedOut: false })).toBe('the agent exited with 1');
        expect(exitedWithError({ exitCode: 143, timedOut: true })).toBeUndefined();
        expect(exitedWithError({ exitCode: 0, timedOut: false })).toBeUndefined();
    });
});

describe('probesFor', () => {

    const urls = { mathjs: 'http://127.0.0.1:4567/v4/', frankfurter: 'http://127.0.0.1:4567/v1' };

    it("probes the local API server, for only the APIs the run's request needs", () => {
        expect(probesFor([ 'mathjs' ], urls)).toEqual([ 'http://127.0.0.1:4567/v4/?expr=1' ]);
        expect(probesFor([ 'mathjs', 'frankfurter' ], urls)).toEqual([ 'http://127.0.0.1:4567/v4/?expr=1', 'http://127.0.0.1:4567/v1/latest' ]);
    });
});

// The harness's probe, with the HTTP client it requests with a double, so these specs need no port: the specs `needing a
// port`, below, have it request a real server.
describe('the probe', () => {

    type Response = { status: number } | 'refused' | 'times out';

    /** An HTTP client that answers each URL as `responses` say, and records what it was asked for */
    function clientAnswering(responses: Record<string, Response>) {
        const requested: Array<{ url: string, headers: Record<string, string>, timeout: number | undefined }> = [];
        const get: HttpGet = (url, options, onResponse) => {
            requested.push({ url, headers: options.headers as Record<string, string>, timeout: options.timeout });
            const request = new EventEmitter() as EventEmitter & { destroy(): void };
            // as a socket that's destroyed does
            request.destroy = () => request.emit('error', new Error('socket hang up'));
            const response = responses[url];
            setImmediate(() => {
                if (response === 'refused') {
                    request.emit('error', Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:9'), { code: 'ECONNREFUSED' }));
                }
                else if (response === 'times out') {
                    request.emit('timeout');
                }
                else {
                    onResponse(Object.assign(new EventEmitter(), { statusCode: response.status, resume: () => undefined }) as unknown as IncomingMessage);
                }
            });
            return request;
        };
        return { get, requested };
    }

    it('lists the URLs that get no response, and counts any response, even an error status, as reached', async () => {
        const closed = 'http://127.0.0.1:9/latest';
        const { get } = clientAnswering({ 'http://127.0.0.1:4170/v4/?expr=1': { status: 404 }, [closed]: 'refused', 'http://127.0.0.1:4170/v4/?expr=2': { status: 500 } });

        expect(await probeWith({ get })([ 'http://127.0.0.1:4170/v4/?expr=1', closed, 'http://127.0.0.1:4170/v4/?expr=2' ])).toEqual([ closed ]);
    });

    it("lists a URL that doesn't answer within the timeout, which it gives the client to stop waiting by", async () => {
        const slow = 'http://127.0.0.1:4170/v1/latest';
        const { get, requested } = clientAnswering({ [slow]: 'times out' });

        expect(await probeWith({ get })([ slow ], 2_000)).toEqual([ slow ]);
        expect(requested.map(({ timeout }) => timeout)).toEqual([ 2_000 ]);
    });

    it("says in each request that it's a probe, so the local API server doesn't log it as npm test's", async () => {
        const urls = [ 'http://127.0.0.1:4170/v4/?expr=1', 'http://127.0.0.1:4170/v1/latest' ];
        const { get, requested } = clientAnswering(Object.fromEntries(urls.map(url => [ url, { status: 200 } ])));

        await probeWith({ get })(urls);

        expect(requested.map(({ url, headers }) => [ url, headers ])).toEqual(urls.map(url => [ url, { [PROBE_HEADER]: '1' } ]));
    });

    it('answers with no URLs to probe, with none unreachable, and asks the client for nothing', async () => {
        const { get, requested } = clientAnswering({});

        expect(await probeWith({ get })([])).toEqual([]);
        expect(requested).toEqual([]);
    });
});

describeNeedingAPort(() => {
    describe('unreachable', () => {

        let server: Server;
        let reachable: string;
        // whether each request the server got says it's one of the harness's probes
        const probes: boolean[] = [];

        beforeAll(async () => {
            server = createServer((request, response) => {
                probes.push(request.headers[PROBE_HEADER] !== undefined);
                response.statusCode = 404;
                response.end();
            });
            await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
            reachable = `http://127.0.0.1:${ (server.address() as AddressInfo).port }/v4/?expr=1`;
        });
        afterAll(() => new Promise<void>(resolve => server.close(() => resolve())));

        /**
         * Calls unreachable in a Node process of its own, which reaches 127.0.0.1 directly even in a sandbox that makes
         * Node's fetch use a proxy: Node only reads NO_PROXY when it starts.
         */
        async function unreachable(urls: string[]): Promise<string[]> {
            const module = pathToFileURL(join(import.meta.dirname, '..', 'src', 'outcome.ts')).href;
            const { stdout } = await promisify(execFile)(process.execPath, [
                '--input-type=module', '--eval', `import { unreachable } from '${ module }'; console.log(JSON.stringify(await unreachable(${ JSON.stringify(urls) }, 2000)))`,
            ], { env: { ...process.env, NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1' } });
            return JSON.parse(stdout) as string[];
        }

        // the real probe and the real HTTP client, in a Node process of its own, as the harness's probe is, against a real server
        it('lists the URLs that get no response, counts any response, even an error status, as reached, and says in the request that it is a probe', async () => {
            probes.length = 0;
            const closed = 'http://127.0.0.1:9/latest';

            expect(await unreachable([ reachable, closed ])).toEqual([ closed ]);
            expect(probes).toEqual([ true ]);
        });
    });
});
