// The checks of the files the harness reads, such as a specs directory's, config.json and a results directory's, with
// zod schemas. Every field that's wrong is reported, not just the first, each with its path and the file, as one line:
// `<file>: <path> is missing`, `<file>: <path> is <value>, not <expected>`, and
// `<file>: <path> isn't a field it takes: <fields>`, so a file can be fixed in one go, rather than failing with a
// TypeError somewhere further on. Every schema carries what it expects as its error, objects and lists too, such as
// `z.string({ error: 'a string' })`.
import { readFileSync } from 'node:fs';

import { z } from 'zod';

/** What's wrong with a file: every field that isn't what the harness expects, one per line, each with its path. */
class Invalid extends Error {

    constructor(problems: readonly string[]) {
        super(problems.join('\n'));
    }
}

/** `text`, the contents of `file`, parsed; or an error that names the file. */
export function parseJson(text: string, file: string): unknown {
    try {
        return JSON.parse(text);
    }
    catch (error) {
        throw new Error(`${ file } isn't JSON: ${ (error as Error).message }`);
    }
}

const shown = (value: unknown) => {
    // a number on its own that JSON can't write, such as the Infinity JSON.parse reads 1e999 as, would otherwise show
    // as null. One inside an object or a list still does
    const json = typeof value === 'number' && ! Number.isFinite(value) ? String(value) : JSON.stringify(value) ?? String(value);
    return json.length > 60 ? `${ json.slice(0, 60) }…` : json;
};

/** A key as a path shows it: after a dot, or in brackets, quoted, where a dot would make it ambiguous */
const keyOf = (key: PropertyKey) => typeof key === 'string' && key !== '' && ! /[\s."[\]]/.test(key) ? `.${ key }` : `[${ JSON.stringify(String(key)) }]`;

function pathOf(path: readonly PropertyKey[]): string {
    return path.reduce<string>((rendered, key) => typeof key === 'number' ? `${ rendered }[${ key }]` : `${ rendered }${ keyOf(key) }`, '').replace(/^\./, '');
}

const unwrapped = (schema: z.ZodType): z.ZodType => schema instanceof z.ZodNullable || schema instanceof z.ZodOptional ? unwrapped(schema.unwrap() as z.ZodType) : schema;

/**
 * The fields of the object schema at `path` in `schema`, or the keys of a record of an enum's, to list what an object
 * takes. A union's option is the one `input`, the object at `path`, names by its discriminator; along the way, every
 * option's fields.
 */
function fieldsAt(schema: z.ZodType, path: readonly PropertyKey[], input: unknown): string[] {
    const at = unwrapped(schema);
    if (at instanceof z.ZodDiscriminatedUnion) {
        const options = at.options as z.ZodType[];
        if (path.length === 0) {
            const discriminator = at._zod.def.discriminator;
            const named = (input as Record<string, unknown> | undefined)?.[discriminator];
            const option = options.find(each => each instanceof z.ZodObject && (each.shape[discriminator] as z.ZodLiteral | undefined)?.value === named);
            return option ? fieldsAt(option, path, input) : [ ...new Set(options.flatMap(each => fieldsAt(each, path, input))) ];
        }
        return [ ...new Set(options.flatMap(each => fieldsAt(each, path, input))) ];
    }
    if (path.length === 0) {
        if (at instanceof z.ZodRecord && at.keyType instanceof z.ZodEnum) {
            return at.keyType.options.map(String);
        }
        return at instanceof z.ZodObject ? Object.keys(at.shape) : [];
    }
    const [ key, ...rest ] = path;
    if (at instanceof z.ZodObject) {
        const field = (at.shape as Record<string, z.ZodType>)[String(key)];
        return field ? fieldsAt(field, rest, input) : [];
    }
    if (at instanceof z.ZodArray) {
        return fieldsAt(at.element as z.ZodType, rest, input);
    }
    if (at instanceof z.ZodRecord) {
        return fieldsAt(at.valueType as z.ZodType, rest, input);
    }
    return [];
}

const REFUSED = 'refused';

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && ! Array.isArray(value);

/**
 * An object whose every own entry passes `entry`, whatever its key. Unlike z.record, which leaves out a key
 * `__proto__`, though JSON.parse keeps it as an own key, and `Object.entries` lists it. Its entries are checked, not
 * parsed: the object comes out as it went in, so `entry` mustn't transform. An unknown field of an object entry is
 * reported without the fields it takes.
 */
export const recordOf = <T extends z.ZodType>(entry: T) => z.custom<Record<string, z.infer<T>>>(isObject, { error: 'an object' })
    .superRefine((record, context) => {
        for (const [ key, value ] of Object.entries(record)) {
            const result = entry.safeParse(value, { reportInput: true });
            for (const issue of result.success ? [] : result.error.issues) {
                context.addIssue({ ...issue, path: [ key, ...issue.path ] } as z.core.$ZodRawIssue);
            }
        }
    });

/** A field a file may not have, whatever its value, and why, such as a rule's fix: `<file>: <path> isn't allowed: <why>` */
export const refused = (why: string) => z.unknown().refine(() => false, { error: why, params: { [REFUSED]: true } }).optional();

function linesOf(schema: z.ZodType, issue: z.core.$ZodIssue, file: string): string[] {
    const path = pathOf(issue.path);
    const input = (issue as { input?: unknown }).input;
    if (issue.code === 'unrecognized_keys') {
        const known = fieldsAt(schema, issue.path, input);
        return issue.keys.map(key => `${ file }: ${ pathOf([ ...issue.path, key ]) } isn't a field it takes: ${ known.join(', ') }`);
    }
    if (issue.code === 'invalid_key') {
        const parent = pathOf(issue.path.slice(0, -1));
        return [ `${ file }: ${ parent ? `${ parent } ` : '' }has the key ${ shown(issue.path.at(-1)) }, which isn't ${ issue.issues[0]?.message ?? 'one it takes' }` ];
    }
    if (issue.code === 'custom' && issue.params?.[REFUSED] === true) {
        return [ `${ file }: ${ path } isn't allowed: ${ issue.message }` ];
    }
    if (issue.code === 'invalid_union' && 'discriminator' in issue && typeof issue.discriminator === 'string') {
        // the issue is on the discriminator, and its input is the object that has it
        const named = (input as Record<string, unknown> | undefined)?.[issue.discriminator];
        const options = (issue as { options?: unknown[] }).options ?? [];
        return [ named === undefined
            ? `${ file }: ${ path } is missing`
            : `${ file }: ${ path } is ${ shown(named) }, not one of ${ options.join(', ') }` ];
    }
    // a field that's missing has no input, whatever it would have had to be
    return [ input === undefined
        ? `${ file }: ${ path || 'the file' } is missing`
        : `${ file }: ${ path || 'the file' } is ${ shown(input) }, not ${ issue.message }` ];
}

/** What's wrong with `value`, the contents of `file`, by `schema`: every problem, or none. */
export function problemsIn(schema: z.ZodType, value: unknown, file: string): string[] {
    const result = schema.safeParse(value, { reportInput: true });
    return result.success ? [] : result.error.issues.flatMap(issue => linesOf(schema, issue, file));
}

/** `value`, the contents of `file`, parsed by `schema`; or an Invalid with every problem, each naming its field and the file. */
export function validated<S extends z.ZodType>(schema: S, value: unknown, file: string): z.infer<S> {
    const result = schema.safeParse(value, { reportInput: true });
    if (! result.success) {
        throw new Invalid(result.error.issues.flatMap(issue => linesOf(schema, issue, file)));
    }
    return result.data;
}

/** The JSON file `file`, parsed by `schema`; or an error that names the file, and every field that's wrong in it. */
export function read<S extends z.ZodType>(schema: S, file: string): z.infer<S> {
    return validated(schema, parseJson(readFileSync(file, 'utf8'), file), file);
}
