import { describe, expect, it } from 'vitest';

import { DONE_PATTERN, DonePattern, type DonePatternDefinition, Unchanged, WRONG_ANSWER, wrongAnswerProblems } from '../src/done.ts';
import { Change, type ChangedFile, type TouchedFile } from '../src/rules.ts';
import { problemsIn } from '../src/schemas/problems.ts';
import { Verdict } from '../src/verdict.ts';

// A case's done patterns say what the finished change must contain, or must no longer contain: they check what the
// project is left with, not how the agent got there, so every reasonable solution passes.

/** A file of the project after the change, with the 1-based lines the change added */
const file = (path: string, lines: string[], added: number[] = []): ChangedFile => ({ path, content: lines.join('\n'), addedLines: new Set(added) });

/** A change that leaves the project with `after` */
const leaving = (...after: ChangedFile[]) => Change.of([], [], after);

const pattern = (definition: Partial<DonePatternDefinition> & Pick<DonePatternDefinition, 'expect'>) =>
    DonePattern.of({ description: 'a description', in: [ 'spec' ], ...definition });

describe('done patterns', () => {

    describe('of text', () => {

        const noExpression = pattern({ expect: 'none', text: 'expression', ignoreCase: true, in: [ 'spec', 'src' ], description: 'nothing says expression' });

        it('fail a change that leaves the text in a file, with the line it is on', () => {
            const verdict = noExpression.verdictOn(leaving(file('spec/math.spec.ts', [ 'describe("Math", () => {', "    it('calculates a single Expression', () => {})" ])));

            expect(verdict.verdict).toBe(Verdict.fail);
            expect(verdict.evidence).toEqual([ "spec/math.spec.ts:2: it('calculates a single Expression', () => {})" ]);
        });

        it('pass a change that leaves the text nowhere', () => {
            const verdict = noExpression.verdictOn(leaving(file('spec/math.spec.ts', [ "it('calculates a single formula', () => {})" ])));

            expect(verdict.verdict).toBe(Verdict.pass);
            expect(verdict.evidence).toEqual([]);
        });

        it('look at the files under the paths they are given, and no others', () => {
            const verdict = noExpression.verdictOn(leaving(
                file('README.md', [ 'an expression' ]),
                file('specs/other.ts', [ 'an expression' ]),
                file('src/Actors.ts', [ 'fine' ]),
            ));

            expect(verdict.verdict).toBe(Verdict.pass);
        });

        it('look at a file named by a path as well as at a directory', () => {
            const readme = pattern({ expect: 'some', text: 'Node\\.js 22', in: [ 'README.md' ] });

            expect(readme.verdictOn(leaving(file('README.md', [ 'Requires Node.js 22 or later' ]))).verdict).toBe(Verdict.pass);
            expect(readme.verdictOn(leaving(file('README.md', [ 'Requires Node.js 20' ]))).verdict).toBe(Verdict.fail);
        });

        it('are case sensitive unless they say otherwise', () => {
            const sensitive = pattern({ expect: 'none', text: 'Expression' });

            expect(sensitive.verdictOn(leaving(file('spec/a.ts', [ 'an expression' ]))).verdict).toBe(Verdict.pass);
        });

        it('that ask for something fail a change with nothing that matches, and say where they looked', () => {
            const formula = pattern({ expect: 'some', text: 'formula', in: [ 'spec', 'src' ] });

            const verdict = formula.verdictOn(leaving(file('spec/a.ts', [ 'nothing' ])));

            expect(verdict.verdict).toBe(Verdict.fail);
            expect(verdict.evidence).toEqual([ 'nothing in spec, src matches /formula/' ]);
        });

        it('that ask for something pass a change with a match, and show it', () => {
            const formula = pattern({ expect: 'some', text: 'formula' });

            const verdict = formula.verdictOn(leaving(file('spec/a.ts', [ 'nothing', 'a formula' ])));

            expect(verdict.verdict).toBe(Verdict.pass);
            expect(verdict.evidence).toEqual([ 'spec/a.ts:2: a formula' ]);
        });

        it('fail a project that has no files under their paths, when they ask for something', () => {
            expect(pattern({ expect: 'some', text: 'formula' }).verdictOn(leaving()).verdict).toBe(Verdict.fail);
        });

        it('show the first of the lines that fail them, and how many more there are', () => {
            const lines = Array.from({ length: 14 }, () => 'an expression');

            const { evidence } = noExpression.verdictOn(leaving(file('spec/a.ts', lines)));

            expect(evidence).toHaveLength(11);
            expect(evidence.at(-1)).toBe('… and 4 more');
        });

        it('see a line with a carriage return as the line it ends', () => {
            expect(pattern({ expect: 'none', text: 'foo$' }).verdictOn(leaving(file('spec/a.ts', [ 'foo\r', 'bar' ]))).verdict).toBe(Verdict.fail);
        });

        it('fail, rather than hang the harness, on a file whose line a pattern that backtracks takes too long on', () => {
            const backtracking = pattern({ expect: 'none', text: '(a+)+$' });
            const started = Date.now();

            const verdict = backtracking.verdictOn(leaving(file('spec/a.ts', [ `${ 'a'.repeat(40) }!` ])));

            expect(Date.now() - started).toBeLessThan(10_000);
            expect(verdict.verdict).toBe(Verdict.fail);
            expect(verdict.evidence).toEqual([ 'spec/a.ts: the pattern took more than 1000 ms on it' ]);
        });

        it('that look at the diff only count the lines the change added', () => {
            const added = pattern({ expect: 'none', text: 'expression', scope: 'diff' });

            expect(added.verdictOn(leaving(file('spec/a.ts', [ 'an expression', 'fine' ], [ 2 ]))).verdict).toBe(Verdict.pass);
            expect(added.verdictOn(leaving(file('spec/a.ts', [ 'an expression', 'fine' ], [ 1 ]))).verdict).toBe(Verdict.fail);
        });

        it('that look at the diff and ask for something need an added line that has it', () => {
            const added = pattern({ expect: 'some', text: 'JOBS_DIR', scope: 'diff', in: [ 'src' ] });

            expect(added.verdictOn(leaving(file('src/Actors.ts', [ 'process.env.JOBS_DIR' ]))).verdict, 'in the project already').toBe(Verdict.fail);
            expect(added.verdictOn(leaving(file('src/Actors.ts', [ 'process.env.JOBS_DIR' ], [ 1 ]))).verdict).toBe(Verdict.pass);
        });
    });

    describe('of an ast-grep rule', () => {

        // a scenario that sends a request itself: it calls Send inside an `it`
        const sendsInTheScenario = pattern({
            expect: 'none',
            description: 'the scenario sends nothing itself',
            in: [ 'spec' ],
            rule: {
                pattern: 'Send.$METHOD($$$)',
                inside: { stopBy: 'end', pattern: 'it($TITLE, $$$)' },
            },
        });

        const scenario = (...body: string[]) => [ "it('supports calculating a single expression', () =>", '    actorCalled("Apisitt").attemptsTo(', ...body.map(line => `        ${ line }`), '    ));' ];

        it('fail a change whose code matches the rule, where it was told to expect none', () => {
            const verdict = sendsInTheScenario.verdictOn(leaving(file('spec/a.spec.ts', scenario('Send.a(Request()),'))));

            expect(verdict.verdict).toBe(Verdict.fail);
            expect(verdict.evidence).toEqual([ 'spec/a.spec.ts:3: Send.a(Request())' ]);
        });

        it('pass a change whose code does not match', () => {
            const verdict = sendsInTheScenario.verdictOn(leaving(file('spec/a.spec.ts', scenario("CalculateExpression('2 + 2'),"))));

            expect(verdict.verdict).toBe(Verdict.pass);
        });

        it('that ask for something pass a change with a match, in a file of any name', () => {
            const aStepThatSendsAndChecks = pattern({
                expect: 'some',
                in: [ 'src', 'spec' ],
                rule: {
                    kind: 'call_expression',
                    has: { field: 'function', pattern: 'Task.where' },
                    all: [
                        { has: { stopBy: 'end', pattern: 'Send.$METHOD($$$)' } },
                        { has: { stopBy: 'end', pattern: 'LastResponse.status()' } },
                    ],
                },
            });

            const step = [ 'export const Calculate = (expression: string) =>', '    Task.where(the`#actor calculates ${ expression }`,', '        Send.a(GetRequest.to("/v4")),', '        Ensure.that(LastResponse.status(), equals(200)),', '    );' ];

            expect(aStepThatSendsAndChecks.verdictOn(leaving(file('src/steps/whatever.ts', step))).verdict).toBe(Verdict.pass);
            expect(aStepThatSendsAndChecks.verdictOn(leaving(file('src/steps/whatever.ts', step.filter(line => ! line.includes('LastResponse'))))).verdict).toBe(Verdict.fail);
        });

        it('look only at TypeScript files', () => {
            expect(sendsInTheScenario.verdictOn(leaving(file('spec/notes.md', scenario('Send.a(Request()),')))).verdict).toBe(Verdict.pass);
        });
    });

    describe('where they look', () => {

        it('covers the files under its paths, and not those of another directory with the same start', () => {
            const spec = pattern({ expect: 'none', text: 'x', in: [ 'spec', 'README.md' ] });

            expect([ 'spec/a.ts', 'spec/deep/a.ts', 'README.md', 'specs/a.ts', 'README.md.bak', 'src/a.ts' ].map(path => spec.covers(path)))
                .toEqual([ true, true, true, false, false, false ]);
        });
    });

    describe('as case.json has them', () => {

        const shape = (definition: unknown) => problemsIn(DONE_PATTERN, definition, 'case.json');
        const problems = (definition: Record<string, unknown>) => [ ...shape(definition), ...DonePattern.problemsOf(definition as unknown as DonePatternDefinition, 'case.json: done[0]') ];

        const valid = { description: 'nothing says expression', in: [ 'spec' ], expect: 'none', text: 'expression' };

        it('are read when they say what to look for, and where', () => {
            expect(problems(valid)).toEqual([]);
            expect(problems({ ...valid, text: undefined, rule: { pattern: 'Send.a($$$)' } })).toEqual([]);
        });

        it('need exactly one of text and a rule', () => {
            expect(problems({ ...valid, text: undefined })).toEqual([ 'case.json: done[0] has neither text nor a rule: it has one of them' ]);
            expect(problems({ ...valid, rule: { pattern: 'Send.a($$$)' } })).toEqual([ 'case.json: done[0] has both text and a rule: it has one of them' ]);
        });

        it('need an expectation that is some or none', () => {
            expect(shape({ ...valid, expect: 'all' })).toEqual([ 'case.json: expect is "all", not one of some, none' ]);
        });

        it('refuse text that is not a regular expression', () => {
            expect(problems({ ...valid, text: '(' })).toEqual([ expect.stringMatching(/^case\.json: done\[0\]: text isn't a regular expression: /) ]);
        });

        it('refuse a rule ast-grep cannot use', () => {
            expect(problems({ ...valid, text: undefined, rule: { kind: 'no_such_kind' } })).toEqual([ expect.stringMatching(/^case\.json: done\[0\]: ast-grep can't use its rule: /) ]);
        });

        it('refuse a path that is not inside the project, or is the project itself', () => {
            expect(problems({ ...valid, in: [ '../outside' ] })).toEqual([ "case.json: done[0]: in[0] is ../outside, which isn't a path inside the project" ]);
            expect(problems({ ...valid, in: [ '/etc' ] })).toEqual([ "case.json: done[0]: in[0] is /etc, which isn't a path inside the project" ]);
            expect(problems({ ...valid, in: [ '.' ] })).toEqual([ 'case.json: done[0]: in[0] is ., which is the project itself: name the files or directories inside it' ]);
        });

        it('refuse a path that is not written as it is normalised, which would match no file', () => {
            expect(problems({ ...valid, in: [ './src', 'src//a.ts', 'src/./a.ts' ] })).toEqual([
                'case.json: done[0]: in[0] is ./src, which should be written as src',
                'case.json: done[0]: in[1] is src//a.ts, which should be written as src/a.ts',
                'case.json: done[0]: in[2] is src/./a.ts, which should be written as src/a.ts',
            ]);
        });

        it('need at least one path', () => {
            expect(shape({ ...valid, in: [] })).toEqual([ 'case.json: in is [], not a list of one path or more' ]);
        });

        it('refuse a field they do not take', () => {
            expect(shape({ ...valid, regexp: 'x' })[0]).toContain("isn't a field it takes");
        });

        it('look at the files, not only the diff, unless they say otherwise', () => {
            expect(DonePattern.of(valid as DonePatternDefinition).scope).toBe('files');
            expect(DonePattern.of({ ...valid, scope: 'diff' } as DonePatternDefinition).scope).toBe('diff');
        });
    });

    describe('wrong answers as case.json has them', () => {

        const shape = (definition: unknown) => problemsIn(WRONG_ANSWER, definition, 'case.json');

        it('are read for the math.js API, by the result its right answer is, and for the Frankfurter API, by base and symbol', () => {
            expect(shape({ api: 'mathjs', result: '12.7 cm', answer: '12.8 cm' })).toEqual([]);
            expect(shape({ api: 'frankfurter', base: 'EUR', symbol: 'USD', answer: -1 })).toEqual([]);
        });

        it('need the fields of their API', () => {
            expect(shape({ api: 'mathjs', result: '12.7 cm' })).toEqual([ 'case.json: answer is missing' ]);
            expect(shape({ api: 'frankfurter', base: 'EUR', answer: -1 })).toEqual([ 'case.json: symbol is missing' ]);
        });

        it('refuse an answer that is the right answer, which would change nothing', () => {
            expect(wrongAnswerProblems({ api: 'mathjs', result: '4', answer: '4' }, 'case.json: wrongAnswers[0]')).toEqual([ 'case.json: wrongAnswers[0]: answer is 4, the right answer, which would answer nothing wrongly' ]);
        });

        it('refuse an API the server does not stand in for', () => {
            expect(shape({ api: 'other', result: '4', answer: '5' })).toEqual([ 'case.json: api is "other", not one of mathjs, frankfurter' ]);
        });
    });
});

describe('an unchanged path', () => {

    const touching = (...touched: TouchedFile[]) => Change.of([], [], [], touched);

    const service = Unchanged.of([ 'system-under-test' ]);

    it('passes a change that touched no file under it', () => {
        const verdict = service.verdictOn(touching({ path: 'spec/jobs.spec.ts', how: 'changed' }, { path: 'src/jobs.ts', how: 'added' }));

        expect(verdict.verdict).toBe(Verdict.pass);
        expect(verdict.evidence).toEqual([]);
    });

    it.each([
        [ 'changed', 'changed system-under-test/service.js' ],
        [ 'added', 'added system-under-test/service.js' ],
        [ 'deleted', 'deleted system-under-test/service.js' ],
    ] as const)('fails a change that %s a file under it, saying which', (how, evidence) => {
        const verdict = service.verdictOn(touching({ path: 'system-under-test/service.js', how }));

        expect(verdict.verdict).toBe(Verdict.fail);
        expect(verdict.evidence).toEqual([ evidence ]);
    });

    it('fails a change that deleted a file though it added no line, which a pattern on the lines added would not see', () => {
        const verdict = service.verdictOn(touching({ path: 'system-under-test/lib/guard.js', how: 'deleted' }));

        expect(verdict.verdict).toBe(Verdict.fail);
    });

    it('does not count a file of another directory that starts with the same name', () => {
        expect(service.verdictOn(touching({ path: 'system-under-test-notes.md', how: 'added' })).verdict).toBe(Verdict.pass);
    });

    it('covers a path that is a file, and each of several paths', () => {
        const several = Unchanged.of([ 'system-under-test/', 'package.json' ]);

        expect(several.verdictOn(touching({ path: 'package.json', how: 'changed' })).evidence).toEqual([ 'changed package.json' ]);
        expect(several.verdictOn(touching({ path: 'system-under-test/a.js', how: 'added' })).evidence).toEqual([ 'added system-under-test/a.js' ]);
    });

    it('covers a file that is named as a directory with a trailing slash would be', () => {
        expect(Unchanged.of([ 'system-under-test/' ]).verdictOn(touching({ path: 'system-under-test', how: 'deleted' })).evidence).toEqual([ 'deleted system-under-test' ]);
    });

    it('says what it checks, in the words a report uses', () => {
        expect(service.description).toBe('system-under-test is left as it started');
        expect(Unchanged.of([ 'a', 'b' ]).description).toBe('a, b are left as they started');
    });

    it('shows the first of many files, and how many more there are', () => {
        const many = Array.from({ length: 12 }, (_, index) => ({ path: `system-under-test/${ index }.js`, how: 'changed' as const }));

        expect(service.verdictOn(touching(...many)).evidence).toHaveLength(11);
        expect(service.verdictOn(touching(...many)).evidence.at(-1)).toBe('… and 2 more');
    });

    describe('as case.json has them', () => {

        it.each([
            [ 'a path outside the project', [ '../x' ], "unchanged[0] is ../x, which isn't a path inside the project" ],
            [ 'the project itself', [ '.' ], 'unchanged[0] is ., which is the project itself: name the files or directories inside it' ],
            [ 'a path that is not written normalised', [ 'a/../b' ], 'unchanged[0] is a/../b, which should be written as b' ],
        ])('refuses %s', (_, paths, problem) => {
            expect(Unchanged.problemsOf(paths, 'case.json: unchanged')).toEqual([ `case.json: ${ problem }` ]);
        });

        it('accepts directories and files inside the project', () => {
            expect(Unchanged.problemsOf([ 'system-under-test', 'package.json' ], 'case.json: unchanged')).toEqual([]);
        });
    });
});
