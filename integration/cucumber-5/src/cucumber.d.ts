// Cucumber 5 ships no type declarations: these describe what the step definitions and support files here use of it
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
        tags?: string;
        timeout?: number;
    }

    export function Given(pattern: RegExp | string, code: Code): void;
    export function Given(pattern: RegExp | string, options: StepOptions, code: Code): void;

    export function When(pattern: RegExp | string, code: Code): void;
    export function When(pattern: RegExp | string, options: StepOptions, code: Code): void;

    export function Then(pattern: RegExp | string, code: Code): void;
    export function Then(pattern: RegExp | string, options: StepOptions, code: Code): void;

    export function Before(code: Code): void;
    export function Before(options: HookOptions, code: Code): void;

    export function After(code: Code): void;
    export function After(options: HookOptions, code: Code): void;

    export function setDefaultTimeout(milliseconds: number): void;
}
