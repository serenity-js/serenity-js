import { execFile } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { agentFailureOf, exitedWithError, outcomeOf, PROBE_HEADER, probesFor } from '../src/outcome.ts';
import { describeNeedingAPort } from './needs-a-port.ts';

describe('outcomeOf', () => {

    const passed = { exitCode: 0, log: '' };
    const failed = (log: string) => ({ exitCode: 1, log });

    it('is correct when tsc --noEmit and npm test both pass', () => {
        expect(outcomeOf({ tsc: passed, test: passed, networkFailure: false })).toBe('correct');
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

        it('lists the URLs that get no response, and counts any response, even an error status, as reached', async () => {
            const closed = 'http://127.0.0.1:9/latest';

            expect(await unreachable([ reachable, closed ])).toEqual([ closed ]);
        });

        it("says in each request that it's a probe, so the local API server doesn't log it as npm test's", async () => {
            probes.length = 0;

            await unreachable([ reachable ]);

            expect(probes).toEqual([ true ]);
        });
    });
});
