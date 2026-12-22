import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { Evaluating } from '../server/evaluator.ts';
import { createHandler } from '../server/server.ts';
import { WrongAnswers } from '../server/wrong-answers.ts';

// What the local API server answers while a case's wrong answers are set, which a run's done checks use to see whether
// the project's tests notice a wrong answer from the API: the right answer to one request, changed, and nothing else.

const PORT = 4170;

/** An evaluator that answers each expression it knows, as math.js would */
class KnownAnswers implements Evaluating {
    private static readonly ANSWERS: Record<string, string> = {
        '5 inch to cm': '12.7 cm',
        '5 inches to cm': '12.7 cm',
        '2 + 2': '4',
        '10 / 4': '2.5',
        '2 / 3': '0.667',
    };

    evaluate(expression: string, precision: number | undefined): Promise<string>;
    evaluate(expression: string[], precision: number | undefined): Promise<string[]>;
    evaluate(expression: string | string[]): Promise<string | string[]> {
        const answer = (text: string) => {
            if (text === '1 +') {
                throw new Error('Unexpected end of expression (char 4)');
            }
            return KnownAnswers.ANSWERS[text] ?? `no answer for ${ text }`;
        };
        try {
            return Promise.resolve(Array.isArray(expression) ? expression.map(answer) : answer(expression));
        }
        catch (error) {
            return Promise.reject(error);
        }
    }
}

function requestTo(url: string, { method = 'GET', body }: { method?: string, body?: unknown } = {}): IncomingMessage {
    const target = new URL(url, `http://127.0.0.1:${ PORT }`);
    const stream = new Readable({ read() { /* nothing to read until push */ } });
    if (body !== undefined) {
        stream.push(JSON.stringify(body));
    }
    stream.push(null);
    return Object.assign(stream, {
        method,
        url: `${ target.pathname }${ target.search }`,
        headers: { host: target.host, ...body === undefined ? {} : { 'content-type': 'application/json' } },
    }) as unknown as IncomingMessage;
}

function recordedResponse(): { response: ServerResponse, answered: Promise<{ status: number, body: string }> } {
    let resolve!: (answer: { status: number, body: string }) => void;
    const answered = new Promise<{ status: number, body: string }>(done => resolve = done);
    let status = 0;
    const response = {
        headersSent: false,
        writeHead(code: number) {
            status = code;
            return response;
        },
        end(body = '') {
            resolve({ status, body });
        },
    } as unknown as ServerResponse;
    return { response, answered };
}

describe('the local API server, with wrong answers set', () => {

    let directory: string;
    let log: string;
    let wrongAnswers: WrongAnswers;

    beforeEach(() => {
        directory = mkdtempSync(join(tmpdir(), 'skill-evaluator-wrong-answers-'));
        log = join(directory, 'requests.jsonl');
        wrongAnswers = WrongAnswers.none();
    });
    afterEach(() => rmSync(directory, { recursive: true, force: true }));

    async function call(url: string, options?: { method?: string, body?: unknown }): Promise<{ status: number, body: string }> {
        const handle = createHandler({ port: PORT, log, evaluator: new KnownAnswers(), wrongAnswers: () => wrongAnswers });
        const { response, answered } = recordedResponse();
        await handle(requestTo(url, options), response);
        return answered;
    }

    const logged = () => readFileSync(log, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line) as { path: string, wrong?: boolean });

    describe('for math.js', () => {

        beforeEach(() => {
            wrongAnswers = WrongAnswers.of([ { api: 'mathjs', result: '12.7 cm', answer: '12.8 cm' } ]);
        });

        it('answers a GET whose right answer is the one to change with the wrong answer', async () => {
            expect(await call(`/v4/?expr=${ encodeURIComponent('5 inch to cm') }`)).toEqual({ status: 200, body: '12.8 cm' });
        });

        it('answers any request with that right answer, however it is phrased', async () => {
            expect((await call(`/v4/?expr=${ encodeURIComponent('5 inches to cm') }`)).body).toBe('12.8 cm');
        });

        it('answers every other GET as it would have', async () => {
            expect(await call(`/v4/?expr=${ encodeURIComponent('2 + 2') }`)).toEqual({ status: 200, body: '4' });
        });

        it('changes the answer to a POST of one expression', async () => {
            const { body } = await call('/v4', { method: 'POST', body: { expr: '5 inch to cm' } });

            expect(JSON.parse(body)).toEqual({ result: '12.8 cm', error: null });
        });

        it('changes only the answer to the expression of a list whose right answer is the one to change', async () => {
            const { body } = await call('/v4', { method: 'POST', body: { expr: [ '2 + 2', '5 inch to cm', '10 / 4' ] } });

            expect(JSON.parse(body)).toEqual({ result: [ '4', '12.8 cm', '2.5' ], error: null });
        });

        it('leaves a request without that answer alone', async () => {
            const { body } = await call('/v4', { method: 'POST', body: { expr: [ '2 + 2', '10 / 4' ] } });

            expect(JSON.parse(body)).toEqual({ result: [ '4', '2.5' ], error: null });
        });

        it('compares the answer after the precision has rounded it', async () => {
            wrongAnswers = WrongAnswers.of([ { api: 'mathjs', result: '0.667', answer: '0.666' } ]);

            expect((await call('/v4/?expr=2%20%2F%203&precision=3')).body).toBe('0.666');
        });

        it('does not change an error', async () => {
            wrongAnswers = WrongAnswers.of([ { api: 'mathjs', result: 'Error: Unexpected end of expression (char 4)', answer: 'changed' } ]);

            expect(await call('/v4/?expr=1%20%2B')).toEqual({ status: 400, body: 'Error: Unexpected end of expression (char 4)' });
        });

        it('says in its log which requests it answered wrongly', async () => {
            await call(`/v4/?expr=${ encodeURIComponent('5 inch to cm') }`);
            await call(`/v4/?expr=${ encodeURIComponent('2 + 2') }`);

            expect(logged().map(({ wrong }) => wrong ?? false)).toEqual([ true, false ]);
        });
    });

    describe('for Frankfurter', () => {

        beforeEach(() => {
            wrongAnswers = WrongAnswers.of([ { api: 'frankfurter', base: 'EUR', symbol: 'USD', answer: -1 } ]);
        });

        it('answers the rate of the symbol for the base with the wrong answer', async () => {
            const { body } = await call('/v1/latest?base=EUR&symbols=USD,GBP');

            expect(JSON.parse(body).rates).toEqual({ USD: -1, GBP: 0.8721 });
        });

        it('answers the rate when the request names no symbols', async () => {
            expect(JSON.parse((await call('/v1/latest?base=EUR')).body).rates.USD).toBe(-1);
        });

        it('answers the rates of another base, or another symbol, as it would have', async () => {
            expect(JSON.parse((await call('/v1/latest?base=GBP&symbols=USD')).body).rates.USD).not.toBe(-1);
            expect(JSON.parse((await call('/v1/latest?base=EUR&symbols=GBP')).body).rates).toEqual({ GBP: 0.8721 });
        });

        it('says in its log that it answered wrongly', async () => {
            await call('/v1/latest?base=EUR&symbols=USD');
            await call('/v1/latest?base=EUR&symbols=GBP');

            expect(logged().map(({ wrong }) => wrong ?? false)).toEqual([ true, false ]);
        });
    });

    describe('read from a file', () => {

        it('is none when the file is missing or empty, so a server started without wrong answers answers rightly', () => {
            expect(WrongAnswers.readFrom(join(directory, 'missing.json'))).toEqual(WrongAnswers.none());
            writeFileSync(join(directory, 'empty.json'), '');
            expect(WrongAnswers.readFrom(join(directory, 'empty.json'))).toEqual(WrongAnswers.none());
        });

        it('is the answers the file lists, which are read again each time, so the harness can set and clear them while the server runs', () => {
            const file = join(directory, 'wrong-answers.json');
            writeFileSync(file, JSON.stringify([ { api: 'mathjs', result: '4', answer: '5' } ]));

            expect(WrongAnswers.readFrom(file)).toEqual(WrongAnswers.of([ { api: 'mathjs', result: '4', answer: '5' } ]));
            writeFileSync(file, '[]');
            expect(WrongAnswers.readFrom(file)).toEqual(WrongAnswers.none());
        });

        it('refuses a file that is not a list of answers, rather than answer rightly when it should not', () => {
            const file = join(directory, 'wrong-answers.json');
            writeFileSync(file, '{ "api": "mathjs" }');

            expect(() => WrongAnswers.readFrom(file)).toThrow(/list/);
        });
    });
});
