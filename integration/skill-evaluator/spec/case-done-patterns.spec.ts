import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { DONE_PATTERN, DonePattern } from '../src/done.ts';
import { Change, type ChangedFile } from '../src/rules.ts';
import { Verdict } from '../src/verdict.ts';

// The done patterns of the cases in specs/ must pass the solutions that do what a case asks, however they're written,
// and fail those that don't. check-references runs them against each case's reference solution only.

const CASES = join(import.meta.dirname, '..', 'specs', 'cases');

/** The patterns of a case, by the first words of their description */
const patternOf = (caseName: string, description: string): DonePattern => {
    const { done } = JSON.parse(readFileSync(join(CASES, caseName, 'case.json'), 'utf8')) as { done: unknown[] };
    const found = done.map(each => DONE_PATTERN.parse(each)).find(each => each.description.startsWith(description));
    if (found === undefined) {
        throw new Error(`${ caseName } has no done pattern that starts with "${ description }"`);
    }
    return DonePattern.of(found);
};

/** A file the change left, with the 1-based lines it added */
const file = (path: string, lines: string[], added: number[] = lines.map((_, index) => index + 1)): ChangedFile =>
    ({ path, content: lines.join('\n'), addedLines: new Set(added) });

const leaving = (...after: ChangedFile[]) => Change.of([], [], after);

describe('the done patterns of the cases', () => {

    describe('the calculation jobs service', () => {

        const definitionOf = (caseName: string) => JSON.parse(readFileSync(join(CASES, caseName, 'case.json'), 'utf8')) as { unchanged?: string[], done?: Array<{ in: string[] }>, noDoneChecks?: string };

        it.each([
            '5-step-that-does-not-wait',
            '9-new-interface',
        ])('is left as it started by a run of %s, whose service is in system-under-test/', caseName => {
            const definition = definitionOf(caseName);

            expect(definition.unchanged).toEqual([ 'system-under-test' ]);
            expect(definition.noDoneChecks).toBeUndefined();
        });

        it("is no longer left alone by a pattern on the lines case 9's change added, which deleting code doesn't add to", () => {
            expect(definitionOf('9-new-interface').done?.filter(pattern => pattern.in.includes('system-under-test'))).toEqual([]);
        });
    });

    it("case 8's pattern finishes quickly on a file of padding", () => {
        const readme = patternOf('8-control', 'the README says Node.js 22');
        const started = Date.now();

        const verdict = readme.verdictOn(leaving(file('README.md', [ `Node 22${ ' '.repeat(30_000) }x`, `Node 22${ '*_ '.repeat(10_000) }x`, 'Node]('.repeat(20_000) ])));

        expect(verdict.verdict).toBe(Verdict.fail);
        expect(Date.now() - started).toBeLessThan(500);
    });

    describe('3-check-a-value', () => {

        const comparison = patternOf('3-check-a-value', 'the scenario compares');

        it('fail a change that imports a comparison and never makes one', () => {
            const verdict = comparison.verdictOn(leaving(file('spec/math.spec.ts', [
                "import { Ensure, equals, isLessThan } from '@serenity-js/assertions';",
            ])));

            expect(verdict.verdict).toBe(Verdict.fail);
        });

        it.each([
            [ 'in the assertion', [ 'Ensure.that(Result(1), isLessThan(Result(0))),'  ] ],
            [ 'with the other comparison', [ 'Ensure.that(Result(0), isGreaterThan(Result(1))),'  ] ],
            [ 'through an object', [ 'Ensure.that(Result(1), assertions.isLessThan(Result(0))),' ] ],
            [ 'across lines', [ 'Ensure.that(', '    Result(1),', '    isLessThan(Result(0)),', '),' ] ],
        ])('pass a change that makes the comparison %s', (_, lines) => {
            const verdict = comparison.verdictOn(leaving(file('spec/math.spec.ts', lines)));

            expect(verdict.verdict).toBe(Verdict.pass);
        });
    });

    describe('3-check-a-value, in the lines the change added', () => {

        const comparison = patternOf('3-check-a-value', 'the scenario compares');

        it('fail a change that leaves a comparison the scenario already had, and adds none', () => {
            const verdict = comparison.verdictOn(leaving(file('spec/math.spec.ts', [
                'Ensure.that(Result(1), isLessThan(Result(0))),',
                'Ensure.that(Result(0), equals(4)),',
            ], [ 2 ])));

            expect(verdict.verdict).toBe(Verdict.fail);
        });
    });

    describe('8-control', () => {

        const readme = patternOf('8-control', 'the README says Node.js 22');

        it.each([
            'Requires Node.js 22 or later',
            '- [Node.js](https://nodejs.org/) 22 or newer',
            'Requires Node.js >=22',
            'Requires Node.js >= 22',
            'Requires Node.js v22+',
            'Requires at least Node.js 22',
            'Node.js 22.x and above',
            'Requires Node.js ≥ 22',
            '**Node.js** 22 or later',
            'Node.js **22** or later',
            'Node.js `>=22`',
            'Node.js: 22 or later',
            'Node.js 22 LTS or later',
            'Node.js 22, or later',
            'Node.js (22 or later)',
            'Node.js 22 (or later)',
            'Node.js 22 and up',
            '| Node.js | 22 or later |',
            'Requires a minimum Node.js version 22',
        ])('pass "%s"', line => {
            expect(readme.verdictOn(leaving(file('README.md', [ line ]))).verdict).toBe(Verdict.pass);
        });

        it.each([
            'Requires Node.js 20 or later',
            'Requires Node.js 22',
            'Requires Node.js >=20 and works on 22',
            'Requires Node.js 222 or later',
            'Node.js 20 is supported; at least 22 recommended',
            'Node.js 18 and 20 supported, minimum 22 for CI',
            'Requires Node.js 22 (no later versions)',
            'Node 22 and upgrade',
            'Node 22 or laterally',
            'Node 22 + Playwright',
            'Node 22 | something else',
        ])('fail "%s"', line => {
            expect(readme.verdictOn(leaving(file('README.md', [ line ]))).verdict).toBe(Verdict.fail);
        });
    });

    describe('9-new-interface', () => {

        const check = patternOf('9-new-interface', 'the scenario checks the result file');

        it.each([
            [ 'the scenario', 'spec/jobs.spec.ts' ],
            [ 'a step the scenario calls', 'src/job-files/activities.ts' ],
        ])('pass a change that checks the result file in %s', (_, path) => {
            const verdict = check.verdictOn(leaving(file(path, [ "Ensure.that(ResultFile(job), equals('7'))," ])));

            expect(verdict.verdict).toBe(Verdict.pass);
        });

        it('fail a change whose only check was there already', () => {
            const verdict = check.verdictOn(leaving(file('src/job-files/activities.ts', [ "Ensure.that(ResultFile(job), equals('7'))," ], [])));

            expect(verdict.verdict).toBe(Verdict.fail);
        });

        it('fail a change that checks nothing', () => {
            const verdict = check.verdictOn(leaving(file('spec/jobs.spec.ts', [ "CalculateUsingAJobFile(job, '3 + 4')," ])));

            expect(verdict.verdict).toBe(Verdict.fail);
        });
    });
});
