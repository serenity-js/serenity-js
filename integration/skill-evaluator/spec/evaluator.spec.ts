import type { fork as forkChild } from 'node:child_process';
import { EventEmitter } from 'node:events';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { Evaluator } from '../server/evaluator.ts';
import { createEvaluator, LIMITS } from '../server/server.ts';

// an evaluation that never ends, on any machine, and needs next to no memory: a bignumber's factorial, a billion multiplications
const endless = 'factorial(bignumber(1e9))';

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

        it('a result longer than the limit', async () => {
            await expect(evaluator.evaluate('ones(300, 300)', undefined)).rejects.toThrow('Result too long');

            expect(await evaluator.evaluate('2 + 2', undefined)).toBe('4');
        });

        it('the evaluation under way, once the evaluator is closed, so that nothing keeps running behind it', async () => {
            const closing = new Evaluator({ timeoutMs: 60_000, memoryMb: 128, maxExpressionLength: 100, maxExpressions: 3 });
            // the child has loaded math.js, so it's evaluating when it's stopped, and not starting
            await closing.evaluate('1 + 1', undefined);
            expect(closing.pid).toBeDefined();
            const busy = closing.evaluate(endless, undefined);
            const rejected = expect(busy).rejects.toThrow('Worker terminated unexpectedly');
            await new Promise(resolve => setTimeout(resolve, 100));

            await closing.close();

            await rejected;
            expect(closing.pid).toBeUndefined();
        });

        it('an expression that takes longer than the limit, and answers the next request with a fresh child, as if nothing happened', async () => {
            const impatient = new Evaluator({ timeoutMs: 200, memoryMb: 128, maxExpressionLength: 100, maxExpressions: 3 });
            try {
                await impatient.evaluate('1 + 1', undefined);
                const before = impatient.pid;

                await expect(impatient.evaluate(endless, undefined)).rejects.toThrow(new Error('Promise timed out after 200 delay'));

                expect(await impatient.evaluate('2 + 2', undefined)).toBe('4');
                expect(impatient.pid).not.toBe(before);
            }
            finally {
                await impatient.close();
            }
        });
    });

    describe('the limits of the production server', () => {

        /** An Evaluator whose child is a double that answers `1`, and says how it was started */
        async function startedWith(make: (dependencies: ConstructorParameters<typeof Evaluator>[1]) => Evaluator): Promise<string[]> {
            const forked: string[][] = [];
            const fork = ((_module: unknown, _args: unknown, options: { execArgv: string[] }) => {
                forked.push(options.execArgv);
                const child = Object.assign(new EventEmitter(), {
                    pid: 4242, exitCode: null, signalCode: null,
                    send: (_message: unknown, done?: (error: Error | null) => void) => {
                        setImmediate(() => child.emit('message', { result: '1' }));
                        done?.(null);
                        return true;
                    },
                    kill: () => setImmediate(() => child.emit('exit', null, 'SIGKILL')),
                });
                setImmediate(() => child.emit('message', { ready: true }));
                return child;
            }) as unknown as typeof forkChild;
            const evaluator = make({ fork });
            await evaluator.evaluate('1', undefined);
            await evaluator.close();
            return forked[0];
        }

        it("starts a child with V8's heap limit set to the memory the limits give it", async () => {
            expect(await startedWith(dependencies => new Evaluator({ timeoutMs: 1_000, memoryMb: 64, maxExpressionLength: 100, maxExpressions: 3 }, dependencies))).toEqual([ '--max-old-space-size=64' ]);
        });

        it('has the limits the server is documented with, which the server evaluates within, with a child limited to 256 MB', async () => {
            expect(LIMITS).toEqual({ timeoutMs: 10_000, memoryMb: 256, maxExpressionLength: 1_000, maxExpressions: 50 });
            expect(await startedWith(createEvaluator)).toEqual([ '--max-old-space-size=256' ]);
        });
    });

    // The child dies by itself: killed, as V8 aborts one that runs out of memory, or as the system kills one, without the
    // evaluator stopping it. A real V8 abort, from filling memory, depends on the machine, so SIGABRT stands in for it.
    describe('a child that dies by itself', () => {

        let dying: Evaluator;

        beforeEach(() => {
            dying = new Evaluator({ timeoutMs: 60_000, memoryMb: 128, maxExpressionLength: 100, maxExpressions: 3 });
        });
        afterEach(() => dying.close());

        /** Waits until `condition` holds, which the child's exit makes it, within the time a spec has */
        async function until(condition: () => boolean, what: string): Promise<void> {
            for (let attempts = 0; ! condition() && attempts < 400; attempts++) {
                await new Promise(resolve => setTimeout(resolve, 10));
            }
            expect(condition(), what).toBe(true);
        }

        it('is replaced by the next request, which a fresh child answers, when it dies while idle', async () => {
            expect(await dying.evaluate('1 + 1', undefined)).toBe('2');
            const first = dying.pid!;

            process.kill(first, 'SIGKILL');
            await until(() => dying.pid === undefined, 'the evaluator noticing its child exit');

            expect(await dying.evaluate('2 + 2', undefined)).toBe('4');
            expect(dying.pid).toBeDefined();
            expect(dying.pid).not.toBe(first);
        });

        it('fails the evaluation under way when it is killed, and answers the next request with a fresh child', async () => {
            await dying.evaluate('1 + 1', undefined);
            const first = dying.pid!;
            const busy = dying.evaluate(endless, undefined);
            const rejected = expect(busy).rejects.toThrow(new Error('Worker terminated unexpectedly'));
            await new Promise(resolve => setTimeout(resolve, 100));

            process.kill(first, 'SIGKILL');
            await rejected;

            expect(await dying.evaluate('2 + 2', undefined)).toBe('4');
            expect(dying.pid).not.toBe(first);
        });

        it('says it ran out of memory when it is aborted, as V8 aborts a child that does, and answers the next request with a fresh child', async () => {
            await dying.evaluate('1 + 1', undefined);
            const first = dying.pid!;
            const busy = dying.evaluate(endless, undefined);
            const rejected = expect(busy).rejects.toThrow(new Error('Evaluation ran out of memory (limit 128 MB)'));
            await new Promise(resolve => setTimeout(resolve, 100));

            process.kill(first, 'SIGABRT');
            await rejected;

            expect(await dying.evaluate('2 + 2', undefined)).toBe('4');
            expect(dying.pid).not.toBe(first);
        });
    });
});
