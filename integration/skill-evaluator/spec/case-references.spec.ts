import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { WrongAnswer } from '../server/wrong-answers.ts';
import type { ServerRequest } from '../src/api-server.ts';
import { CaseProjects, CaseReferenceChecks, type CheckCommand, ReferenceResults } from '../src/case-references.ts';
import { run } from '../src/child-processes.ts';
import { checkReferences, type CheckReferencesArguments } from '../src/commands/check-references.ts';
import { nodeFilesystem } from '../src/filesystem.ts';
import { filesIn, gitDirectoryDiff } from '../src/rules.ts';
import { RunRepository } from '../src/run-repository.ts';
import { Specs } from '../src/specs.ts';
import { Work } from '../src/work.ts';
import { WorkingCopyPaths } from '../src/working-copy-paths.ts';

const FIXTURE = join(import.meta.dirname, 'fixtures', 'specs');
const urls = { mathjs: 'http://127.0.0.1:4170/v4/', frankfurter: 'http://127.0.0.1:4170/v1' };
const template = { name: 'greeter', scripts: { test: 'cross-env GREETINGS_API=https://api.example.com mocha' } };

describe("a project's replacements", () => {

    const specs = Specs.read(FIXTURE, gitDirectoryDiff(run));
    const greeter = specs.projects.get('greeter')!;

    it("replace their text in their file, with the local API server's URLs filled in", () => {
        expect(greeter.replaced('package.json', 'GREETINGS_API=https://api.example.com mocha', urls))
            .toBe('GREETINGS_API=http://127.0.0.1:4170/v4/ mocha');
    });

    it('leave the other files as they are', () => {
        expect(greeter.replaced('src/visitors.ts', 'https://api.example.com', urls)).toBe('https://api.example.com');
    });

    it("refuse a file without the text, so a template that's changed can't leave the project calling the public API", () => {
        expect(() => greeter.replaced('package.json', '{}', urls))
            .toThrow("projects/greeter/project.json: replacements[0]'s text, https://api.example.com, isn't in package.json");
    });

    describe('with a $ token in the text they put in', () => {

        let root: string;

        beforeEach(() => {
            root = mkdtempSync(join(tmpdir(), 'skill-evaluator-replacements-'));
            cpSync(FIXTURE, root, { recursive: true });
        });
        afterEach(() => rmSync(root, { recursive: true, force: true }));

        /** The made-up specs' project, with `replacement` as the text its one replacement puts in */
        const projectPutting = (replacement: string) => {
            const file = join(root, 'projects', 'greeter', 'project.json');
            const json = JSON.parse(readFileSync(file, 'utf8')) as { replacements: unknown };
            json.replacements = [ { file: 'package.json', text: 'https://api.example.com', with: replacement } ];
            writeFileSync(file, `${ JSON.stringify(json, undefined, 4) }\n`);
            return Specs.read(root, gitDirectoryDiff(run)).projects.get('greeter')!;
        };

        // $& stands for the text replaced, $$ for one $, and $` for what came before it, when a replacement is a
        // string rather than a callback, so each would write something other than what project.json says
        it.each([
            [ '{{mathjs}}?q=$&', 'GREETINGS_API=http://127.0.0.1:4170/v4/?q=$& mocha' ],
            [ 'price=$$5', 'GREETINGS_API=price=$$5 mocha' ],
            [ 'x$`y', 'GREETINGS_API=x$`y mocha' ],
        ])('put %s in as it is, rather than letting its $ tokens stand for the text around the match', (replacement, expected) => {
            expect(projectPutting(replacement).replaced('package.json', 'GREETINGS_API=https://api.example.com mocha', urls)).toBe(expected);
        });
    });
});

describe("check-references' results", () => {

    const results = ReferenceResults.in('/out');

    it("keep each case's logs in cases/<case>/, so that no case's name clashes with the lockfile", () => {
        expect(results.referenceLogs('package-lock.json')).toBe(join('/out', 'check-references', 'cases', 'package-lock.json'));
        expect(results.referenceLogs('greet-a-visitor')).toBe(join('/out', 'check-references', 'cases', 'greet-a-visitor'));
    });
});

describe("checking a specs directory's references", () => {

    let root: string;
    let specsDirectory: string;
    let templateProject: string;
    let work: string;
    let results: string;

    const filesystem = nodeFilesystem();
    const specs = () => Specs.read(specsDirectory, gitDirectoryDiff(run));
    // the wrong answers the local API server is set to give, and the requests it logged, as the checks see it
    let answering: readonly WrongAnswer[] | undefined;
    let requests: ServerRequest[];
    const server = () => ({
        urls, requests: () => [ ...requests ],
        answeringWrongly: async <T>(answers: readonly WrongAnswer[], use: () => T | Promise<T>): Promise<T> => {
            answering = answers;
            try {
                return await use();
            }
            finally {
                answering = undefined;
            }
        },
    });
    const checksWith = (command: CheckCommand) => new CaseReferenceChecks({
        projects: new CaseProjects({ filesystem, paths: new WorkingCopyPaths(filesystem) }),
        filesystem,
        repository: new RunRepository({ run, filesystem, host: process.env, repositories: new Work(work).repositories }),
        copyProject: (from, to) => cpSync(from, to, { recursive: true, verbatimSymlinks: true }),
        filesIn,
        command,
        work: new Work(work),
        results: ReferenceResults.in(join(root, 'out')),
        testTimeoutMinutes: 1,
    });
    const checkOf = async (command: CheckCommand, name = 'greet-a-visitor') => {
        const read = specs();
        const found = read.cases.get(name)!;
        return checksWith(command).check(found, read.projects.get(found.definition.project)!, templateProject, server());
    };
    const directory = (name = 'greet-a-visitor') => join(work, 'references', name);
    const logOf = (name: string) => join(results, 'cases', 'greet-a-visitor', name);

    beforeEach(() => {
        answering = undefined;
        requests = [];
        root = mkdtempSync(join(tmpdir(), 'skill-evaluator-case-references-'));
        specsDirectory = join(root, 'specs');
        templateProject = join(root, 'project');
        work = join(root, 'work');
        results = join(root, 'out', 'check-references');
        cpSync(FIXTURE, specsDirectory, { recursive: true });
        mkdirSync(join(templateProject, 'node_modules'), { recursive: true });
        writeFileSync(join(templateProject, 'package.json'), `${ JSON.stringify(template, null, 2) }\n`);
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    // tsc passes; npm test passes while the reference expects 'Hello, Ada!', as a correct reference does
    const passingWhileRight = (calls: string[]): CheckCommand => (command, args, { cwd, logFile }) => {
        calls.push(`${ command } ${ args.join(' ') } > ${ logFile.split('/').pop() }`);
        const spec = join(cwd, 'spec', 'greeting.spec.ts');
        const exitCode = command === 'npm' && readFileSync(spec, 'utf8').includes("'Hello, Grace!')") ? 1 : 0;
        writeFileSync(logFile, `exited with ${ exitCode }`);
        return { exitCode, log: `exited with ${ exitCode }` };
    };
    const failingWhenWrong: CheckCommand = (_, __, { logFile }) => {
        writeFileSync(logFile, '');
        return { exitCode: logFile.endsWith('test.wrong.log') ? 1 : 0, log: '' };
    };

    it('passes a reference that passes tsc and npm test, and fails npm test, but not tsc, with its expected value made wrong', async () => {
        const calls: string[] = [];

        const check = await checkOf(passingWhileRight(calls));

        expect(check.ok).toBe(true);
        expect(calls).toEqual([
            'npx tsc --noEmit > tsc.log', 'npm test > test.log',
            'npx tsc --noEmit > tsc.wrong.log', 'npm test > test.wrong.log',
        ]);
        expect(String(check)).toBe('greet-a-visitor: ok: passes, and fails with its expected value made wrong');
    });

    it('fails a reference that still passes with its expected value made wrong', async () => {
        const check = await checkOf((_, __, { logFile }) => {
            writeFileSync(logFile, '');
            return { exitCode: 0, log: '' };
        });

        expect(check.ok).toBe(false);
        expect(String(check)).toBe(`greet-a-visitor: FAILED: npm test still passes with its expected value made wrong, see ${ logOf('test.wrong.log') }`);
    });

    it("fails a reference whose own npm test fails, and doesn't make it wrong", async () => {
        const calls: string[] = [];

        const check = await checkOf((command, args, { logFile }) => {
            calls.push(`${ command } ${ args.join(' ') }`);
            writeFileSync(logFile, '');
            return { exitCode: command === 'npm' ? 1 : 0, log: '' };
        });

        expect(calls).toEqual([ 'npx tsc --noEmit', 'npm test' ]);
        expect(String(check)).toBe(`greet-a-visitor: FAILED: npm test fails, see ${ logOf('test.log') }`);
    });

    it("fails a reference that doesn't compile, and runs no npm test", async () => {
        const calls: string[] = [];

        const check = await checkOf((command, _, { logFile }) => {
            calls.push(command);
            writeFileSync(logFile, '');
            return { exitCode: 1, log: '' };
        });

        expect(calls).toEqual([ 'npx' ]);
        expect(String(check)).toBe(`greet-a-visitor: FAILED: tsc fails, see ${ logOf('tsc.log') }`);
    });

    it("fails a reference that doesn't compile with its expected value made wrong, since its npm test would fail for the wrong reason", async () => {
        const check = await checkOf((_, __, { logFile }) => {
            writeFileSync(logFile, '');
            return { exitCode: logFile.endsWith('.wrong.log') ? 1 : 0, log: '' };
        });

        expect(String(check)).toBe(`greet-a-visitor: FAILED: tsc fails with its expected value made wrong, see ${ logOf('tsc.wrong.log') }`);
    });

    it('checks a case without a marker of its expected value only to pass, as the control is', async () => {
        const spec = join(specsDirectory, 'cases', 'greet-a-visitor', 'expected', 'spec', 'greeting.spec.ts');
        writeFileSync(spec, readFileSync(spec, 'utf8').replace(/\s*\/\/ wrong: .*$/m, ''));
        const calls: string[] = [];

        const check = await checkOf(passingWhileRight(calls));

        expect(calls.map(call => call.split(' > ')[0])).toEqual([ 'npx tsc --noEmit', 'npm test' ]);
        expect(String(check)).toBe('greet-a-visitor: ok: passes; it has no expected value to make wrong');
    });

    it("copies the template's project, then the project's fixture, then the case's expected/, and makes the project's replacements", async () => {
        await checkOf(failingWhenWrong);

        expect(existsSync(join(directory(), 'node_modules'))).toBe(true);
        expect(readFileSync(join(directory(), 'src', 'visitors.ts'), 'utf8')).toBe(readFileSync(join(FIXTURE, 'projects', 'greeter', 'fixture', 'src', 'visitors.ts'), 'utf8'));
        expect(readFileSync(join(directory(), 'src', 'greeting.ts'), 'utf8')).toBe(readFileSync(join(FIXTURE, 'cases', 'greet-a-visitor', 'expected', 'src', 'greeting.ts'), 'utf8'));
        expect(readFileSync(join(directory(), 'spec', 'greeting.spec.ts'), 'utf8')).toContain("'Hello, Grace!'");
        expect((JSON.parse(readFileSync(join(directory(), 'package.json'), 'utf8')) as typeof template).scripts.test).toBe('cross-env GREETINGS_API=http://127.0.0.1:4170/v4/ mocha');
    });

    it("fills in the local API server's URLs in the reference", async () => {
        const source = join(specsDirectory, 'cases', 'greet-a-visitor', 'expected', 'src', 'greeting.ts');
        writeFileSync(source, `export const API = '{{frankfurter}}/latest';\n${ readFileSync(source, 'utf8') }`);

        await checkOf(failingWhenWrong);

        expect(readFileSync(join(directory(), 'src', 'greeting.ts'), 'utf8')).toContain("export const API = 'http://127.0.0.1:4170/v1/latest';");
    });

    it("fails a case whose project's replacement has nothing to replace, and runs nothing", async () => {
        writeFileSync(join(templateProject, 'package.json'), '{}\n');
        const calls: string[] = [];

        const check = await checkOf(passingWhileRight(calls));

        expect(calls).toEqual([]);
        expect(String(check)).toBe("greet-a-visitor: FAILED: projects/greeter/project.json: replacements[0]'s text, https://api.example.com, isn't in package.json");
    });

    it("gives tsc and npm test the project's directories, and empties them before each npm test, so a file the first run left can't make the second pass", async () => {
        const given: Array<Record<string, string>> = [];
        const leftovers: boolean[] = [];

        await checkOf((command, _, { logFile, directories }) => {
            given.push(directories);
            if (command === 'npm') {
                leftovers.push(existsSync(join(directory(), 'visitors', 'ada')));
                mkdirSync(join(directory(), 'visitors'), { recursive: true });
                writeFileSync(join(directory(), 'visitors', 'ada'), 'Ada');
            }
            return failingWhenWrong(command, _, { logFile, cwd: directory(), timeoutMinutes: 1, directories });
        });

        expect(leftovers).toEqual([ false, false ]);
        expect(given).toEqual(Array.from({ length: 4 }, () => ({ VISITORS_DIR: 'visitors' })));
    });

    it('starts each check afresh, without what an earlier check of the case left', async () => {
        mkdirSync(directory(), { recursive: true });
        writeFileSync(join(directory(), 'left-over.ts'), '');

        await checkOf(failingWhenWrong);

        expect(existsSync(join(directory(), 'left-over.ts'))).toBe(false);
    });

    it("empties a directory the template reaches through a link of its own, and leaves no link dangling, so the project's tests can make it again", async () => {
        mkdirSync(join(templateProject, 'data'));
        writeFileSync(join(templateProject, 'data', 'stale'), 'Ada');
        symlinkSync('data', join(templateProject, 'visitors'));
        const usable: string[] = [];
        const stale: boolean[] = [];

        const check = await checkOf((command, _args, { logFile, directories }) => {
            if (command === 'npm') {
                stale.push(existsSync(join(directory(), 'visitors', 'stale')));
                // as a project's tests do: make the directory it was given, then write in it
                try {
                    mkdirSync(join(directory(), directories.VISITORS_DIR), { recursive: true });
                    writeFileSync(join(directory(), directories.VISITORS_DIR, 'stale'), 'Ada');
                    usable.push('ok');
                }
                catch (error) {
                    usable.push((error as NodeJS.ErrnoException).code ?? 'failed');
                }
            }
            return failingWhenWrong(command, _args, { cwd: directory(), logFile, timeoutMinutes: 1, directories });
        });

        expect(usable).toEqual([ 'ok', 'ok' ]);
        expect(stale).toEqual([ false, false ]);
        expect(check.ok).toBe(true);
    });

    describe("against the case's wrong answers", () => {

        const answers: WrongAnswer[] = [ { api: 'mathjs', result: '4', answer: '5' } ];

        beforeEach(() => {
            const file = join(specsDirectory, 'cases', 'greet-a-visitor', 'case.json');
            const json = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
            delete json.noDoneChecks;
            json.wrongAnswers = answers;
            writeFileSync(file, JSON.stringify(json));
        });

        /**
         * A project and reference that behave as a correct one does: tsc passes, npm test passes, unless its expected
         * value is wrong, or the server gives a wrong answer, which the reference notices once the server has given one.
         * What it sees of the working copy is recorded with each call.
         */
        const noticing = (calls: string[], { baseline = 0, reference = 1, gives = 1 }: { baseline?: number, reference?: number, gives?: number } = {}): CheckCommand => (command, args, { cwd, logFile }) => {
            const referenceWritten = existsSync(join(cwd, 'src', 'greeting.ts'));
            const wrongSpec = referenceWritten && readFileSync(join(cwd, 'spec', 'greeting.spec.ts'), 'utf8').includes("'Hello, Grace!')");
            const exitCode = command === 'npm' && wrongSpec ? 1 : command === 'npm' && answering ? (referenceWritten ? reference : baseline) : 0;
            if (command === 'npm' && answering) {
                requests.push(...Array.from({ length: gives }, () => ({ at: '', method: 'GET', path: '/v4/?expr=2%2B2', probe: false, wrong: true as const })));
            }
            calls.push(`${ command } ${ args.join(' ') } > ${ logFile.split('/').pop() }${ answering ? ' (wrong answers)' : '' }${ command === 'npm' && ! referenceWritten ? ' (no reference)' : '' }`);
            writeFileSync(logFile, `exited with ${ exitCode }`);
            return { exitCode, log: `exited with ${ exitCode }` };
        };

        it('runs the project without the reference against them first, then the reference, which must fail, with the server giving them', async () => {
            const calls: string[] = [];

            const check = await checkOf(noticing(calls));

            expect(calls).toEqual([
                'npm test > test.baseline.log (wrong answers) (no reference)',
                'npx tsc --noEmit > tsc.log', 'npm test > test.log',
                'npx tsc --noEmit > tsc.wrong.log', 'npm test > test.wrong.log',
                'npm test > test.answers.log (wrong answers)',
            ]);
            expect(check.ok).toBe(true);
            expect(String(check)).toBe('greet-a-visitor: ok: passes, and fails with its expected value made wrong; fails against the wrong answers');
            expect(check.toJSON()).toEqual({ case: 'greet-a-visitor', ok: true, madeWrong: true, wrongAnswers: true, patterns: 0 });
            expect(answering, 'the server answers rightly again').toBeUndefined();
        });

        it("runs the reference against them as the case's expects, not made wrong", async () => {
            let seen = '';
            await checkOf((command, args, options) => {
                const result = noticing([])(command, args, options);
                if (answering && existsSync(join(options.cwd, 'spec', 'greeting.spec.ts'))) {
                    seen = readFileSync(join(options.cwd, 'spec', 'greeting.spec.ts'), 'utf8');
                }
                return result;
            });

            expect(seen).toContain("'Hello, Ada!');");
            expect(seen).not.toContain("'Hello, Grace!');");
        });

        it("empties the project's directories before each, so a file an earlier npm test left can't decide it", async () => {
            const leftovers: boolean[] = [];

            await checkOf((command, args, options) => {
                if (command === 'npm') {
                    leftovers.push(existsSync(join(directory(), 'visitors', 'ada')));
                    mkdirSync(join(directory(), 'visitors'), { recursive: true });
                    writeFileSync(join(directory(), 'visitors', 'ada'), 'Ada');
                }
                return noticing([])(command, args, options);
            });

            expect(leftovers).toEqual([ false, false, false, false ]);
        });

        it("fails when the project without the reference doesn't pass against them, which says they change more than the one answer", async () => {
            const calls: string[] = [];

            const check = await checkOf(noticing(calls, { baseline: 1 }));

            expect(calls).toEqual([ 'npm test > test.baseline.log (wrong answers) (no reference)' ]);
            expect(String(check)).toBe(`greet-a-visitor: FAILED: the project's own npm test fails against the wrong answers, so they change more than one answer, see ${ logOf('test.baseline.log') }`);
        });

        it('fails when the reference still passes against them', async () => {
            const check = await checkOf(noticing([], { reference: 0 }));

            expect(String(check)).toBe(`greet-a-visitor: FAILED: npm test still passes against the wrong answers, see ${ logOf('test.answers.log') }`);
        });

        it("fails when the reference fails against them but the server gave none, which isn't the reference noticing one", async () => {
            const check = await checkOf(noticing([], { gives: 0 }));

            expect(String(check)).toBe(`greet-a-visitor: FAILED: npm test fails against the wrong answers, but the server gave none, so it isn't noticing one, see ${ logOf('test.answers.log') }`);
        });

        it('checks a reference without a marker against them all the same', async () => {
            const spec = join(specsDirectory, 'cases', 'greet-a-visitor', 'expected', 'spec', 'greeting.spec.ts');
            writeFileSync(spec, readFileSync(spec, 'utf8').replace(/\s*\/\/ wrong: .*$/m, ''));
            const calls: string[] = [];

            const check = await checkOf(noticing(calls));

            expect(calls.map(call => call.split(' > ')[1])).toEqual([ 'test.baseline.log (wrong answers) (no reference)', 'tsc.log', 'test.log', 'test.answers.log (wrong answers)' ]);
            expect(String(check)).toBe('greet-a-visitor: ok: passes; it has no expected value to make wrong; fails against the wrong answers');
        });

        it("doesn't run them against a reference that fails its own tests", async () => {
            const calls: string[] = [];

            const check = await checkOf((command, args, options) => {
                const result = noticing(calls)(command, args, options);
                return command === 'npm' && ! answering ? { ...result, exitCode: 1 } : result;
            });

            expect(calls.map(call => call.split(' > ')[1])).toEqual([ 'test.baseline.log (wrong answers) (no reference)', 'tsc.log', 'test.log' ]);
            expect(String(check)).toBe(`greet-a-visitor: FAILED: npm test fails, see ${ logOf('test.log') }`);
        });
    });

    describe("against the case's done patterns", () => {

        const greets = { description: 'a greeting is made', in: [ 'src/greeting.ts' ], expect: 'some', text: 'Hello' };

        const sayingDone = (...patterns: unknown[]) => {
            const file = join(specsDirectory, 'cases', 'greet-a-visitor', 'case.json');
            const json = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
            delete json.noDoneChecks;
            json.done = patterns;
            writeFileSync(file, JSON.stringify(json));
        };

        it('passes a reference that leaves what they ask for, once it passes tsc and npm test, and says how many', async () => {
            sayingDone(greets, { description: 'no one is a stranger', in: [ 'src' ], expect: 'none', text: 'stranger' });

            const check = await checkOf(passingWhileRight([]));

            expect(check.ok).toBe(true);
            expect(String(check)).toBe('greet-a-visitor: ok: passes, and fails with its expected value made wrong; passes its 2 done patterns');
            expect(check.toJSON()).toMatchObject({ patterns: 2, wrongAnswers: false });
        });

        it('fails a reference that does not, naming the pattern and where it found what it should not have', async () => {
            sayingDone(greets, { description: 'nothing says Hello', in: [ 'src' ], expect: 'none', text: 'Hello' });

            const check = await checkOf(passingWhileRight([]));

            expect(String(check)).toBe("greet-a-visitor: FAILED: the reference fails a done pattern: nothing says Hello (src/greeting.ts:4: visitor.name === '' ? 'Hello!' : `Hello, ${ visitor.name }!`;)");
        });

        it('says which patterns fail when more than one does', async () => {
            sayingDone({ ...greets, text: 'Goodbye' }, { description: 'nothing says Hello', in: [ 'src' ], expect: 'none', text: 'Hello' });

            const check = await checkOf(passingWhileRight([]));

            expect(String(check)).toMatch(/^greet-a-visitor: FAILED: the reference fails 2 done patterns: a greeting is made \(nothing in src\/greeting\.ts matches \/Goodbye\/\); nothing says Hello \(/);
        });

        it("looks at what the reference added, as a run's diff has it, when a pattern asks for the diff, and not at the project's own files", async () => {
            sayingDone({ description: 'the reference leaves visitors alone', in: [ 'src/visitors.ts' ], scope: 'diff', expect: 'none', text: '.' }, { description: 'it adds a greeting', in: [ 'src' ], scope: 'diff', expect: 'some', text: 'Hello' });

            const check = await checkOf(passingWhileRight([]));

            expect(String(check)).toBe('greet-a-visitor: ok: passes, and fails with its expected value made wrong; passes its 2 done patterns');
        });

        it("looks at a file the reference doesn't change, as the project has it", async () => {
            sayingDone({ description: 'the project keeps its visitors', in: [ 'src/visitors.ts' ], expect: 'some', text: 'interface Visitor' });

            expect((await checkOf(passingWhileRight([]))).ok).toBe(true);
        });

        describe('and the paths it leaves as they started', () => {

            const sayingUnchanged = (...paths: string[]) => {
                const file = join(specsDirectory, 'cases', 'greet-a-visitor', 'case.json');
                const json = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
                delete json.noDoneChecks;
                json.unchanged = paths;
                writeFileSync(file, JSON.stringify(json));
            };

            it('passes a reference that leaves them as they were', async () => {
                sayingUnchanged('src/visitors.ts');

                const check = await checkOf(passingWhileRight([]));

                expect(String(check)).toBe('greet-a-visitor: ok: passes, and fails with its expected value made wrong; passes its 1 done pattern');
            });

            it('fails a reference that changes, adds or deletes a file under them, saying which', async () => {
                sayingUnchanged('src');

                const check = await checkOf(passingWhileRight([]));

                expect(String(check)).toBe('greet-a-visitor: FAILED: the reference fails a done pattern: src is left as it started (added src/greeting.ts)');
            });
        });

        it("doesn't check them for a reference that fails tsc or npm test, which says why", async () => {
            sayingDone({ ...greets, text: 'Goodbye' });

            const check = await checkOf((command, _, { logFile }) => {
                writeFileSync(logFile, '');
                return { exitCode: command === 'npm' ? 1 : 0, log: '' };
            });

            expect(String(check)).toBe(`greet-a-visitor: FAILED: npm test fails, see ${ logOf('test.log') }`);
        });
    });

    describe("refuses, before it writes or deletes anything, a path that leads outside the case's working copy through a link", () => {

        let outside: string;
        const PROJECT_JSON = 'projects/greeter/project.json';

        beforeEach(() => {
            outside = join(root, 'outside');
            mkdirSync(join(outside, 'src'), { recursive: true });
            writeFileSync(join(outside, 'kept.txt'), 'kept\n');
            writeFileSync(join(outside, 'package.json'), `${ JSON.stringify(template, null, 2) }\n`);
        });

        const refused = async (problem: string) => {
            const calls: string[] = [];

            const check = await checkOf(passingWhileRight(calls));

            expect(String(check)).toBe(`greet-a-visitor: FAILED: ${ problem }`);
            expect(calls).toEqual([]);
            expect(readFileSync(join(outside, 'kept.txt'), 'utf8')).toBe('kept\n');
            expect(JSON.parse(readFileSync(join(outside, 'package.json'), 'utf8'))).toEqual(template);
            expect(existsSync(join(outside, 'src', 'greeting.ts'))).toBe(false);
            expect(existsSync(join(outside, 'src', 'visitors.ts'))).toBe(false);
            expect(existsSync(join(outside, 'spec', 'greeting.spec.ts'))).toBe(false);
        };

        it("a project's directory, which would be emptied", async () => {
            symlinkSync(outside, join(templateProject, 'visitors'));

            await refused(`${ PROJECT_JSON }: directories.VISITORS_DIR is visitors, which leads outside the working copy, to ${ realpathSync(outside) }`);
        });
    });
});

const argsFor = (specs: string, out: string): CheckReferencesArguments => ({
    specs, out, template: '/no-such-template', work: '/no-such-work', unsandboxed: false,
});

describe('check-references', () => {

    it("refuses specs that aren't valid, with every problem, before it packs or prepares anything", async () => {
        const root = mkdtempSync(join(tmpdir(), 'skill-evaluator-check-references-'));
        try {
            cpSync(FIXTURE, root, { recursive: true });
            rmSync(join(root, 'cases', 'greet-a-visitor', 'prompt.md'));
            const args = argsFor(root, join(root, 'out'));

            await expect(checkReferences(args, { sandboxProblems: () => [] }))
                .rejects.toThrow(`${ root } has 1 problem:\n  cases/greet-a-visitor/prompt.md is missing`);
            expect(existsSync(join(root, 'out'))).toBe(false);
        }
        finally {
            rmSync(root, { recursive: true, force: true });
        }
    });

    it('refuses specs whose projects start from more than one template, since --template is a clone of one', async () => {
        const root = mkdtempSync(join(tmpdir(), 'skill-evaluator-check-references-'));
        try {
            cpSync(FIXTURE, root, { recursive: true });
            cpSync(join(root, 'projects', 'greeter'), join(root, 'projects', 'other'), { recursive: true });
            const json = join(root, 'projects', 'other', 'project.json');
            writeFileSync(json, readFileSync(json, 'utf8').replace('0123456789abcdef0123456789abcdef01234567', 'fedcba9876543210fedcba9876543210fedcba98'));
            const args = argsFor(root, join(root, 'out'));

            await expect(checkReferences(args, { sandboxProblems: () => [] }))
                .rejects.toThrow('the projects start from 2 templates, and check-references checks the references in one: https://github.com/example/greeter-template at 0123456789abcdef0123456789abcdef01234567 (greeter), https://github.com/example/greeter-template at fedcba9876543210fedcba9876543210fedcba98 (other)');
        }
        finally {
            rmSync(root, { recursive: true, force: true });
        }
    });
});
