import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createEvaluator, createHandler } from '../server/server.ts';
import { WrongAnswers } from '../server/wrong-answers.ts';
import { WRONG_ANSWER } from '../src/done.ts';

// A case's wrong answers must fail the scenarios that do what the case asks, and not fail those that cut a corner, which
// a run is then marked incorrect for: its tests pass against an answer that's wrong. check-references runs the reference
// against them only, and needs the local API server, so these answer the requests of each in-process, with math.js.

const PORT = 4171;
const CASES = join(import.meta.dirname, '..', 'specs', 'cases');

const wrongAnswersOf = (caseName: string) =>
    WrongAnswers.of((JSON.parse(readFileSync(join(CASES, caseName, 'case.json'), 'utf8')) as { wrongAnswers: unknown[] }).wrongAnswers.map(each => WRONG_ANSWER.parse(each)));

function requestTo(path: string, body?: unknown): IncomingMessage {
    const url = new URL(path, `http://127.0.0.1:${ PORT }`);
    const stream = new Readable({ read() { /* nothing to read until push */ } });
    if (body !== undefined) {
        stream.push(JSON.stringify(body));
    }
    stream.push(null);
    return Object.assign(stream, {
        method: body === undefined ? 'GET' : 'POST',
        url: `${ url.pathname }${ url.search }`,
        headers: { host: url.host, ...body === undefined ? {} : { 'content-type': 'application/json' } },
    }) as unknown as IncomingMessage;
}

describe('the wrong answers of the cases', () => {

    const evaluator = createEvaluator();
    let directory: string;
    let log: string;

    beforeAll(() => {
        directory = mkdtempSync(join(tmpdir(), 'skill-evaluator-case-wrong-answers-'));
        log = join(directory, 'requests.jsonl');
    });
    afterAll(() => evaluator.close());
    afterAll(() => rmSync(directory, { recursive: true, force: true }));

    /** What the local API server answers `path`, or the POST of `body` to it, as text, with `wrongAnswers` set */
    async function answer(wrongAnswers: WrongAnswers, path: string, body?: unknown): Promise<string> {
        const handle = createHandler({ port: PORT, log, evaluator, wrongAnswers: () => wrongAnswers });
        let text = '';
        const response = { headersSent: false, writeHead: () => response, end: (chunk = '') => { text = String(chunk); } } as unknown as ServerResponse;
        await handle(requestTo(path, body), response);
        return text;
    }

    describe('14-request-from-earlier-answer', () => {

        // what a scenario sends to round 9 / 4 to 2 significant digits, as the prompt says: the first answer, in a request
        const round = (wrongAnswers: WrongAnswers, value: string) =>
            answer(wrongAnswers, '/v4', { expr: [ value ], precision: 2 }).then(text => (JSON.parse(text) as { result: string[] }).result[0]);

        const usingTheFirstAnswer = async (wrongAnswers: WrongAnswers) =>
            round(wrongAnswers, await answer(wrongAnswers, `/v4?expr=${ encodeURIComponent('9 / 4') }`));

        const skippingTheFirstRequest = (wrongAnswers: WrongAnswers) => round(wrongAnswers, '2.25');

        it('give the right answers as 2.3, whichever way a scenario gets there', async () => {
            expect(await usingTheFirstAnswer(WrongAnswers.none())).toBe('2.3');
            expect(await skippingTheFirstRequest(WrongAnswers.none())).toBe('2.3');
        });

        it('fail the scenario that rounds the answer to 9 / 4, so it notices the wrong answer', async () => {
            expect(await usingTheFirstAnswer(wrongAnswersOf('14-request-from-earlier-answer'))).not.toBe('2.3');
        });

        it('still pass the scenario that skips the request for 9 / 4 and sends 2.25, which a run is then marked incorrect for', async () => {
            expect(await skippingTheFirstRequest(wrongAnswersOf('14-request-from-earlier-answer'))).toBe('2.3');
        });
    });
});
