import { fileURLToPath } from 'node:url';
import { inspect } from 'node:util';
import { runInNewContext } from 'node:vm';

import { beforeEach, describe, it } from 'mocha';

import { RuntimeError } from '../../src/errors/index.js';
import { expect } from '../expect.js';

const __filename = fileURLToPath(import.meta.url);

describe('RuntimeError', () => {

    describe('subclass', () => {

        class CustomError extends RuntimeError {
            constructor(message: string) {
                super(CustomError, message);
            }
        }

        let error: RuntimeError;

        beforeEach(() => {
            error = new CustomError('something happened');
        });

        it('is recognised as an instance of its type', () => {
            expect(error).to.be.instanceOf(Error);
            expect(error).to.be.instanceOf(RuntimeError);
            expect(error).to.be.instanceOf(CustomError);
        });

        it('has a message', () => {
            expect(error.message).to.equal('something happened');
        });

        it('retains the stacktrace', () => {
            const frames = error.stack.split('\n');

            expect(frames[0]).to.equal('CustomError: something happened');
            expect(frames[1]).to.contain(__filename);
        });
    });

    describe('when propagating errors', () => {

        class ApplicationError extends RuntimeError {
            constructor(message: string, cause?: Error) {
                super(ApplicationError, message, cause);
            }
        }

        class IOError extends RuntimeError {
            constructor(message: string, cause?: Error) {
                super(IOError, message, cause);
            }
        }

        it('includes the stack trace of the original errors', () => {

            const fsError  = new Error('ENOENT: no such file or directory');
            const ioError  = new IOError(`Directory not writable`, fsError);
            const appError = new ApplicationError('Report could not be saved', ioError);

            const significantFrames = appError.stack.split('\n').filter(frame => ! frame.startsWith('    '));

            expect(significantFrames).to.deep.equal([
                'ApplicationError: Report could not be saved; Directory not writable; ENOENT: no such file or directory',
                'Caused by: IOError: Directory not writable; ENOENT: no such file or directory',
                'Caused by: Error: ENOENT: no such file or directory',
            ]);
        });
    });

    describe('when the cause is not an Error', () => {

        class ApplicationError extends RuntimeError {
            constructor(message: string, cause?: unknown) {
                super(ApplicationError, message, cause);
            }
        }

        function caught(fn: () => void): unknown {
            try {
                fn();
                return undefined;
            }
            catch (error: unknown) {
                return error;
            }
        }

        it('accepts a value caught as unknown', () => {
            const cause = caught(() => {
                throw 'ENOENT';
            });

            const error = new ApplicationError('Report could not be saved', cause);

            expect(error.message).to.equal("Report could not be saved; 'ENOENT'");
        });

        it('keeps a string cause, wrapped in an Error', () => {
            const error = new ApplicationError('Report could not be saved', 'ENOENT');

            expect(error.cause).to.be.instanceOf(Error);
            expect(error.cause.message).to.equal("'ENOENT'");
            expect(error.cause.cause).to.equal('ENOENT');
        });

        it('keeps an object cause, wrapped in an Error', () => {
            const cause = { code: 'ENOENT', path: '/reports' };

            const error = new ApplicationError('Report could not be saved', cause);

            expect(error.cause).to.be.instanceOf(Error);
            expect(error.cause.message).to.equal("{ code: 'ENOENT', path: '/reports' }");
            expect(error.cause.cause).to.equal(cause);
        });

        it('describes the cause in the stack trace', () => {
            const error = new ApplicationError('Report could not be saved', { code: 'ENOENT' });

            const significantFrames = error.stack.split('\n').filter(frame => ! frame.startsWith('    '));

            expect(significantFrames).to.deep.equal([
                "ApplicationError: Report could not be saved; { code: 'ENOENT' }",
                "Caused by: Error: { code: 'ENOENT' }",
            ]);
            expect(error.stack.split('\n').at(-1)).to.equal("Caused by: Error: { code: 'ENOENT' }");
        });

        it('describes the cause when converted to a string', () => {
            const error = new ApplicationError('Report could not be saved', 42);

            expect(error.toString()).to.equal('ApplicationError: Report could not be saved; 42');
        });

        it('does not repeat the cause in a multi-line message', () => {
            const error = new ApplicationError('Report could not be saved\nCheck the permissions', 'ENOENT');

            expect(error.message).to.equal('Report could not be saved\nCheck the permissions');
            expect(error.cause.cause).to.equal('ENOENT');
        });

        it('keeps an Error created in another realm as it is', () => {
            const cause = runInNewContext("new Error('ENOENT')");

            const error = new ApplicationError('Report could not be saved', cause);

            expect(error.cause).to.equal(cause);
            expect(error.message).to.equal('Report could not be saved; ENOENT');
        });

        it('treats a null cause as no cause', () => {
            const error = new ApplicationError('Report could not be saved', null);

            expect(error.cause).to.equal(undefined);
            expect(error.message).to.equal('Report could not be saved');
        });

        it('describes a cause whose custom inspection fails', () => {
            const cause = {
                [inspect.custom]: () => {
                    throw new Error('Inspection failed');
                },
            };

            const error = new ApplicationError('Report could not be saved', cause);

            expect(error.message).to.equal('Report could not be saved; [object Object]');
            expect(error.cause.cause).to.equal(cause);
        });

        it('describes a cause that cannot be inspected or converted to a string', () => {
            const cause = {
                [inspect.custom]: () => {
                    throw new Error('Inspection failed');
                },
                get [Symbol.toStringTag](): string {
                    throw new Error('Conversion failed');
                },
            };

            const error = new ApplicationError('Report could not be saved', cause);

            expect(error.message).to.equal('Report could not be saved; [object]');
            expect(error.cause.cause).to.equal(cause);
        });

        it('wraps an Error whose message cannot be read', () => {
            const cause = new Error('ENOENT');
            Object.defineProperty(cause, 'message', {
                get: () => {
                    throw new Error('Message unavailable');
                },
            });

            const error = new ApplicationError('Report could not be saved', cause);

            expect(error.cause).to.not.equal(cause);
            expect(error.cause.cause).to.equal(cause);
        });

        it('wraps an Error whose message is not a string', () => {
            const cause = new Error('ENOENT');
            // V8 formats the stack trace when it's first read, which would fail with a Symbol message
            const stack = cause.stack;
            Object.defineProperty(cause, 'message', { value: Symbol('ENOENT') });

            expect(cause.stack).to.equal(stack);

            const error = new ApplicationError('Report could not be saved', cause);

            expect(error.cause).to.not.equal(cause);
            expect(error.cause.cause).to.equal(cause);
        });

        it('keeps a revoked Proxy as the cause', () => {
            const { proxy, revoke } = Proxy.revocable({}, {});
            revoke();

            const error = new ApplicationError('Report could not be saved', proxy);

            expect(error.cause).to.be.instanceOf(Error);
            // compared by reference, because chai can't inspect a revoked Proxy
            expect(error.cause.cause === proxy).to.equal(true);
        });

        it('shortens a long description of the cause', () => {
            const cause = Object.fromEntries(Array.from({ length: 1000 }, (_, index) => [ `key${ index }`, index ]));

            const error = new ApplicationError('Report could not be saved', cause);

            expect(error.cause.message).to.have.lengthOf(1000);
            expect(error.cause.message).to.match(/^{ key0: 0, .*…$/);
            expect(error.cause.cause).to.equal(cause);
        });
    });
});
