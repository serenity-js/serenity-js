import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CaseProjects, CaseReferenceChecks, type CheckCommand, ReferenceResults } from '../src/case-references.ts';
import { run } from '../src/child-processes.ts';
import { checkReferences, type CheckReferencesArguments } from '../src/commands/check-references.ts';
import { nodeFilesystem } from '../src/filesystem.ts';
import { filesIn, gitDirectoryDiff } from '../src/rules.ts';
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

    it('go in <out>/check-references/', () => {
        expect(results.directory).toBe(join('/out', 'check-references'));
    });

    it('keep the lockfile a resume installs next to the cases, not among them', () => {
        expect(results.savedLockfile).toBe(join('/out', 'check-references', 'package-lock.json'));
    });

    it("keep each case's logs in cases/<case>/, so that no case's name clashes with the lockfile", () => {
        expect(results.referenceLogs('package-lock.json')).toBe(join('/out', 'check-references', 'cases', 'package-lock.json'));
        expect(results.referenceLogs('greet-a-visitor')).toBe(join('/out', 'check-references', 'cases', 'greet-a-visitor'));
    });

    it("keep the local API server's log with the case's logs", () => {
        expect(results.referenceServerLog('greet-a-visitor')).toBe(join('/out', 'check-references', 'cases', 'greet-a-visitor', 'server.jsonl'));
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
    const checksWith = (command: CheckCommand) => new CaseReferenceChecks({
        projects: new CaseProjects({ filesystem, paths: new WorkingCopyPaths(filesystem) }),
        filesystem,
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
        return checksWith(command).check(found, read.projects.get(found.definition.project)!, templateProject, urls);
    };
    const directory = (name = 'greet-a-visitor') => join(work, 'references', name);
    const logOf = (name: string) => join(results, 'cases', 'greet-a-visitor', name);

    beforeEach(() => {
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

        it("a project's directory that's the working copy itself", async () => {
            symlinkSync('.', join(templateProject, 'visitors'));

            await refused(`${ PROJECT_JSON }: directories.VISITORS_DIR is visitors, which leads to the working copy itself`);
        });

        it('a link that leads nowhere, which a write would create the target of', async () => {
            symlinkSync(join(root, 'nowhere', 'visitors'), join(templateProject, 'visitors'));

            await refused(`${ PROJECT_JSON }: directories.VISITORS_DIR is visitors, which is a link to ${ join(root, 'nowhere', 'visitors') }, which doesn't exist`);
        });

        it("a replacement's file", async () => {
            rmSync(join(templateProject, 'package.json'));
            symlinkSync(join(outside, 'package.json'), join(templateProject, 'package.json'));

            await refused(`${ PROJECT_JSON }: replacements[0].file is package.json, which leads outside the working copy, to ${ realpathSync(join(outside, 'package.json')) }`);
        });

        it("a file of the project's fixture, which would be copied", async () => {
            symlinkSync(join(outside, 'src'), join(templateProject, 'src'));

            await refused(`projects/greeter/fixture/src/visitors.ts leads outside the working copy, to ${ join(realpathSync(join(outside, 'src')), 'visitors.ts') }`);
        });

        it("a file of the case's reference, which would be written", async () => {
            mkdirSync(join(outside, 'spec'));
            symlinkSync(join(outside, 'spec'), join(templateProject, 'spec'));

            await refused(`cases/greet-a-visitor/expected/spec/greeting.spec.ts leads outside the working copy, to ${ join(realpathSync(join(outside, 'spec')), 'greeting.spec.ts') }`);
        });

        it('the working copy itself, replaced with a link by an npm test between the two checks', async () => {
            let swapped = false;

            const check = await checkOf((command, _args, { cwd, logFile }) => {
                if (command === 'npm' && ! swapped) {
                    swapped = true;
                    renameSync(cwd, `${ cwd }.moved`);
                    symlinkSync(outside, cwd);
                }
                writeFileSync(logFile, '');
                return { exitCode: 0, log: '' };
            });

            expect(check.ok).toBe(false);
            expect(String(check)).toContain('greet-a-visitor: FAILED:');
            expect(String(check)).toContain('leads outside the working copy');
            expect(existsSync(join(outside, 'spec', 'greeting.spec.ts'))).toBe(false);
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
