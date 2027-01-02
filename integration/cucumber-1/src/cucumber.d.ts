// Cucumber 1 ships no type declarations: these describe what the step definitions and support files here use of it
declare module 'cucumber' {

    /** A data table, as Cucumber passes it to a step */
    export interface TableDefinition {
        raw(): string[][];
        rows(): string[][];
        hashes(): Array<Record<string, string>>;
        rowsHash(): Record<string, string>;
    }

    /**
     * A step or a hook. Cucumber calls it with the values its pattern captured, and a data table or a doc string,
     * so any function accepts them, and it may return anything, such as a promise or 'pending'
     */
    type Code = (...parameters: never[]) => unknown;

    interface StepOptions {
        timeout?: number;
    }

    interface HookOptions {
        tags?: string[];
        timeout?: number;
    }

    /**
     * What Cucumber 1 calls a file of step definitions or support code with, as `this`: the file exports a function,
     * which defines the steps and hooks through it
     */
    export interface SupportCode {
        Given(pattern: RegExp | string, code: Code): void;
        Given(pattern: RegExp | string, options: StepOptions, code: Code): void;

        When(pattern: RegExp | string, code: Code): void;
        When(pattern: RegExp | string, options: StepOptions, code: Code): void;

        Then(pattern: RegExp | string, code: Code): void;
        Then(pattern: RegExp | string, options: StepOptions, code: Code): void;

        Before(code: Code): void;
        Before(options: HookOptions, code: Code): void;

        After(code: Code): void;
        After(options: HookOptions, code: Code): void;

        setDefaultTimeout(milliseconds: number): void;
    }
}
