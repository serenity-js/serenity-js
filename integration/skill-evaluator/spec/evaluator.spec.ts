import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { Evaluator } from '../server/evaluator.ts';

describe('the math.js evaluator of the local API server', () => {

    let evaluator: Evaluator;

    beforeAll(() => {
        evaluator = new Evaluator({ timeoutMs: 2_000, memoryMb: 128, maxExpressionLength: 100, maxExpressions: 3 });
    });
    afterAll(() => evaluator.close());

    describe('evaluating', () => {

        it.each([
            [ '2 + 2',                 undefined, '4' ],
            [ '5 inch to cm',          undefined, '12.7 cm' ],
            [ '2/3',                   3,         '0.667' ],
            [ 'det([[1, 2], [3, 4]])', undefined, '-2' ],
        ])('answers %s', async (expression, precision, expected) => {
            expect(await evaluator.evaluate(expression, precision)).toBe(expected);
        });

        it('answers a list of expressions with a list of results, which share their scope', async () => {
            expect(await evaluator.evaluate([ 'a = 3', 'a * 2' ], undefined)).toEqual([ '3', '6' ]);
        });

        it("rejects with math.js's own message for an expression it cannot evaluate", async () => {
            await expect(evaluator.evaluate('2 +', undefined)).rejects.toThrow(new Error('Unexpected end of expression (char 4)'));
            await expect(evaluator.evaluate('[1, 2][5]', undefined)).rejects.toThrow(new Error('Index out of range (5 > 2)'));
        });

        it('keeps no variables from one request to the next', async () => {
            await evaluator.evaluate('leaked = 5', undefined);

            await expect(evaluator.evaluate('leaked', undefined)).rejects.toThrow('Undefined symbol leaked');
        });

        it('answers requests that arrive together, each with its own result', async () => {
            const results = await Promise.all([ '1 + 1', '2 + 2', '3 + 3' ].map(expression => evaluator.evaluate(expression, undefined)));

            expect(results).toEqual([ '2', '4', '6' ]);
        });
    });

    describe('refusing', () => {

        it('an expression longer than the limit, without evaluating it', async () => {
            await expect(evaluator.evaluate(`1${ '+1'.repeat(60) }`, undefined)).rejects.toThrow(new Error('Expression too long: 121 characters, and the limit is 100'));
        });

        it('a list with more expressions than the limit', async () => {
            await expect(evaluator.evaluate([ '1', '2', '3', '4' ], undefined)).rejects.toThrow(new Error('Too many expressions: 4, and the limit is 3'));
        });

        it('a list that has an expression longer than the limit', async () => {
            await expect(evaluator.evaluate([ '1', `1${ '+1'.repeat(60) }` ], undefined)).rejects.toThrow('Expression too long');
        });

        it.each([ 'import', 'createUnit', 'evaluate', 'parse', 'simplify', 'derivative', 'resolve', 'reviver' ])('the function %s, which could change what later requests do', async name => {
            await expect(evaluator.evaluate(`${ name }("x")`, undefined)).rejects.toThrow(new Error(`Function ${ name } is disabled`));
        });

        // Which limit these hit first depends on the machine: how fast it fills memory, and how soon V8 gives up
        const refusedByALimit = /^(Evaluation ran out of memory \(limit 128 MB\)|Promise timed out after 2000 delay)$/;

        it.each([ 'size(zeros(20000, 20000))', 'size(1:1e9)', 'size(range(1, 1e9))', 'size(zeros(1e9))', 'sum(1:3e7)' ])('%s, which takes more memory or time than the limits, and answers the next request as if nothing happened', { timeout: 15_000 }, async expression => {
            await expect(evaluator.evaluate(expression, undefined)).rejects.toThrow(refusedByALimit);

            expect(await evaluator.evaluate('2 + 2', undefined)).toBe('4');
        });

        it('an expression that needs more memory than the limit, when it has all the time it needs, and answers the next request as if nothing happened', { timeout: 60_000 }, async () => {
            const patient = new Evaluator({ timeoutMs: 50_000, memoryMb: 128, maxExpressionLength: 100, maxExpressions: 3 });
            try {
                await expect(patient.evaluate('size(zeros(20000, 20000))', undefined)).rejects.toThrow(new Error('Evaluation ran out of memory (limit 128 MB)'));

                expect(await patient.evaluate('2 + 2', undefined)).toBe('4');
            }
            finally {
                await patient.close();
            }
        });

        it('a result longer than the limit', async () => {
            await expect(evaluator.evaluate('ones(300, 300)', undefined)).rejects.toThrow('Result too long');

            expect(await evaluator.evaluate('2 + 2', undefined)).toBe('4');
        });

        it('the evaluation under way, once the evaluator is closed, so that nothing keeps running behind it', async () => {
            const closing = new Evaluator({ timeoutMs: 60_000, memoryMb: 128, maxExpressionLength: 100, maxExpressions: 3 });
            const busy = closing.evaluate('det(random([1500, 1500]))', undefined);
            const rejected = expect(busy).rejects.toThrow('Worker terminated unexpectedly');
            await new Promise(resolve => setTimeout(resolve, 1_000));

            await closing.close();

            await rejected;
        });

        it('an expression that takes longer than the limit, though it needs little memory, and answers the next request as if nothing happened', async () => {
            const impatient = new Evaluator({ timeoutMs: 300, memoryMb: 1024, maxExpressionLength: 100, maxExpressions: 3 });
            try {
                await expect(impatient.evaluate('det(random([1500, 1500]))', undefined)).rejects.toThrow(new Error('Promise timed out after 300 delay'));

                expect(await impatient.evaluate('2 + 2', undefined)).toBe('4');
            }
            finally {
                await impatient.close();
            }
        });
    });
});
