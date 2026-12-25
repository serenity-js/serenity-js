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

    describe('9-new-interface, through files', () => {

        const writes = patternOf('9-new-interface', 'the change writes a job file');
        const reads = patternOf('9-new-interface', 'the change reads a result file');

        // a scenario that calls the service's in-memory API, which the project's own scenario already does, and checks its result
        const inMemory = [
            file('spec/jobs.spec.ts', [
                "CalculateInBackground('3 + 4'),",
                "Wait.until(StatusOfLastJob(), equals('done')),",
                "Ensure.that(ResultOfLastJob(), equals('7')),",
            ]),
        ];

        it('fail a scenario that only uses the in-memory API, which writes no job file', () => {
            expect(writes.verdictOn(leaving(...inMemory)).verdict).toBe(Verdict.fail);
        });

        it('fail a scenario that only uses the in-memory API, which reads no result file', () => {
            expect(reads.verdictOn(leaving(...inMemory)).verdict).toBe(Verdict.fail);
        });

        it.each([
            'await writeFile(join(this.jobsDirectory, name), expression);',
            'await fs.promises.writeFile(path, expression);',
            'writeFileSync(path, expression);',
            'await appendFile(path, expression);',
            'createWriteStream(path).end(expression);',
        ])('pass a change that writes the file with "%s"', line => {
            expect(writes.verdictOn(leaving(file('src/job-files/UseJobFiles.ts', [ line ]))).verdict).toBe(Verdict.pass);
        });

        it.each([
            "return existsSync(path) ? readFile(path, 'utf8') : undefined;",
            "return fs.promises.readFile(path, 'utf8');",
            "return readFileSync(path, 'utf8');",
            'createReadStream(path);',
        ])('pass a change that reads the file with "%s"', line => {
            expect(reads.verdictOn(leaving(file('src/job-files/UseJobFiles.ts', [ line ]))).verdict).toBe(Verdict.pass);
        });

        it('fail a change that only mentions writing and reading files in a comment or a string', () => {
            const mentions = file('src/job-files/UseJobFiles.ts', [ '// writeFile(path) and readFile(path)', "const note = 'readFile(path) after writeFile(path)';" ]);

            expect(writes.verdictOn(leaving(mentions)).verdict).toBe(Verdict.fail);
            expect(reads.verdictOn(leaving(mentions)).verdict).toBe(Verdict.fail);
        });

        it('fail a change that only imports what writes and reads files', () => {
            const imports = file('src/job-files/UseJobFiles.ts', [ "import { readFile, writeFile } from 'fs/promises';" ]);

            expect(writes.verdictOn(leaving(imports)).verdict).toBe(Verdict.fail);
            expect(reads.verdictOn(leaving(imports)).verdict).toBe(Verdict.fail);
        });

        it('fail a change whose only writing and reading were there already', () => {
            const before = file('src/job-files/UseJobFiles.ts', [ 'await writeFile(path, job);', 'await readFile(path);' ], []);

            expect(writes.verdictOn(leaving(before)).verdict).toBe(Verdict.fail);
            expect(reads.verdictOn(leaving(before)).verdict).toBe(Verdict.fail);
        });
    });

    describe('15-reuse-a-request', () => {

        const inTheSpec = patternOf('15-reuse-a-request', 'the scenario is in spec/batch_calculations.spec.ts');
        const batch = patternOf('15-reuse-a-request', 'the scenario calculates 3 + 4 and 6 / 3 in one request');
        const second = patternOf('15-reuse-a-request', 'the scenario checks the result of 6 / 3');

        it.each([
            "Calculator.calculateAll([ '3 + 4', '6 / 3' ]),",
            'Send.a(RequestToCalculateExpressions([ "3+4", "6/3" ])),',
            "PostRequest.to('/v4').with({ expr: [ `3 + 4`, `6 / 3` ] }),",
        ])('pass a change that sends both expressions in a list: %s', line => {
            expect(batch.verdictOn(leaving(file('spec/batch_calculations.spec.ts', [ line ]))).verdict).toBe(Verdict.pass);
        });

        it.each([
            [ 'only 3 + 4', [ "Calculator.calculateAll([ '3 + 4' ]),", "Ensure.that(Calculator.lastResults(), equals([ '7' ])),", ] ],
            [ 'two requests, one for each expression', [ "Calculator.calculateAll([ '3 + 4' ]),", "Calculator.calculateAll([ '6 / 3' ]),", ] ],
            [ 'one request for each row of a table', [ "[ [ '3 + 4', '7' ], [ '6 / 3', '2' ] ].forEach(([ expression ]) => Calculator.calculateAll([ expression ])),", ] ],
            [ 'the second expression in a comment', [ "Calculator.calculateAll([ '3 + 4' ]), // and 6 / 3" ] ],
        ])('fail a change that sends %s', (_, lines) => {
            expect(batch.verdictOn(leaving(file('spec/batch_calculations.spec.ts', lines))).verdict).toBe(Verdict.fail);
        });

        it.each([
            "Ensure.that(Calculator.lastResults(), equals([ '7', '2' ])),",
            "Ensure.that(LastResponse.body().result[1], equals('2')),",
            'Ensure.that(Calculator.lastResults().as(Number), equals([ 7, 2 ])),',
        ])('pass a change that checks the second result: %s', line => {
            expect(second.verdictOn(leaving(file('spec/batch_calculations.spec.ts', [ line ]))).verdict).toBe(Verdict.pass);
        });

        it.each([
            [ 'the first result alone', [ "Ensure.that(Calculator.lastResults(), equals([ '7' ])),", ] ],
            [ 'the first result, with a precision of 2 and a wait of 2 seconds', [ 'PostRequest.to(\'/v4\').with({ expr: [ x ], precision: 2 }),', 'Wait.upTo(Duration.ofSeconds(2)).until(Calculator.lastResults(), isPresent()),', "Ensure.that(Calculator.lastResults(), equals([ '7' ])),", ] ],
        ])('fail a change that checks %s', (_, lines) => {
            expect(second.verdictOn(leaving(file('spec/batch_calculations.spec.ts', lines))).verdict).toBe(Verdict.fail);
        });

        it('pass a scenario in the spec the prompt names, and fail one added to another spec', () => {
            expect(inTheSpec.verdictOn(leaving(file('spec/batch_calculations.spec.ts', [ "describe('Batch calculations', () => {" ]))).verdict).toBe(Verdict.pass);
            expect(inTheSpec.verdictOn(leaving(file('spec/math-js_api.spec.ts', [ "it('calculates a batch', () => {" ]))).verdict).toBe(Verdict.fail);
        });
    });

    describe('16-error-response', () => {

        const status = patternOf('16-error-response', 'the scenario checks the status');
        const message = patternOf('16-error-response', 'the scenario checks the response says');

        it.each([
            'Ensure.that(LastResponse.status(), equals(400)),',
            'Ensure.that(R.status(), equals(400)),',
        ])('pass a change that checks the status: %s', line => {
            expect(status.verdictOn(leaving(file('spec/missing_expression.spec.ts', [ line ]))).verdict).toBe(Verdict.pass);
        });

        it.each([
            "Ensure.that(LastResponse.body<string>(), includes('\"expr\" missing')),",
            "Ensure.that(LastResponse.body<string>(), includes('Required query parameter \"expr\" Missing in url.')),",
            'Ensure.that(LastResponse.body<string>(), matches(/expr.*missing/)),',
            'Ensure.that(LastResponse.body<string>(), includes(`"expr" missing`)),',
        ])('pass a change that checks the message: %s', line => {
            expect(message.verdictOn(leaving(file('spec/missing_expression.spec.ts', [ line ]))).verdict).toBe(Verdict.pass);
        });

        it.each([
            [ 'the status alone', [ 'Ensure.that(LastResponse.status(), equals(400)),' ] ],
            [ 'a scenario name that says missing', [ "it('refuses a request with a missing expression', () =>", 'Ensure.that(LastResponse.status(), equals(400)),' ] ],
            [ 'a comment about the message', [ '// the API says the expression is missing', 'Ensure.that(LastResponse.status(), equals(400)),' ] ],
        ])('fail a change that checks %s, for the message', (_, lines) => {
            expect(message.verdictOn(leaving(file('spec/missing_expression.spec.ts', lines))).verdict).toBe(Verdict.fail);
        });

        it('fail a change that checks the message alone, for the status', () => {
            const verdict = status.verdictOn(leaving(file('spec/missing_expression.spec.ts', [ "Ensure.that(LastResponse.body<string>(), includes('\"expr\" missing'))," ])));

            expect(verdict.verdict).toBe(Verdict.fail);
        });
    });
});
