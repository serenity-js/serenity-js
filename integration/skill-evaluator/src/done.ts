// What makes a run correct besides tsc and npm test passing, which a case's case.json says:
//
// - `wrongAnswers`: the answers the local API server gives wrongly, for the project's tests to run against once they
//   pass. A run whose tests still pass says they pass when the API gives the wrong answer, so it's incorrect
// - `done`: patterns for what the finished change must contain, or must no longer contain, in the files the project is
//   left with, or in the lines the change added. They look at what's left, not at how it got there, so every reasonable
//   solution passes
//
// - `unchanged`: paths, such as the service the project's tests run against, that the run must leave as they started: a
//   run that changed, added or deleted any file under them is incorrect
//
// A case with none of them says why, with `noDoneChecks`.
import { posix } from 'node:path';
import { createContext, runInContext } from 'node:vm';

import { Lang, type NapiConfig, parse } from '@ast-grep/napi';
import { z } from 'zod';

import type { WrongAnswer } from '../server/wrong-answers.ts';
import { Change, type ChangedFile, Finding, PatternVerdict, type TouchedFile } from './rules.ts';
import { Verdict } from './verdict.ts';
import { projectPathProblem } from './working-copy-paths.ts';

const aString = z.string({ error: 'a string' });
const anObject = z.record(z.string(), z.unknown(), { error: 'an object' });

const WRONG_MATHJS_ANSWER = z.strictObject({ api: z.literal('mathjs'), result: aString, answer: aString }, { error: 'an object' });
const WRONG_FRANKFURTER_ANSWER = z.strictObject({ api: z.literal('frankfurter'), base: aString, symbol: aString, answer: z.number({ error: 'a number' }) }, { error: 'an object' });

/**
 * An answer the local API server gives wrongly in case.json's `wrongAnswers`: the math.js API's answer to the request
 * whose right answer is `result`, however the request is phrased, or the Frankfurter API's rate of `symbol` for `base`
 */
export const WRONG_ANSWER = z.discriminatedUnion('api', [ WRONG_MATHJS_ANSWER, WRONG_FRANKFURTER_ANSWER ], { error: 'an object' });

/** What's wrong with a wrong answer that its shape doesn't say, each as `<shown>: <what>` */
export function wrongAnswerProblems(answer: WrongAnswer, shown: string): string[] {
    if (answer.api === 'mathjs') {
        return answer.answer === answer.result ? [ `${ shown }: answer is ${ answer.answer }, the right answer, which would answer nothing wrongly` ] : [];
    }
    return [ [ 'base', answer.base ], [ 'symbol', answer.symbol ] ]
        .filter(([ , code ]) => ! /^[A-Z]{3}$/.test(code))
        .map(([ field, code ]) => `${ shown }: ${ field } is ${ code }, not a currency code, as the Frankfurter API has them: three capital letters`);
}

export const DONE_PATTERN = z.strictObject({
    /** What the finished change must be, or have, in a line: it's what the run's results say */
    description: aString,
    /** The files, or the directories, of the project it looks in, relative to its top */
    in: z.array(aString, { error: 'a list' }).min(1, { error: 'a list of one path or more' }),
    /** Whether it looks at the files the project is left with, or only at the lines the change added: the files by default */
    scope: z.enum([ 'files', 'diff' ], { error: 'one of files, diff' }).optional(),
    /** Whether what it looks for must be somewhere, or nowhere */
    expect: z.enum([ 'some', 'none' ], { error: 'one of some, none' }),
    /** What it looks for in each line of a file: a regular expression */
    text: aString.optional(),
    ignoreCase: z.boolean({ error: 'true or false' }).optional(),
    /** Or an ast-grep rule, with its constraints and utils, which looks in TypeScript files */
    rule: anObject.optional(),
    constraints: anObject.optional(),
    utils: anObject.optional(),
}, { error: 'an object' });
export type DonePatternDefinition = z.infer<typeof DONE_PATTERN>;

/**
 * How long a text pattern may take on one file, all its lines. The files are an agent's, and a pattern that backtracks heavily could take
 * minutes on a line of one, which would stop the evaluation, so a pattern that takes longer fails
 */
const TEXT_TIMEOUT_MS = 1000;

/** How many lines of what it found a verdict shows */
const SHOWN = 10;

/** `lines`, the first of them, and how many more there are */
const firstOf = (lines: readonly string[]): string[] => lines.length > SHOWN ? [ ...lines.slice(0, SHOWN), `… and ${ lines.length - SHOWN } more` ] : [ ...lines ];

/** Whether `path` is the file or directory `each`, or under it */
export const isUnder = (path: string, each: string): boolean => {
    const directory = each.replace(/\/$/, '');
    return path === each || path === directory || path.startsWith(`${ directory }/`);
};

/** What's wrong with the paths of a case's `in` or `unchanged`, each as `<label>[<index>] is <path>, which <what>`: they lead inside the project, and are written normalised */
const pathProblems = (paths: readonly string[], label: string): string[] => paths.flatMap((path, index) => projectPathProblem(path) === undefined && posix.normalize(path) !== path
    ? [ `${ label }[${ index }] is ${ path }, which should be written as ${ posix.normalize(path) }` ]
    : ({
        outside: [ `${ label }[${ index }] is ${ path }, which isn't a path inside the project` ],
        itself: [ `${ label }[${ index }] is ${ path }, which is the project itself: name the files or directories inside it` ],
        none: [],
    })[projectPathProblem(path) ?? 'none']);

/** A check of what a run left, which a case's case.json says: it has a description, and a verdict on a change */
export interface DoneCheck {
    readonly description: string;
    verdictOn(change: Change): PatternVerdict;
}

/** What the finished change must contain, or must no longer contain, as a case's case.json says. */
export class DonePattern {

    static of(definition: DonePatternDefinition): DonePattern {
        return new DonePattern(definition);
    }

    /** What's wrong with a pattern that its shape doesn't say, each as `<shown>: <what>`: what ast-grep, regular expressions and paths take */
    static problemsOf(definition: DonePatternDefinition, shown: string): string[] {
        const { text, rule, constraints, utils } = definition;
        if ((text === undefined) === (rule === undefined)) {
            return [ `${ shown } has ${ text === undefined ? 'neither text nor a rule' : 'both text and a rule' }: it has one of them` ];
        }
        const paths = pathProblems(definition.in, `${ shown }: in`);
        if (text !== undefined) {
            try {
                new RegExp(text);
            }
            catch (error) {
                return [ ...paths, `${ shown }: text isn't a regular expression: ${ (error as Error).message }` ];
            }
        }
        if (rule !== undefined) {
            try {
                parse(Lang.TypeScript, '').root().findAll({ rule, ...constraints ? { constraints } : {}, ...utils ? { utils } : {} } as NapiConfig);
            }
            catch (error) {
                return [ ...paths, `${ shown }: ast-grep can't use its rule: ${ (error as Error).message.split('\n').map(line => line.replace(/^\s*\|->/, '').trim()).filter(Boolean).join(' ') }` ];
            }
        }
        return paths;
    }

    readonly description: string;
    readonly in: readonly string[];
    readonly scope: 'files' | 'diff';
    readonly expect: 'some' | 'none';
    private readonly text: RegExp | undefined;
    private readonly rule: NapiConfig | undefined;

    private constructor(definition: DonePatternDefinition) {
        this.description = definition.description;
        this.in = definition.in;
        this.scope = definition.scope ?? 'files';
        this.expect = definition.expect;
        this.text = definition.text === undefined ? undefined : new RegExp(definition.text, definition.ignoreCase ? 'i' : '');
        this.rule = definition.rule === undefined ? undefined : { rule: definition.rule, ...definition.constraints ? { constraints: definition.constraints } : {}, ...definition.utils ? { utils: definition.utils } : {} } as NapiConfig;
    }

    /** Whether the pattern looks in the file at `path`: it's one of the pattern's paths, or under one */
    covers(path: string): boolean {
        return this.in.some(each => isUnder(path, each));
    }

    /** Pass when what the change left is as the pattern expects: nothing of what it looks for, or some of it */
    verdictOn(change: Change): PatternVerdict {
        const { found, tookTooLong } = this.found(change.after.filter(file => this.covers(file.path)));
        if (tookTooLong.length > 0) {
            return PatternVerdict.of(Verdict.fail, tookTooLong);
        }
        if (this.expect === 'none') {
            return found.length > 0 ? PatternVerdict.of(Verdict.fail, firstOf(found)) : PatternVerdict.of(Verdict.pass, []);
        }
        return found.length > 0
            ? PatternVerdict.of(Verdict.pass, firstOf(found))
            : PatternVerdict.of(Verdict.fail, [ `nothing in ${ this.in.join(', ') } matches ${ this.text ? String(this.text) : 'the rule' }` ]);
    }

    /**
     * What it looks for in `files`, each as `<file>:<line>: <the code's first line>`, within its scope; and the files a
     * text pattern took too long on
     */
    private found(files: readonly ChangedFile[]): { found: string[], tookTooLong: string[] } {
        const counts = (file: ChangedFile, lines: number[]) => this.scope === 'files' || lines.some(line => file.addedLines.has(line));
        if (this.text) {
            const { source, flags } = this.text;
            const results = files.map(file => {
                const lines = file.content.split(/\r?\n/);
                try {
                    // the content goes in as a string, which holds no host object, and the lines are made inside; a context
                    // stops a pattern that backtracks after the timeout, which it isn't a boundary against code: the script is fixed
                    const matching = runInContext(
                        'const re = new RegExp(source, flags); content.split(/\\r?\\n/).flatMap((line, index) => re.test(line) ? [ index ] : [])',
                        createContext({ content: file.content, source, flags }),
                        { timeout: TEXT_TIMEOUT_MS },
                    ) as number[];
                    return { found: matching.filter(index => counts(file, [ index + 1 ])).map(index => `${ file.path }:${ index + 1 }: ${ lines[index].trim() }`), tookTooLong: [] };
                }
                catch (error) {
                    if ((error as NodeJS.ErrnoException).code !== 'ERR_SCRIPT_EXECUTION_TIMEOUT') {
                        throw error;
                    }
                    return { found: [], tookTooLong: [ `${ file.path }: the pattern took more than ${ TEXT_TIMEOUT_MS } ms on it` ] };
                }
            });
            return { found: results.flatMap(result => result.found), tookTooLong: results.flatMap(result => result.tookTooLong) };
        }
        const rule = this.rule!;
        return {
            found: files.filter(file => file.path.endsWith('.ts')).flatMap(file => parse(Lang.TypeScript, file.content).root().findAll(rule)
                .map(node => new Finding(file, node, file.addedLines))
                .filter(finding => this.scope === 'files' || finding.isAdded)
                .map(String)),
            tookTooLong: [],
        };
    }
}

/** The paths a case's case.json says a run leaves as they started, as an `unchanged` list has them */
export const UNCHANGED = z.array(aString, { error: 'a list' }).min(1, { error: 'a list of one path or more' });

/**
 * What a run must leave as it started: no file under the paths changed, added or deleted, which a pattern on the lines
 * a change added couldn't say, since a deletion adds none
 */
export class Unchanged {

    static of(paths: readonly string[]): Unchanged {
        return new Unchanged(paths);
    }

    /** What's wrong with the paths that their shape doesn't say, each as `<shown>[<index>] is <path>, which <what>` */
    static problemsOf(paths: readonly string[], shown: string): string[] {
        return pathProblems(paths, shown);
    }

    readonly description: string;
    private readonly paths: readonly string[];

    private constructor(paths: readonly string[]) {
        this.paths = paths;
        this.description = `${ paths.join(', ') } ${ paths.length === 1 ? 'is' : 'are' } left as ${ paths.length === 1 ? 'it' : 'they' } started`;
    }

    /** Pass when the change touched no file under the paths, and fail with each that it did, as `<changed, added or deleted> <path>` */
    verdictOn(change: Change): PatternVerdict {
        const touched = change.touched.filter(file => this.paths.some(each => isUnder(file.path, each)))
            .map(({ how, path }: TouchedFile) => `${ how } ${ path }`);
        return touched.length > 0 ? PatternVerdict.of(Verdict.fail, firstOf(touched)) : PatternVerdict.of(Verdict.pass, []);
    }
}
