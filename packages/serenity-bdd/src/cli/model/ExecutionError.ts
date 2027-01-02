import { RuntimeError } from '@serenity-js/core';

/**
 * An error that has occurred during the execution of the Serenity BDD jar.
 */
export class ExecutionError extends RuntimeError {
    constructor(message: string, cause?: unknown) {
        super(ExecutionError, message, cause);
    }
}
