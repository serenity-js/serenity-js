// Evaluates the math.js expressions of the local API server's callers, which are the agents' code, within limits, so that
// no expression can stop the server, which every run of an evaluation shares: how long an expression, and how many of
// them, it takes; how long, and how much memory, one evaluation may use, in a process of its own, which V8 aborts when
// it runs out of memory, whatever the expression; and no function that changes what later expressions do. An expression
// that exceeds a limit is refused with an error, as api.mathjs.org refuses one that takes too long, and the next gets a
// fresh process.
import { type ChildProcess, fork as forkChild } from 'node:child_process';

export interface EvaluatorLimits {
    /** How long one evaluation may take, before it's stopped */
    timeoutMs: number;
    /** How much memory the process that evaluates may use, before V8 aborts it */
    memoryMb: number;
    /** How long an expression may be, in characters */
    maxExpressionLength: number;
    /** How many expressions a request may hold */
    maxExpressions: number;
}

/** What the server asks of what evaluates its expressions, which a spec can stand in for */
export interface Evaluating {
    /** The result of an expression, or of each of a list of them, as text; rejects with why it can't */
    evaluate(expression: string, precision: number | undefined): Promise<string>;
    evaluate(expression: string[], precision: number | undefined): Promise<string[]>;
}

export class Evaluator implements Evaluating {

    private readonly limits: EvaluatorLimits;
    private readonly fork: typeof forkChild;
    private process: ChildProcess | undefined;
    private stopping: Promise<void> = Promise.resolve();
    private queue: Promise<unknown> = Promise.resolve();

    /** `limits` bound what it evaluates; `fork` starts its child, as `child_process.fork` does, which a spec can stand in for */
    constructor(limits: EvaluatorLimits, { fork = forkChild }: { fork?: typeof forkChild } = {}) {
        this.limits = limits;
        this.fork = fork;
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
        // one at a time, since a process that's stopped for one expression would take another's with it
        const answer = this.queue.then(() => this.run(expression, precision));
        this.queue = answer.catch(() => undefined);
        return answer;
    }

    /** The process id of the child that evaluates, `undefined` while there is none: before the first expression, and after one has exited */
    get pid(): number | undefined {
        return this.process?.pid;
    }

    async close(): Promise<void> {
        await this.stop();
    }

    /** Kills the process that evaluates, if there is one, and resolves once it, and any that was killed before it, has exited. */
    private stop(): Promise<void> {
        const evaluating = this.process;
        this.process = undefined;
        if (evaluating !== undefined && evaluating.exitCode === null && evaluating.signalCode === null) {
            const exited = new Promise<void>(resolve => evaluating.once('exit', () => resolve()));
            evaluating.kill('SIGKILL');
            this.stopping = Promise.all([ this.stopping, exited ]).then(() => undefined);
        }
        return this.stopping;
    }

    /** The process that evaluates, started if there is none, once it has loaded math.js: that's not what the timeout limits */
    private async start(): Promise<ChildProcess> {
        if (this.process === undefined) {
            const evaluating = this.fork(new URL('./evaluator-worker.ts', import.meta.url), [], {
                execArgv: [ `--max-old-space-size=${ this.limits.memoryMb }` ],
                stdio: [ 'ignore', 'ignore', 'ignore', 'ipc' ],
            });
            this.process = evaluating;
            // one that's gone, whatever took it, is replaced by the next evaluation's
            evaluating.once('exit', () => {
                if (this.process === evaluating) {
                    this.process = undefined;
                }
            });
            await new Promise<void>((resolve, reject) => {
                const onMessage = () => {
                    evaluating.off('exit', onExit).off('error', onError);
                    resolve();
                };
                const onExit = () => {
                    evaluating.off('message', onMessage).off('error', onError);
                    reject(new Error('Worker terminated unexpectedly'));
                };
                // a process that couldn't start, or be reached, which an unhandled 'error' event would take the server down for
                const onError = (error: Error) => {
                    evaluating.off('message', onMessage).off('exit', onExit);
                    void this.stop();
                    reject(error);
                };
                evaluating.once('message', onMessage);
                evaluating.once('exit', onExit);
                evaluating.once('error', onError);
            });
            evaluating.on('error', () => undefined);
        }
        return this.process;
    }

    private async run(expressions: string | string[], precision: number | undefined): Promise<string | string[]> {
        const { timeoutMs, memoryMb } = this.limits;
        const evaluating = await this.start();
        return new Promise((resolve, reject) => {
            const settle = (finish: () => void) => {
                clearTimeout(timer);
                evaluating.off('message', onMessage).off('exit', onExit);
                finish();
            };
            const timer = setTimeout(() => settle(() => {
                void this.stop();
                reject(new Error(`Promise timed out after ${ timeoutMs } delay`));
            }), timeoutMs);
            const onMessage = ({ result, error }: { result?: string | string[], error?: string }) =>
                settle(() => error === undefined ? resolve(result as string | string[]) : reject(new Error(error)));
            // V8 aborts a process that's out of memory, with SIGABRT
            const onExit = (_code: number | null, signal: NodeJS.Signals | null) => settle(() => {
                this.process = undefined;
                reject(signal === 'SIGABRT' ? new Error(`Evaluation ran out of memory (limit ${ memoryMb } MB)`) : new Error('Worker terminated unexpectedly'));
            });
            evaluating.on('message', onMessage).on('exit', onExit);
            evaluating.send({ expressions, precision }, error => error && settle(() => {
                void this.stop();
                reject(error);
            }));
        });
    }
}
