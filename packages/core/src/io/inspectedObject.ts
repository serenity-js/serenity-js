import util from 'node:util';

import { ValueInspector } from './reflection/index.js';

/**
 * The `options` Node.js gives a custom `util.inspect` function: the options of `util.inspect`, and `stylize`.
 *
 * `@types/node` calls this type `util.InspectOptionsStylized` up to version 24, and `util.InspectContext` from version 26.
 * The declarations of `@serenity-js/core` define it here, so that they compile with either.
 */
export interface InspectContext extends util.InspectOptions {
    stylize(text: string, styleType: 'special' | 'number' | 'bigint' | 'boolean' | 'undefined' | 'null' | 'string' | 'symbol' | 'date' | 'regexp' | 'module' | 'name'): string;
}

export function inspectedObject<T>(value: T, allowFields?: Array<keyof T>): (depth: number, options: InspectContext, inspect: typeof util.inspect) => string {
    return function (depth: number, options: InspectContext, inspect: typeof util.inspect = util.inspect): string {
        const typeName = options.stylize(ValueInspector.typeOf(value), 'special');

        if (depth < 0) {
            return typeName;
        }

        const fields = Object.getOwnPropertyNames(value)
            .filter(field => typeof value[field] !== 'function')
            .filter(field => allowFields ? allowFields.includes(field as keyof T) : true)
            .sort();

        if (fields.length === 0) {
            return `${ typeName } { }`;
        }

        const newOptions = Object.assign({}, options, {
            depth: options?.depth > 0
                ? options.depth - 1
                : undefined,
        });

        const padding = ' '.repeat(2);

        const lines = fields.flatMap(
            field => `${ field }: ${ inspect(value[field], newOptions) }`
                .split('\n')
                .map(line => `${ padding }${ line }`)
        ).join('\n');

        return `${ typeName } {\n${ lines }\n}`;
    }
}
