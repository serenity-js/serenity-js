import { types } from 'node:util';

import { TinyType } from 'tiny-types';

import { inspected } from '../../io/inspected.js';

/**
 * Base class for custom errors that may occur during execution of a test scenario.
 *
 * ## Defining a custom error
 *
 * ```ts
 * import { RuntimeError } from '@serenity-js/core'
 *
 * export class CustomError extends RuntimeError {
 *   constructor(message: string, cause?: unknown) {
 *       super(CustomError, message, cause);
 *   }
 * }
 * ```
 *
 * ## Wrapping a sync error
 *
 * ```ts
 * try {
 *     operationThatMightThrowAnError();
 * } catch(error: unknown) {
 *     // catch and re-throw, with a cause of any type
 *     throw new CustomError('operationThatMightThrowAnError has failed', error);
 * }
 * ```
 *
 * ## Wrapping an async error
 *
 * ```ts
 * operationThatMightRejectAPromise()
 *   .catch((error: unknown) => {
 *     // catch and re-throw, with a cause of any type
 *     throw new CustomError('operationThatMightThrowAnError has failed', error)
 *   })
 * ```
 *
 * ## Registering a custom error with [`ErrorSerialiser`](https://serenity-js.org/api/core/class/ErrorSerialiser/)
 *
 * ```ts
 * import { RuntimeError } from '@serenity-js/core'
 * import { ErrorSerialiser } from '@serenity-js/core/io'
 *
 * export class CustomError extends RuntimeError {
 *
 *    static fromJSON(serialised: JSONObject): CustomError {
 *         const error = new CustomError(
 *             serialised.message as string,
 *             ErrorSerialiser.deserialise(serialised.cause as string | undefined),
 *         );
 *
 *         error.stack = serialised.stack as string;
 *
 *         return error;
 *     }
 *
 *   constructor(message: string, cause?: unknown) {
 *       super(CustomError, message, cause);
 *   }
 * }
 *
 * ErrorSerialiser.registerErrorTypes(CustomError)
 * ```
 *
 * @group Errors
 */
export abstract class RuntimeError extends Error {

    /**
     * Symbol used to brand RuntimeError instances for cross-module instanceof checks.
     * This addresses the dual-package hazard where the same class loaded from
     * both ESM and CJS creates distinct constructor functions.
     */
    private static readonly TYPE_BRAND = Symbol.for('@serenity-js/core/RuntimeError');

    /**
     * Custom instanceof check that works across module boundaries.
     * This addresses the dual-package hazard where the same class loaded from
     * both ESM and CJS creates distinct constructor functions.
     *
     * The check walks up the prototype chain of the instance and compares
     * constructor names, which remain consistent across module boundaries.
     */
    static [Symbol.hasInstance](instance: unknown): boolean {
        if (instance === null || typeof instance !== 'object') {
            return false;
        }

        // First, verify this is a RuntimeError instance using the brand
        if ((instance as any)[RuntimeError.TYPE_BRAND] !== true) {
            return false;
        }

        // When checking against the base RuntimeError class, any branded instance qualifies
        if (this.name === 'RuntimeError') {
            return true;
        }

        // For subclass checks, walk the prototype chain and compare by name
        // This works across ESM/CJS boundaries where constructor references differ
        let proto = Object.getPrototypeOf(instance);
        while (proto !== null) {
            if (proto.constructor?.name === this.name) {
                return true;
            }
            proto = Object.getPrototypeOf(proto);
        }

        return false;
    }

    /**
     * The root cause of this [`RuntimeError`](https://serenity-js.org/api/core/class/RuntimeError/), if any.
     *
     * When the cause given to the constructor isn't an [`Error`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Error),
     * such as a string or an object thrown or rejected with, it's wrapped in an `Error` that describes it,
     * and whose own `cause` is the original value.
     */
    public readonly cause?: Error;

    /**
     * @param type - Constructor function used to instantiate a subclass of a RuntimeError
     * @param message - Human-readable description of the error
     * @param [cause] - The root cause of this [`RuntimeError`](https://serenity-js.org/api/core/class/RuntimeError/), if any.
     *  Can be a value of any type, such as the `unknown` value of a `catch` clause.
     */
    protected constructor(
        type: new (...args: any[]) => RuntimeError,
        message: string,
        cause?: unknown,
    ) {
        const rootCause = RuntimeError.asError(cause);

        const errorMessage = message || '';
        const isMultiline = errorMessage.includes('\n');
        const causeAlreadyIncluded = rootCause?.message && errorMessage.includes(rootCause.message);

        super(
            isMultiline || causeAlreadyIncluded
                ? errorMessage
                : errorMessage + (rootCause?.message ? `; ${ rootCause.message }` : '')
        );

        Object.setPrototypeOf(this, type.prototype);
        this.name = this.constructor.name;
        this.cause = rootCause;

        // Brand the instance for cross-module instanceof checks
        (this as any)[RuntimeError.TYPE_BRAND] = true;

        Error.captureStackTrace(this, type);

        if (rootCause) {
            this.stack = `${ this.stack }\nCaused by: ${ rootCause.stack }`;
        }
    }

    /**
     * Returns the cause as it is when it's an `Error`, including one created in another realm,
     * and otherwise wraps it in an `Error` that describes it and keeps it as its own `cause`.
     */
    private static asError(cause: unknown): Error | undefined {
        if (cause === undefined || cause === null) {
            return undefined;
        }

        if (RuntimeError.isError(cause)) {
            return cause;
        }

        const description = RuntimeError.describe(cause);
        const wrapper = new Error(description, { cause });

        // A stack trace of the wrapper would only point to this constructor
        wrapper.stack = `${ wrapper.name }: ${ wrapper.message }`;

        // The original value can only be serialised when JSON can represent it; its description can always be
        Object.defineProperty(wrapper, 'toJSON', {
            value: () => ({
                name:    wrapper.name,
                message: wrapper.message,
                stack:   wrapper.stack,
                cause:   RuntimeError.jsonFrom(cause, description),
            }),
        });

        return wrapper;
    }

    private static isError(value: unknown): value is Error {
        try {
            // an Error whose message or stack can't be read as a string is wrapped, like any other value
            return (value instanceof Error || types.isNativeError(value))
                && typeof value.message === 'string'
                && (value.stack === undefined || typeof value.stack === 'string');
        }
        catch {
            // a revoked Proxy throws when its prototype is read, and a getter might throw too
            return false;
        }
    }

    private static describe(value: unknown): string {
        const maxLength = 1000;

        const description = RuntimeError.firstOf(
            () => inspected(value, { compact: true, depth: 2 }),
            // when the value's custom inspection throws
            () => Object.prototype.toString.call(value),
        ) ?? `[${ typeof value }]`;

        return description.length > maxLength
            ? description.slice(0, maxLength - 1) + '…'
            : description;
    }

    private static firstOf(...describers: Array<() => string>): string | undefined {
        for (const describe of describers) {
            try {
                return describe();
            }
            catch {
                // try the next one
            }
        }

        return undefined;
    }

    private static jsonFrom(value: unknown, fallback: string): unknown {
        try {
            // JSON.stringify returns undefined for a Symbol, which JSON.parse rejects
            return JSON.parse(JSON.stringify(value));
        }
        catch {
            return fallback;
        }
    }

    /**
     * Human-readable description of the error
     */
    toString(): string {
        return `${ this.constructor.name }: ${ this.message }`;
    }

    toJSON(): object {
        return TinyType.prototype.toJSON.apply(this)
    }
}
