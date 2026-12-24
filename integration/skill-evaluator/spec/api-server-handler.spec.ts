import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { type Evaluating, Evaluator } from '../server/evaluator.ts';
import { createHandler, LIMITS } from '../server/server.ts';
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

/**
 * An evaluator that answers each expression it's told the answer to, and refuses the rest, or the ones it's told to, with
 * the error it's given: what the handler does with an evaluator's refusal doesn't depend on what the real one's limits
 * are, or on how long it takes to reach them.
 */
class EvaluatorDouble implements Evaluating {
    readonly asked: Array<{ expression: string | string[], precision: number | undefined }> = [];
    private readonly answers: Record<string, string>;
    private readonly refusals: Record<string, Error>;

    constructor({ answers = {}, refusals = {} }: { answers?: Record<string, string>, refusals?: Record<string, Error> }) {
        this.answers = answers;
        this.refusals = refusals;
    }

    evaluate(expression: string, precision: number | undefined): Promise<string>;
    evaluate(expression: string[], precision: number | undefined): Promise<string[]>;
    evaluate(expression: string | string[], precision: number | undefined): Promise<string | string[]> {
        this.asked.push({ expression, precision });
        const expressions = Array.isArray(expression) ? expression : [ expression ];
        const refusal = expressions.map(text => this.refusals[text]).find(error => error !== undefined);
        if (refusal) {
            return Promise.reject(refusal);
        }
        const answered = expressions.map(text => this.answers[text] ?? `no answer for ${ text }`);
        return Promise.resolve(Array.isArray(expression) ? answered : answered[0]);
    }
}

/**
 * The server's handler over `evaluator`, with a log of its own, as the specs of a describe call it: what it answers
 * `url`, as a client would, but with no port, and what it logged. `evaluator` is made when the describe starts.
 */
function serverOver(makeEvaluator: () => Evaluating) {
    let directory: string;
    let log: string;
    let evaluator: Evaluating;
    let handle: ReturnType<typeof createHandler>;

    // a hook that starts the real evaluator's child is given time: it loads math.js, which a loaded runner takes seconds to
    beforeAll(async () => {
        directory = mkdtempSync(join(tmpdir(), 'skill-evaluator-handler-'));
        log = join(directory, 'requests.jsonl');
        evaluator = makeEvaluator();
        handle = createHandler({ port: PORT, log, evaluator });
        if (evaluator instanceof Evaluator) {
            await evaluator.evaluate('1', undefined);
        }
    }, 30_000);
    afterAll(async () => {
        if (evaluator instanceof Evaluator) {
            await evaluator.close();
        }
        rmSync(directory, { recursive: true, force: true });
    });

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

    return { call, callWithHeaders, server };
}

describe("the local API server's answers", () => {

    // the specs that need mathjs's real answers, and the real evaluator's limits on what it takes: its child loads math.js
    describe("with the real evaluator, for math.js's own answers", () => {

        const { call, server } = serverOver(() => new Evaluator(LIMITS));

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

            it.each([
                [ [ 2.25 ],            'number' ],
                [ [ '2 + 2', 3 ],      'number' ],
                [ [ null ],            'null' ],
                [ [ { a: 1 } ],        'Object' ],
            ])('answers a POST of the list %j, which has an item that is not a string, with status 400 and the error, as api.mathjs.org does, rather than evaluating it as text', async (expressions, actual) => {
                const response = await call(server.urls.mathjs, { method: 'POST', body: { expr: expressions, precision: 2 } });

                expect(response.status).toBe(400);
                expect(response.type).toBe('application/json; charset=utf-8');
                expect(JSON.parse(response.body)).toEqual({
                    result: null,
                    error: `Error: Unexpected type of argument in function evaluate (expected: string or Array or Matrix or boolean, actual: ${ actual }, index: 0)`,
                });
            });

            it.each([ [ [ true ] ], [ [ [ '2 + 2' ] ] ] ])('evaluates a POST of the list %j, whose item is a boolean or an array, as text, since evaluate in math.js takes both', async expression => {
                const response = await call(server.urls.mathjs, { method: 'POST', body: { expr: expression } });

                expect(response.status).toBe(200);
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

        it('refuses an expression longer than 1000 characters, as the evaluator with the production limits does', async () => {
            const response = await call(`${ server.urls.mathjs }?expr=${ encodeURIComponent(`1${ '+1'.repeat(600) }`) }`);

            expect(response).toEqual({ status: 400, type: 'text/html; charset=utf-8', body: 'Error: Expression too long: 1201 characters, and the limit is 1000' });
        });
    });

    // everything else, over an evaluator that answers what it's told to, and refuses what it's told to
    describe('with an evaluator that answers or refuses as it is told', () => {

        const memory = new Error('Evaluation ran out of memory (limit 256 MB)');
        const timeout = new Error('Promise timed out after 10000 delay');
        const evaluator = new EvaluatorDouble({
            answers: { '1': '1', '2+2': '4' },
            refusals: { 'size(zeros(20000, 20000))': memory, 'det(random([1500, 1500]))': timeout },
        });
        const { call, callWithHeaders, server } = serverOver(() => evaluator);

        describe('limits', () => {

            it.each([
                [ 'needs more memory than it allows', 'size(zeros(20000, 20000))', 'Evaluation ran out of memory (limit 256 MB)' ],
                [ 'takes longer than it allows', 'det(random([1500, 1500]))', 'Promise timed out after 10000 delay' ],
            ])('answers an expression that %s with status 400 and the error, and keeps answering', async (_what, expression, message) => {
                const response = await call(`${ server.urls.mathjs }?expr=${ encodeURIComponent(expression) }`);

                expect(response).toEqual({ status: 400, type: 'text/html; charset=utf-8', body: `Error: ${ message }` });
                expect((await call(`${ server.urls.mathjs }?expr=2%2B2`)).body).toBe('4');
            });

            it.each([
                [ 'needs more memory than it allows', 'size(zeros(20000, 20000))', 'Evaluation ran out of memory (limit 256 MB)' ],
                [ 'takes longer than it allows', 'det(random([1500, 1500]))', 'Promise timed out after 10000 delay' ],
            ])('answers a POST of an expression that %s with status 400, no result and the error, as JSON, and keeps answering', async (_what, expression, message) => {
                const response = await call(server.urls.mathjs, { method: 'POST', body: { expr: expression } });

                expect(response.status).toBe(400);
                expect(response.type).toBe('application/json; charset=utf-8');
                expect(JSON.parse(response.body)).toEqual({ result: null, error: `Error: ${ message }` });
                expect((await call(`${ server.urls.mathjs }?expr=2%2B2`)).body).toBe('4');
            });

            it('answers a list of expressions one of which the evaluator refuses with the error, and no results', async () => {
                const response = await call(server.urls.mathjs, { method: 'POST', body: { expr: [ '2+2', 'size(zeros(20000, 20000))' ] } });

                expect(response.status).toBe(400);
                expect(JSON.parse(response.body)).toEqual({ result: null, error: 'Error: Evaluation ran out of memory (limit 256 MB)' });
            });

            it('refuses a POST of more than 100 kB with status 413, without asking the evaluator, and keeps answering', async () => {
                const asked = evaluator.asked.length;

                const response = await call(server.urls.mathjs, { method: 'POST', body: { expr: '1', padding: 'x'.repeat(200 * 1024) } });

                expect(response.status).toBe(413);
                expect(evaluator.asked).toHaveLength(asked);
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
                const asked = evaluator.asked.length;

                const response = await call(`${ server.urls.mathjs }?expr=2%2B2`, { host: host() });

                expect(response.status).toBe(403);
                expect(response.body).toContain('Forbidden');
                expect(server.requests()).toHaveLength(logged);
                expect(evaluator.asked, 'asked of the evaluator before the Host was checked').toHaveLength(asked);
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
});
