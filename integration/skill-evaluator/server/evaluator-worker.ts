// The process that evaluates math.js expressions for server/evaluator.ts, so that one that runs out of memory, which
// V8 can only abort a whole process for, or never ends, takes this process down, and not the server. It answers each
// { expressions, precision } it's sent with { result } or { error }, the message of math.js's error, and says
// { ready } once math.js is loaded.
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

// a result this long, each, is an answer the server would have to hold, and send, whole
const MAX_RESULT_LENGTH = 100_000;

function formatted(value: unknown, precision: number | undefined): string {
    const text = precision === undefined ? format(value) : format(value, { precision });
    if (text.length > MAX_RESULT_LENGTH) {
        throw new Error(`Result too long: ${ text.length } characters, and the limit is ${ MAX_RESULT_LENGTH }`);
    }
    return text;
}

process.on('message', ({ expressions, precision }: { expressions: string | string[], precision: number | undefined }) => {
    try {
        const result = Array.isArray(expressions)
            ? (evaluate(expressions) as unknown[]).map(value => formatted(value, precision))
            : formatted(evaluate(expressions), precision);
        process.send!({ result });
    }
    catch (error) {
        process.send!({ error: error instanceof Error ? error.message : String(error) });
    }
});

// the server that started this process is gone: nothing is waiting for an answer
process.on('disconnect', () => process.exit(0));

process.send!({ ready: true });
