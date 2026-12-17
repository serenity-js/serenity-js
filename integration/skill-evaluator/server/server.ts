// A local stand-in for the two public APIs the evaluation's scenarios call, so that their latency and outages don't
// decide the runs' outcomes:
//
// - the math.js API v4, as api.mathjs.org serves it: GET /v4/?expr=&precision= answers with the result, as text/html,
//   or status 400 and the error; POST /v4 with { expr, precision } answers with { result, error } as JSON, where expr
//   is an expression or a list of them; without expr, with status 400 and the error as text/html; and with a body
//   that isn't a JSON object or list, with status 400 and Express's error page. Its errors are
//   "Error: " and math.js's message, whatever the error's type. It evaluates them with the pinned mathjs package, within
//   the limits of ./evaluator.ts, so that no expression can stop the server, and answers one that exceeds them with an
//   error, as api.mathjs.org does
// - the Frankfurter API v1: GET /v1/latest?base=&symbols= answers with fixed rates, in Frankfurter's format
//
// Usage: node server/server.ts --port <port> --log <file>
// It listens on 127.0.0.1, prints "listening on <port>" once it does, and appends each request to the log, as JSONL. It
// answers only requests for 127.0.0.1:<port> or localhost:<port>, so that a web page, which the user's browser may have
// open while an evaluation runs, can't reach it through another name that resolves to 127.0.0.1, and it sends no CORS
// headers, which the cases' tests, in Node.js, don't need.
//
// Imported, rather than run, it exports `createHandler`, the request handler, which a spec can call with a request and a
// response of its own, with no port.
import { appendFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

import { type Evaluating, Evaluator, type EvaluatorLimits } from './evaluator.ts';
import { isOwnHost } from './host.ts';

// ---------------------------------------------------------------------------------------------------------------------
// math.js

type Precision = number | undefined;

function precisionOf(value: unknown): Precision {
    const number = typeof value === 'string' && value !== '' ? Number(value) : value;
    return typeof number === 'number' && Number.isFinite(number) ? number : undefined;
}

// api.mathjs.org answers in text/html, though its answers are plain text, and says "Error: " for any of math.js's errors
const HTML = 'text/html; charset=utf-8';

function errorOf(error: unknown): string {
    return `Error: ${ error instanceof Error ? error.message : String(error) }`;
}

// what one evaluation may use, and how much of an expression it takes: far more than the cases' scenarios need, and
// far less than it takes to stop the server. A request body is limited to what Express's JSON parser takes by default.
export const LIMITS: EvaluatorLimits = { timeoutMs: 10_000, memoryMb: 256, maxExpressionLength: 1_000, maxExpressions: 50 };
const MAX_BODY_BYTES = 100 * 1024;

/** What the running server evaluates with: an Evaluator within LIMITS, whose child `dependencies` may start. */
export function createEvaluator(dependencies?: ConstructorParameters<typeof Evaluator>[1]): Evaluator {
    return new Evaluator(LIMITS, dependencies);
}

async function mathjsGet(url: URL, response: ServerResponse, evaluator: Evaluating): Promise<void> {
    const expression = url.searchParams.get('expr');
    if (expression === null) {
        return send(response, 400, HTML, 'Error: Required query parameter "expr" missing in url.');
    }
    try {
        send(response, 200, HTML, await evaluator.evaluate(expression, precisionOf(url.searchParams.get('precision'))));
    }
    catch (error) {
        send(response, 400, HTML, errorOf(error));
    }
}

// what api.mathjs.org's Express app answers a POST it can't parse as a JSON object or list with
const EXPRESS_BAD_REQUEST = '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<title>Error</title>\n</head>\n<body>\n<pre>Bad Request</pre>\n</body>\n</html>\n';

/**
 * The POST body as JSON, when it's a JSON object or list sent as JSON; `undefined` for anything else: another content
 * type, a body that isn't JSON, or JSON that's neither an object nor a list.
 */
function jsonBodyOf(body: string, contentType: string): object | undefined {
    if (! /^application\/json\b/i.test(contentType)) {
        return undefined;
    }
    try {
        const parsed: unknown = JSON.parse(body);
        return parsed !== null && typeof parsed === 'object' ? parsed : undefined;
    }
    catch {
        return undefined;
    }
}

async function mathjsPost(body: string, contentType: string, response: ServerResponse, evaluator: Evaluating): Promise<void> {
    const json = (status: number, result: string | string[] | null, error: string | null) =>
        send(response, status, 'application/json; charset=utf-8', JSON.stringify({ result, error }));
    const parsed = jsonBodyOf(body, contentType);
    if (parsed === undefined) {
        return send(response, 400, HTML, EXPRESS_BAD_REQUEST);
    }
    const request = (Array.isArray(parsed) ? {} : parsed) as { expr?: unknown, precision?: unknown };
    if (typeof request.expr !== 'string' && ! Array.isArray(request.expr)) {
        // an empty object or list gets the hint, as on api.mathjs.org; sic: "sent"
        const empty = Object.keys(parsed).length === 0;
        return send(response, 400, HTML, `Error: Required field "expr" missing in JSON body.${ empty ? ' Did you sent a header "content-type: application/json"?' : '' }`);
    }
    const precision = precisionOf(request.precision);
    try {
        if (Array.isArray(request.expr)) {
            return json(200, await evaluator.evaluate(request.expr.map(String), precision), null);
        }
        json(200, await evaluator.evaluate(request.expr, precision), null);
    }
    catch (error) {
        json(400, null, errorOf(error));
    }
}

// ---------------------------------------------------------------------------------------------------------------------
// Frankfurter

/** Fixed rates, for one euro, on a fixed date, so that every run sees the same ones. */
const DATE = '2026-11-13';
const EUR_RATES: Record<string, number> = { USD: 1.1052, GBP: 0.8721, JPY: 171.35, CHF: 0.9318, PLN: 4.2471 };

function round(value: number): number {
    return Math.round(value * 100_000) / 100_000;
}

function frankfurterLatest(url: URL, response: ServerResponse): void {
    const base = (url.searchParams.get('base') ?? 'EUR').toUpperCase();
    const inEuros: Record<string, number> = { EUR: 1, ...EUR_RATES };
    const symbols = url.searchParams.get('symbols')?.toUpperCase().split(',').filter(Boolean) ?? Object.keys(inEuros).filter(symbol => symbol !== base);
    if (! inEuros[base] || symbols.some(symbol => ! inEuros[symbol])) {
        return send(response, 404, 'application/json', JSON.stringify({ message: 'not found' }));
    }
    const rates = Object.fromEntries(symbols.filter(symbol => symbol !== base).map(symbol => [ symbol, round(inEuros[symbol] / inEuros[base]) ]));
    send(response, 200, 'application/json', JSON.stringify({ amount: 1.0, base, date: DATE, rates }));
}

// ---------------------------------------------------------------------------------------------------------------------

function send(response: ServerResponse, status: number, type: string, body: string): void {
    response.writeHead(status, { 'content-type': type });
    response.end(body);
}

/** The request's body, or `undefined` if it's longer than MAX_BODY_BYTES, of which it keeps nothing. */
function bodyOf(request: IncomingMessage): Promise<string | undefined> {
    return new Promise((resolve, reject) => {
        let body = '';
        let bytes = 0;
        request
            .on('data', (chunk: Buffer) => {
                bytes += chunk.length;
                if (bytes <= MAX_BODY_BYTES) {
                    body += chunk;
                }
            })
            .on('end', () => resolve(bytes > MAX_BODY_BYTES ? undefined : body))
            .on('error', reject);
    });
}

// the harness's probes say so, so the harness can tell them from npm test's requests; see PROBE_HEADER in outcome.ts
const PROBE_HEADER = 'x-skill-evaluator-probe';

export interface HandlerOptions {
    /** The port the server listens on, which a request's Host must name */
    port: number;
    /** The file it appends each request to, as JSONL */
    log: string;
    /** What evaluates the math.js expressions, within limits */
    evaluator: Evaluating;
}

/**
 * The server's request handler: answers `request` on `response`, and logs it. One request it gets wrong, as it
 * answers with a 500, doesn't stop it answering the rest of the run's.
 */
export function createHandler({ port, log, evaluator }: HandlerOptions): (request: IncomingMessage, response: ServerResponse) => Promise<void> {
    async function answer(request: IncomingMessage, response: ServerResponse): Promise<void> {
        if (! isOwnHost(request.headers.host, port)) {
            // not logged: it isn't a request of the agent's, or of npm test's, which the log counts
            request.resume();
            return send(response, 403, 'text/plain; charset=utf-8', `Forbidden: this server answers requests for 127.0.0.1:${ port } and localhost:${ port }`);
        }
        const url = new URL(request.url ?? '/', 'http://127.0.0.1');
        appendFileSync(log, `${ JSON.stringify({ at: new Date().toISOString(), method: request.method, path: request.url, probe: request.headers[PROBE_HEADER] !== undefined }) }\n`);
        const path = url.pathname.replace(/\/$/, '');
        if (path === '/v4' && request.method === 'GET') {
            return mathjsGet(url, response, evaluator);
        }
        if (path === '/v4' && request.method === 'POST') {
            const body = await bodyOf(request);
            return body === undefined
                ? send(response, 413, HTML, 'Error: request entity too large')
                : mathjsPost(body, request.headers['content-type'] ?? '', response, evaluator);
        }
        if (path === '/v1/latest' && request.method === 'GET') {
            return frankfurterLatest(url, response);
        }
        send(response, 404, 'text/plain; charset=utf-8', 'Not Found');
    }

    return async (request, response) => {
        try {
            await answer(request, response);
        }
        catch (error) {
            console.error(error);
            if (! response.headersSent) {
                send(response, 500, 'text/plain; charset=utf-8', String(error));
            }
            else {
                response.end();
            }
        }
    };
}

function argument(name: string): string {
    const index = process.argv.indexOf(name);
    if (index === -1 || ! process.argv[index + 1]) {
        throw new Error('usage: server.ts --port <port> --log <file>');
    }
    return process.argv[index + 1];
}

if (import.meta.main) {
    const port = Number(argument('--port'));
    const evaluator = createEvaluator();
    const handle = createHandler({ port, log: argument('--log'), evaluator });
    const server = createServer((request, response) => void handle(request, response));
    // the harness stops the server with SIGTERM: stop the process that evaluates too, which would otherwise run on, unlimited
    for (const signal of [ 'SIGTERM', 'SIGINT' ] as const) {
        process.on(signal, () => {
            void evaluator.close().finally(() => process.exit(0));
        });
    }
    server.on('error', error => {
        // e.g. EADDRINUSE, which the harness turns into a message that names the port
        console.error(String(error));
        process.exit(1);
    });
    server.listen(port, '127.0.0.1', () => console.log(`listening on ${ port }`));
}
