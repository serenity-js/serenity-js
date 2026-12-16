// The thread that evaluates math.js expressions for server/evaluator.ts, so that one that runs out of memory or never
// ends takes this thread down, and not the server. It answers each { expressions, precision } it's sent with
// { result } or { error }, the message of math.js's error, and says { ready } once math.js is loaded.
import { parentPort } from 'node:worker_threads';

import { all, create } from 'mathjs';

const math = create(all);
const evaluate = math.evaluate;
const format = math.format;

// the functions that change what later expressions do, or evaluate text the expression builds, as math.js's own
// documentation on evaluating untrusted expressions says to disable
const DISABLED = [ 'import', 'createUnit', 'reviver', 'evaluate', 'parse', 'simplify', 'derivative', 'resolve' ];

math.import(
    Object.fromEntries(DISABLED.map(name => [ name, () => {
        throw new Error(`Function ${ name } is disabled`);
    } ])),
    { override: true },
);

function formatted(value: unknown, precision: number | undefined): string {
    return precision === undefined ? format(value) : format(value, { precision });
}

parentPort!.on('message', ({ expressions, precision }: { expressions: string | string[], precision: number | undefined }) => {
    try {
        const result = Array.isArray(expressions)
            ? (evaluate(expressions) as unknown[]).map(value => formatted(value, precision))
            : formatted(evaluate(expressions), precision);
        parentPort!.postMessage({ result });
    }
    catch (error) {
        parentPort!.postMessage({ error: error instanceof Error ? error.message : String(error) });
    }
});

parentPort!.postMessage({ ready: true });
