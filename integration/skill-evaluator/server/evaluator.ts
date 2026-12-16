// Evaluates the math.js expressions of the local API server's callers, which are the agents' code, within limits, so that
// no expression can stop the server, which every run of an evaluation shares: how long an expression, and how many of
// them, it takes; how long, and how much memory, one evaluation may use, in a thread of its own; and no function that
// changes what later expressions do. An expression that exceeds a limit is refused with an error, as api.mathjs.org
// refuses one that takes too long, and the next gets a fresh thread.
import { Worker } from 'node:worker_threads';

export interface EvaluatorLimits {
    /** How long one evaluation may take, before it's stopped */
    timeoutMs: number;
    /** How much memory the thread that evaluates may use, before it's stopped */
    memoryMb: number;
    /** How long an expression may be, in characters */
    maxExpressionLength: number;
    /** How many expressions a request may hold */
    maxExpressions: number;
}

export class Evaluator {

    private readonly limits: EvaluatorLimits;
    private worker: Worker | undefined;
    private queue: Promise<unknown> = Promise.resolve();

    constructor(limits: EvaluatorLimits) {
        this.limits = limits;
    }

    /**
     * The result of `expression`, or of each of a list of them, which share their scope, as text. Rejects with an
     * error whose message is math.js's, or the limit it exceeded.
     */
    evaluate(expression: string, precision: number | undefined): Promise<string>;
    evaluate(expression: string[], precision: number | undefined): Promise<string[]>;
    evaluate(expression: string | string[], precision: number | undefined): Promise<string | string[]> {
        const expressions = Array.isArray(expression) ? expression : [ expression ];
        if (expressions.length > this.limits.maxExpressions) {
            return Promise.reject(new Error(`Too many expressions: ${ expressions.length }, and the limit is ${ this.limits.maxExpressions }`));
        }
        const tooLong = expressions.find(text => text.length > this.limits.maxExpressionLength);
        if (tooLong !== undefined) {
            return Promise.reject(new Error(`Expression too long: ${ tooLong.length } characters, and the limit is ${ this.limits.maxExpressionLength }`));
        }
        // one at a time, since a thread that's stopped for one expression would take another's with it
        const answer = this.queue.then(() => this.run(expression, precision));
        this.queue = answer.catch(() => undefined);
        return answer;
    }

    async close(): Promise<void> {
        await this.stop();
    }

    private stop(): Promise<number | undefined> {
        const worker = this.worker;
        this.worker = undefined;
        return worker === undefined ? Promise.resolve(undefined) : worker.terminate();
    }

    /** The thread that evaluates, started if there is none, once it has loaded math.js: that's not what the timeout limits */
    private async start(): Promise<Worker> {
        if (this.worker === undefined) {
            const worker = new Worker(new URL('./evaluator-worker.ts', import.meta.url), {
                resourceLimits: { maxOldGenerationSizeMb: this.limits.memoryMb },
            });
            this.worker = worker;
            // one that's gone, whatever took it, is replaced by the next evaluation's
            worker.once('exit', () => {
                if (this.worker === worker) {
                    this.worker = undefined;
                }
            });
            await new Promise<void>((resolve, reject) => {
                worker.once('message', () => resolve());
                worker.once('error', reject);
            });
        }
        return this.worker;
    }

    private async run(expressions: string | string[], precision: number | undefined): Promise<string | string[]> {
        const { timeoutMs, memoryMb } = this.limits;
        const worker = await this.start();
        return new Promise((resolve, reject) => {
            const settle = (finish: () => void) => {
                clearTimeout(timer);
                worker.off('message', onMessage).off('error', onError).off('exit', onExit);
                finish();
            };
            const timer = setTimeout(() => settle(() => {
                void this.stop();
                reject(new Error(`Promise timed out after ${ timeoutMs } delay`));
            }), timeoutMs);
            const onMessage = ({ result, error }: { result?: string | string[], error?: string }) =>
                settle(() => error === undefined ? resolve(result as string | string[]) : reject(new Error(error)));
            const onError = (error: Error & { code?: string }) => settle(() => {
                void this.stop();
                reject(error.code === 'ERR_WORKER_OUT_OF_MEMORY' ? new Error(`Evaluation ran out of memory (limit ${ memoryMb } MB)`) : error);
            });
            const onExit = () => settle(() => {
                this.worker = undefined;
                reject(new Error('Worker terminated unexpectedly'));
            });
            worker.on('message', onMessage).on('error', onError).on('exit', onExit);
            worker.postMessage({ expressions, precision });
        });
    }
}
