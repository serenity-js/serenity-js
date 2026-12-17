import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { Evaluator } from '../server/evaluator.ts';
import { createHandler, LIMITS } from '../server/server.ts';
import { urlsOf } from '../src/api-server.ts';
import { PROBE_HEADER } from '../src/outcome.ts';

// The local API server's answers, from its request handler, called with a request and a response of its own, so they
// need no port: api-server.spec.ts has the few that listen.

const PORT = 4170;

interface Answer { status: number, type: string, body: string, headers: Record<string, string> }

interface Options { method?: string, body?: unknown, raw?: string, type?: string, host?: string, headers?: Record<string, string> }

/** A request to the handler, for a path, or a URL, whose Host is the server's own unless `host` says another. `body` is sent as JSON, with its content type; `raw`, as it is, with `type`. */
function requestTo(url: string, { method = 'GET', body, raw, type, host, headers = {} }: Options): IncomingMessage {
    const sent = raw ?? (body === undefined ? undefined : JSON.stringify(body));
    const contentType = type ?? (body === undefined ? undefined : 'application/json');
    const target = new URL(url, `http://127.0.0.1:${ PORT }`);
    const stream = new Readable({ read() { /* nothing to read until push */ } });
    if (sent !== undefined) {
        stream.push(sent);
    }
    stream.push(null);
    return Object.assign(stream, {
        method,
        url: `${ target.pathname }${ target.search }`,
        headers: { host: host ?? target.host, ...contentType ? { 'content-type': contentType } : {}, ...headers },
    }) as unknown as IncomingMessage;
}

/** A response that records what's written to it, as the handler writes to a ServerResponse, and resolves once it's ended. */
function recordedResponse(): { response: ServerResponse, answered: Promise<Answer> } {
    let resolve!: (answer: Answer) => void;
    const answered = new Promise<Answer>(done => resolve = done);
    const state = { status: 0, headers: {} as Record<string, string>, headersSent: false };
    const response = {
        get headersSent() { return state.headersSent; },
        writeHead(status: number, headers: Record<string, string>) {
            Object.assign(state, { status, headers, headersSent: true });
            return response;
        },
        end(body = '') {
            resolve({ status: state.status, type: String(state.headers['content-type']), body, headers: state.headers });
        },
    } as unknown as ServerResponse;
    return { response, answered };
}

describe("the local API server's answers", () => {

    let directory: string;
    let log: string;
    let evaluator: Evaluator;
    let handle: ReturnType<typeof createHandler>;

    beforeAll(() => {
        directory = mkdtempSync(join(tmpdir(), 'skill-evaluator-handler-'));
        log = join(directory, 'requests.jsonl');
        evaluator = new Evaluator(LIMITS);
        handle = createHandler({ port: PORT, log, evaluator });
    });
    afterAll(async () => {
        await evaluator.close();
        rmSync(directory, { recursive: true, force: true });
    });

    /** What the server answers `url`, called as a client would, but with no port */
    async function callWithHeaders(url: string, options: Options = {}): Promise<Answer> {
        const { response, answered } = recordedResponse();
        await handle(requestTo(url, options), response);
        return answered;
    }

    async function call(url: string, options: Options = {}): Promise<{ status: number, type: string, body: string }> {
        const { status, type, body } = await callWithHeaders(url, options);
        return { status, type, body };
    }

    /** The server, as the specs below used to start one: its URLs, its port and the requests it logged */
    const server = {
        port: PORT,
        urls: { mathjs: '/v4/', frankfurter: '/v1' },
        requests: () => readFileSync(log, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line) as { method: string, path: string, probe: boolean }),
    };

    it('says where it listens: 127.0.0.1, on the port the harness picked', () => {
        expect(urlsOf(PORT)).toEqual({ mathjs: `http://127.0.0.1:${ PORT }/v4/`, frankfurter: `http://127.0.0.1:${ PORT }/v1` });
    });

    describe('the math.js API v4', () => {

        it.each([
            [ '2 + 2',                '4' ],
            [ '5 inch to cm',         '12.7 cm' ],
            [ '10 / 4',               '2.5' ],
            [ 'det([[1, 2], [3, 4]])', '-2' ],
            [ '2*(7-3)',              '8' ],
        ])('answers GET ?expr=%s with %s, as text/html, as api.mathjs.org does', async (expression, expected) => {
            const response = await call(`${ server.urls.mathjs }?expr=${ encodeURIComponent(expression) }`);

            expect(response).toMatchObject({ status: 200, body: expected });
            expect(response.type).toBe('text/html; charset=utf-8');
        });

        it('answers GET without the trailing slash, as the template asks for it', async () => {
            expect((await call(`http://127.0.0.1:${ server.port }/v4?expr=${ encodeURIComponent('2 + 2') }`)).body).toBe('4');
        });

        it('rounds a GET to the given number of significant digits', async () => {
            expect((await call(`${ server.urls.mathjs }?expr=${ encodeURIComponent('2/3') }&precision=3`)).body).toBe('0.667');
        });

        it('answers an expression it cannot evaluate with status 400 and "Error: " and the message, as text/html', async () => {
            const response = await call(`${ server.urls.mathjs }?expr=2+%2B`);

            expect(response).toEqual({ status: 400, type: 'text/html; charset=utf-8', body: 'Error: Unexpected end of expression (char 4)' });
        });

        it(`says "Error: " for any of math.js's errors, whatever its type`, async () => {
            const response = await call(`${ server.urls.mathjs }?expr=${ encodeURIComponent('[1, 2][5]') }`);

            // an IndexError, which String() would give as "IndexError: …"
            expect(response).toMatchObject({ status: 400, body: 'Error: Index out of range (5 > 2)' });
        });

        it('answers a GET without expr with status 400 and the error, as text/html', async () => {
            expect(await call(server.urls.mathjs)).toEqual({ status: 400, type: 'text/html; charset=utf-8', body: 'Error: Required query parameter "expr" missing in url.' });
        });

        it.each([
            [ { expr: [ '2 + 2', '5 - 3' ] },                  { result: [ '4', '2' ], error: null } ],
            [ { expr: '2 + 2' },                               { result: '4', error: null } ],
            [ { expr: [ '1 / 3' ], precision: 3 },             { result: [ '0.333' ], error: null } ],
            [ { expr: [ '10 / 2' ], precision: 3 },            { result: [ '5' ], error: null } ],
            [ { expr: [ '2 ^ 64' ], precision: 3 },            { result: [ '1.84e+19' ], error: null } ],
        ])('answers POST %j with %j, as JSON', async (body, expected) => {
            const response = await call(`http://127.0.0.1:${ server.port }/v4`, { method: 'POST', body });

            expect(response.status).toBe(200);
            expect(response.type).toMatch(/^application\/json/);
            expect(JSON.parse(response.body)).toEqual(expected);
        });

        it('answers a POST it cannot evaluate with status 400, no result and the error', async () => {
            const response = await call(server.urls.mathjs, { method: 'POST', body: { expr: '2 +' } });

            expect(response.status).toBe(400);
            expect(response.type).toBe('application/json; charset=utf-8');
            expect(JSON.parse(response.body)).toEqual({ result: null, error: 'Error: Unexpected end of expression (char 4)' });
        });

        // api.mathjs.org's Express app parses JSON objects and lists, and answers anything else with its error page
        const EXPRESS_BAD_REQUEST = '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>Error</title>\n</head>\n<body>\n<pre>Bad Request</pre>\n</body>\n</html>\n';

        it.each([ [ {} ], [ [] ] ])('answers a POST of %j, an empty JSON object or list, with status 400, and the error with the hint about the content type, as text/html', async body => {
            expect(await call(server.urls.mathjs, { method: 'POST', body })).toEqual({
                status: 400,
                type: 'text/html; charset=utf-8',
                // sic: "sent", as api.mathjs.org says
                body: 'Error: Required field "expr" missing in JSON body. Did you sent a header "content-type: application/json"?',
            });
        });

        it.each([ [ { precision: 3 } ], [ [ '2 + 2' ] ] ])('answers a POST of %j, a JSON object or list without expr, with status 400, and the error without the hint, as text/html', async body => {
            expect(await call(server.urls.mathjs, { method: 'POST', body })).toEqual({
                status: 400,
                type: 'text/html; charset=utf-8',
                body: 'Error: Required field "expr" missing in JSON body.',
            });
        });

        it.each([
            [ 'null',                                   { body: null } ],
            [ 'a number',                               { body: 42 } ],
            [ 'a JSON string',                          { body: '2 + 2' } ],
            [ "a body that isn't JSON",                 { raw: '{"expr": "2 + 2"', type: 'application/json' } ],
            [ 'a form',                                 { raw: 'expr=2%2B2', type: 'application/x-www-form-urlencoded' } ],
        ])("answers a POST of %s, which isn't a JSON object or list, with status 400 and Express's error page, and keeps answering", async (_, request) => {
            expect(await call(server.urls.mathjs, { method: 'POST', ...request })).toEqual({ status: 400, type: 'text/html; charset=utf-8', body: EXPRESS_BAD_REQUEST });
            expect((await call(`${ server.urls.mathjs }?expr=2%2B2`)).body).toBe('4');
        });
    });

    describe('limits', () => {

        it('answers an expression that needs more memory than it allows with status 400 and the error, and keeps answering', async () => {
            const response = await call(`${ server.urls.mathjs }?expr=${ encodeURIComponent('size(zeros(20000, 20000))') }`);

            expect(response).toEqual({ status: 400, type: 'text/html; charset=utf-8', body: 'Error: Evaluation ran out of memory (limit 256 MB)' });
            expect((await call(`${ server.urls.mathjs }?expr=2%2B2`)).body).toBe('4');
        });

        it('answers a POST of an expression that needs more memory than it allows with the error, and keeps answering', async () => {
            const response = await call(server.urls.mathjs, { method: 'POST', body: { expr: 'size(zeros(20000, 20000))' } });

            expect(response.status).toBe(400);
            expect(JSON.parse(response.body)).toEqual({ result: null, error: 'Error: Evaluation ran out of memory (limit 256 MB)' });
            expect((await call(`${ server.urls.mathjs }?expr=2%2B2`)).body).toBe('4');
        });

        it('refuses an expression longer than 1000 characters', async () => {
            const response = await call(`${ server.urls.mathjs }?expr=${ encodeURIComponent(`1${ '+1'.repeat(600) }`) }`);

            expect(response).toEqual({ status: 400, type: 'text/html; charset=utf-8', body: 'Error: Expression too long: 1201 characters, and the limit is 1000' });
        });

        it('refuses a POST of more than 100 kB with status 413, and keeps answering', async () => {
            const response = await call(server.urls.mathjs, { method: 'POST', body: { expr: '1', padding: 'x'.repeat(200 * 1024) } });

            expect(response.status).toBe(413);
            expect((await call(`${ server.urls.mathjs }?expr=2%2B2`)).body).toBe('4');
        });
    });

    describe('who it answers', () => {

        it('sends no CORS headers, so a web page cannot read its answers', async () => {
            const response = await callWithHeaders(`${ server.urls.mathjs }?expr=2%2B2`);

            expect(response.status).toBe(200);
            expect(Object.keys(response.headers).filter(name => name.startsWith('access-control-'))).toEqual([]);
        });

        it.each([ 'localhost', '127.0.0.1' ])('answers a request for %s on its port', async name => {
            expect((await call(`${ server.urls.mathjs }?expr=2%2B2`, { host: `${ name }:${ server.port }` })).body).toBe('4');
        });

        it.each([
            [ 'a name of a web page',      () => `attacker.example.com:${ server.port }` ],
            [ 'another port',              () => `127.0.0.1:${ server.port + 1 }` ],
            [ 'no port',                   () => '127.0.0.1' ],
        ])('refuses a request for %s with status 403, and does not log it', async (_what, host) => {
            const logged = server.requests().length;

            const response = await call(`${ server.urls.mathjs }?expr=2%2B2`, { host: host() });

            expect(response.status).toBe(403);
            expect(response.body).toContain('Forbidden');
            expect(server.requests()).toHaveLength(logged);
        });
    });

    describe('the Frankfurter API v1', () => {

        it("answers the latest rate in Frankfurter's format, with a fixed rate and date", async () => {
            const response = await call(`${ server.urls.frankfurter }/latest?base=EUR&symbols=USD`);

            expect(response.status).toBe(200);
            expect(response.type).toMatch(/^application\/json/);
            expect(JSON.parse(response.body)).toEqual({ amount: 1, base: 'EUR', date: '2026-11-13', rates: { USD: 1.1052 } });
        });

        it('answers every rate it has without symbols, and an unknown currency with 404', async () => {
            expect(Object.keys(JSON.parse((await call(`${ server.urls.frankfurter }/latest?base=EUR`)).body).rates)).toContain('GBP');
            expect((await call(`${ server.urls.frankfurter }/latest?base=EUR&symbols=XXX`)).status).toBe(404);
        });
    });

    it('logs the requests it answers', async () => {
        await call(`${ server.urls.mathjs }?expr=1`);

        expect(server.requests().at(-1)).toMatchObject({ method: 'GET', path: '/v4/?expr=1', probe: false });
    });

    it("logs the harness's probes as probes, so they don't count as npm test's requests", async () => {
        await call(`${ server.urls.mathjs }?expr=1`, { headers: { [PROBE_HEADER]: '1' } });

        expect(server.requests().at(-1)).toMatchObject({ method: 'GET', path: '/v4/?expr=1', probe: true });
    });
});
