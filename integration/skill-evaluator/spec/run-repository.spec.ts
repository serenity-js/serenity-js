import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { run } from '../src/child-processes.ts';
import { nodeFilesystem } from '../src/filesystem.ts';
import { exclusionsOf, RunRepository } from '../src/run-repository.ts';

describe("a run's repository", () => {

    let root: string;
    let directory: string;
    let repositories: string;
    // the host's environment, with a credential the harness's git must not pass on to anything it runs
    const host = { ...process.env, GH_TOKEN: 'gho_secret' };
    const repository = () => new RunRepository({ run, filesystem: nodeFilesystem(), host, repositories });
    const write = (path: string, content: string) => {
        mkdirSync(join(directory, path, '..'), { recursive: true });
        writeFileSync(join(directory, path), content);
    };
    // the agent's own git, in the working copy, with none of the user's configuration either
    const agentGit = (...args: string[]) => execFileSync('git', [ '-c', 'user.name=agent', '-c', 'user.email=agent@localhost', '-c', 'commit.gpgsign=false', ...args ], {
        cwd: directory, stdio: 'ignore', env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' },
    });

    beforeEach(() => {
        root = mkdtempSync(join(tmpdir(), 'skill-evaluator-run-repository-'));
        directory = join(root, 'run');
        repositories = join(root, 'repositories');
        mkdirSync(directory);
        write('package.json', '{}\n');
        write('src/greeting.ts', 'export const greeting = "Hello";\n');
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    it("starts at a commit of the working copy as it is, before the agent's run", () => {
        const start = repository().start(directory, []);

        expect(start.commit).toMatch(/^[\da-f]{40}$/);
        expect(repository().diffSince(directory, start)).toBe('');
        expect(start.exclusions).toEqual([]);
    });

    it('diffs what the agent added and changed since then', () => {
        const start = repository().start(directory, []);
        write('src/greeting.ts', 'export const greeting = "Hi";\n');
        write('src/visitor.ts', 'export const visitor = "Ada";\n');

        const diff = repository().diffSince(directory, start);

        expect(diff).toContain('-export const greeting = "Hello";\n+export const greeting = "Hi";');
        expect(diff).toContain('+++ b/src/visitor.ts');
    });

    it("diffs a file the agent moved as one it deleted and one it added, every line of it, as the rules' examples are diffed", () => {
        write('src/greeting.ts', Array.from({ length: 20 }, (_, line) => `export const greeting${ line } = "Hello";\n`).join(''));
        const start = repository().start(directory, []);
        renameSync(join(directory, 'src', 'greeting.ts'), join(directory, 'src', 'greetings.ts'));

        const diff = repository().diffSince(directory, start);

        expect(diff).not.toContain('rename from');
        expect(repository().changeSince(directory, start, diff).files.map(({ path, addedLines }) => `${ path } ${ addedLines.size }`)).toEqual([ 'src/greetings.ts 20' ]);
    });

    it('diffs what the agent committed itself too, since it diffs against the commit the run started from, not HEAD', () => {
        const start = repository().start(directory, []);
        write('src/visitor.ts', 'export const visitor = "Ada";\n');
        agentGit('add', '--all');
        agentGit('commit', '--quiet', '--message', 'the agent commits its work');

        expect(repository().diffSince(directory, start)).toContain('+++ b/src/visitor.ts');
    });

    it('leaves out what it excludes, at the start and after the run, and diffs nothing else of it', () => {
        write('node_modules/x/index.js', 'module.exports = 1;\n');
        const start = repository().start(directory, exclusionsOf({ ignored: [ 'reports/' ], directories: { JOBS_DIR: 'jobs' } }));
        write('node_modules/x/index.js', 'module.exports = 2;\n');
        write('reports/index.html', '<html></html>\n');
        write('jobs/1.json', '{}\n');

        expect(repository().diffSince(directory, start)).toBe('');
    });

    it('leaves out a directory a project names only at the top of the working copy, however the project names it', () => {
        const start = repository().start(directory, exclusionsOf({ ignored: [ './reports' ], directories: { JOBS_DIR: 'data/../jobs' } }));
        write('src/jobs/keep.ts', 'export const keep = 1;\n');
        write('reports/index.html', '<html></html>\n');
        write('jobs/1.json', '{}\n');

        const diff = repository().diffSince(directory, start);

        expect(diff).toContain('+++ b/src/jobs/keep.ts');
        expect(diff).not.toContain('reports/index.html');
        expect(diff).not.toContain('jobs/1.json');
    });

    it("gives the agent a repository of its own in the working copy, at the run's start, as a user's project has, which isn't the harness's", () => {
        const start = repository().start(directory, exclusionsOf({}));
        write('node_modules/x/index.js', 'module.exports = 1;\n');

        expect(execFileSync('git', [ 'log', '--format=%s' ], { cwd: directory, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_GLOBAL: '/dev/null' } }).trim()).toBe('before the run');
        expect(execFileSync('git', [ 'status', '--porcelain' ], { cwd: directory, encoding: 'utf8', env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_GLOBAL: '/dev/null' } })).toBe('');
        expect(execFileSync('git', [ 'rev-parse', '--absolute-git-dir' ], { cwd: directory, encoding: 'utf8' }).trim()).toBe(join(realpathSync(directory), '.git'));
        expect(existsSync(join(repositories, 'run.git'))).toBe(true);
        expect(start.commit).toMatch(/^[\da-f]{40}$/);
    });

    it("diffs every change, whatever the agent's exclude file, .gitignore or attributes say", () => {
        write('src/hidden.ts', 'export const hidden = 1;\n');
        const start = repository().start(directory, []);
        agentGit('init', '--quiet');
        write('.git/info/exclude', 'src/\n');
        write('.gitattributes', '*.ts -diff\n');
        write('src/.gitignore', 'hidden.ts\nunseen.ts\n');
        write('src/greeting.ts', 'export const greeting = "Hi";\n');
        write('src/hidden.ts', 'export const hidden = 2;\n');
        write('src/unseen.ts', 'export const unseen = 3;\n');

        const diff = repository().diffSince(directory, start);

        expect(diff).toContain('+export const greeting = "Hi";');
        expect(diff).toContain('+export const hidden = 2;');
        expect(diff).toContain('+export const unseen = 3;');
        expect(diff).not.toContain('Binary files');
    });

    it("gives git the host's basics only, none of its credentials, and none of the user's configuration", () => {
        const environments: NodeJS.ProcessEnv[] = [];
        const recording: typeof run = (command, args, options) => {
            environments.push(options?.env ?? {});
            return run(command, args, options);
        };
        const recorded = new RunRepository({ run: recording, filesystem: nodeFilesystem(), host, repositories });
        recorded.diffSince(directory, recorded.start(directory, []));

        for (const env of environments) {
            expect(env).toMatchObject({ PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' });
            expect(Object.keys(env)).not.toContain('GH_TOKEN');
        }
        expect(environments.length).toBeGreaterThan(0);
    });

    it('diffs a change only its line endings, or a keyword git would expand, show, whatever the attributes say', () => {
        write('src/crlf.ts', 'one\n');
        write('src/ident.ts', '$Id$\n');
        const start = repository().start(directory, []);
        write('.gitattributes', 'src/crlf.ts text eol=lf\nsrc/ident.ts ident\n');
        write('src/crlf.ts', 'one\r\n');
        write('src/ident.ts', '$Id: hidden change $\n');

        const diff = repository().diffSince(directory, start);

        expect(diff).toContain('+one\r');
        expect(diff).toContain('+$Id: hidden change $');
    });

    it('diffs a file with a NUL byte in it as text, rather than as a binary that differs', () => {
        write('src/greeting.ts', 'one\n');
        const start = repository().start(directory, []);
        write('src/greeting.ts', 'two\u0000hidden\n');

        expect(repository().diffSince(directory, start)).toContain('+two\u0000hidden');
    });

    it("reads none of the user's git attributes either, so the diff is the same whoever makes it", () => {
        const home = join(root, 'home');
        mkdirSync(join(home, '.config', 'git'), { recursive: true });
        // an attribute that --text doesn't undo, which would take a change of line endings out of the diff
        writeFileSync(join(home, '.config', 'git', 'attributes'), '*.ts text eol=lf\n');
        const theirs = new RunRepository({ run, filesystem: nodeFilesystem(), host: { ...host, HOME: home }, repositories });
        const start = theirs.start(directory, []);
        write('src/greeting.ts', 'export const greeting = "Hello";\r\n');

        expect(theirs.diffSince(directory, start)).toContain('+export const greeting = "Hello";\r');
    });

    it('refuses a run whose agent left a repository in its working copy, which would hide the files in it from the diff', () => {
        const start = repository().start(directory, []);
        write('app/new.ts', 'export const app = 1;\n');
        execFileSync('git', [ 'init', '--quiet' ], { cwd: join(directory, 'app'), env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_GLOBAL: '/dev/null' } });

        expect(() => repository().diffSince(directory, start)).toThrow('the agent left a repository in app/.git, which would hide the files in it from the diff');
    });

    it("refuses to start a run whose working copy has a .git already, which only an earlier run's agent could have left in the project, before any git runs", () => {
        const elsewhere = join(root, 'elsewhere.git');
        mkdirSync(elsewhere);
        mkdirSync(join(directory, '.git'));
        const commands: string[] = [];
        const recording: typeof run = (command, args, options) => {
            commands.push(command);
            return run(command, args, options);
        };

        expect(() => new RunRepository({ run: recording, filesystem: nodeFilesystem(), host, repositories }).start(directory, []))
            .toThrow(/ is a \.git, which the working copy has before its run/);
        expect(commands).toEqual([]);
        expect(readdirSync(elsewhere)).toEqual([]);
    });

    describe("gives the pattern rules a run's TypeScript files", () => {

        it('as the run started with them, and those it added lines to as its diff has them, with the lines it added', () => {
            write('src/names.ts', 'export const names = [];\n');
            const start = repository().start(directory, []);
            write('src/greeting.ts', 'export const greeting = "Hello";\nexport const farewell = "Bye";\n');
            write('src/visitor.ts', 'export const visitor = "Ada";\n');
            write('README.md', 'A greeter\n');
            const diff = repository().diffSince(directory, start);

            const change = repository().changeSince(directory, start, diff);

            expect(change.before.map(({ path, content }) => `${ path }: ${ content }`)).toEqual([
                'src/greeting.ts: export const greeting = "Hello";\n',
                'src/names.ts: export const names = [];\n',
            ]);
            expect(change.files.map(({ path, content, addedLines }) => `${ path } ${ [ ...addedLines ].join(',') }: ${ content }`)).toEqual([
                'src/greeting.ts 2: export const greeting = "Hello";\nexport const farewell = "Bye";\n',
                'src/visitor.ts 1: export const visitor = "Ada";\n',
            ]);
        });

        it("as git has them, not through a link the agent left, whose target isn't the run's", () => {
            const start = repository().start(directory, []);
            writeFileSync(join(root, 'secret.ts'), 'export const token = "gho_secret";\n');
            symlinkSync(join(root, 'secret.ts'), join(directory, 'src', 'leaked.ts'));
            const diff = repository().diffSince(directory, start);

            const change = repository().changeSince(directory, start, diff);

            expect(change.files.map(({ path }) => path)).toEqual([]);
            expect(JSON.stringify(change)).not.toContain('gho_secret');
        });

        describe('and the files it touched, for the unchanged paths of a case', () => {

            it('has the files the agent changed, added and deleted, each as how it was touched, whether or not it added a line', () => {
                write('src/old.ts', 'export const old = 1;\n');
                const start = repository().start(directory, []);
                write('src/greeting.ts', 'export const greeting = "Hi";\n');
                write('src/visitor.ts', 'export const visitor = "Ada";\n');
                rmSync(join(directory, 'src', 'old.ts'));

                const { touched } = repository().changeSince(directory, start, repository().diffSince(directory, start));

                expect(touched).toEqual([
                    { path: 'src/greeting.ts', how: 'changed' },
                    { path: 'src/old.ts', how: 'deleted' },
                    { path: 'src/visitor.ts', how: 'added' },
                ]);
            });

            it('has the files whose lines the agent only removed', () => {
                write('src/guard.ts', 'if (x) {}\nif (y) {}\n');
                const start = repository().start(directory, []);
                write('src/guard.ts', 'if (x) {}\n');

                expect(repository().changeSince(directory, start, repository().diffSince(directory, start)).touched).toEqual([ { path: 'src/guard.ts', how: 'changed' } ]);
            });

            it('has the file whose mode the agent changed, and one it moved as a deletion and an addition', () => {
                const start = repository().start(directory, []);
                chmodSync(join(directory, 'package.json'), 0o755);
                renameSync(join(directory, 'src', 'greeting.ts'), join(directory, 'src', 'main.ts'));

                expect(repository().changeSince(directory, start, repository().diffSince(directory, start)).touched).toEqual([
                    { path: 'package.json', how: 'changed' },
                    { path: 'src/greeting.ts', how: 'deleted' },
                    { path: 'src/main.ts', how: 'added' },
                ]);
            });

            it('has the files with names a path listing would quote, as they are named', () => {
                const start = repository().start(directory, []);
                write('src/hello wörld.ts', 'x\n');

                expect(repository().changeSince(directory, start, repository().diffSince(directory, start)).touched).toEqual([ { path: 'src/hello wörld.ts', how: 'added' } ]);
            });

            it('has none for a run that changed nothing, or only what the diff leaves out', () => {
                write('node_modules/x/index.ts', 'export const x = 1;\n');
                const start = repository().start(directory, exclusionsOf({}));
                write('node_modules/x/index.ts', 'export const x = 2;\n');

                expect(repository().changeSince(directory, start, repository().diffSince(directory, start)).touched).toEqual([]);
            });
        });

        describe('and the files it leaves the project with, for the done patterns of a case', () => {

            it('has none, unless it is asked for the files under some paths', () => {
                const start = repository().start(directory, []);
                write('src/visitor.ts', 'export const visitor = "Ada";\n');

                expect(repository().changeSince(directory, start, repository().diffSince(directory, start)).after).toEqual([]);
            });

            it('has the files of any kind under the paths it is asked for, with the lines the change added, none for a file it left alone', () => {
                write('README.md', 'Requires Node.js 20\n');
                write('docs/notes.md', 'notes\n');
                const start = repository().start(directory, []);
                write('README.md', 'Requires Node.js 22\n');
                write('src/visitor.ts', 'export const visitor = "Ada";\n');
                const diff = repository().diffSince(directory, start);

                const { after } = repository().changeSince(directory, start, diff, [ 'README.md', 'src' ]);

                expect(after.map(({ path, content, addedLines }) => `${ path } [${ [ ...addedLines ].join(',') }]: ${ content.trim() }`)).toEqual([
                    'README.md [1]: Requires Node.js 22',
                    'src/greeting.ts []: export const greeting = "Hello";',
                    'src/visitor.ts [1]: export const visitor = "Ada";',
                ]);
            });

            it('does not have a file that is another directory with the same start, or what the diff leaves out', () => {
                write('src-old/a.ts', 'old\n');
                write('reports/index.html', 'report\n');
                const start = repository().start(directory, exclusionsOf({ ignored: [ 'reports/' ] }));
                write('reports/index.html', 'another report\n');

                const { after } = repository().changeSince(directory, start, repository().diffSince(directory, start), [ 'src', 'reports' ]);

                expect(after.map(({ path }) => path)).toEqual([ 'src/greeting.ts' ]);
            });

            it("as git has them, not through a link the agent left, whose target isn't the run's", () => {
                const start = repository().start(directory, []);
                writeFileSync(join(root, 'secret.txt'), 'gho_secret\n');
                symlinkSync(join(root, 'secret.txt'), join(directory, 'src', 'leaked.txt'));

                const change = repository().changeSince(directory, start, repository().diffSince(directory, start), [ 'src' ]);

                expect(change.after.map(({ path }) => path)).toEqual([ 'src/greeting.ts' ]);
                expect(JSON.stringify(change)).not.toContain('gho_secret');
            });

            it('has the files the agent deleted no longer', () => {
                const start = repository().start(directory, []);
                rmSync(join(directory, 'src', 'greeting.ts'));

                expect(repository().changeSince(directory, start, repository().diffSince(directory, start), [ 'src' ]).after).toEqual([]);
            });
        });

        it('leaves out what the diff leaves out, such as node_modules', () => {
            write('node_modules/x/index.ts', 'export const x = 1;\n');
            const start = repository().start(directory, exclusionsOf({}));
            write('node_modules/x/index.ts', 'export const x = 2;\n');
            const diff = repository().diffSince(directory, start);

            const change = repository().changeSince(directory, start, diff);

            expect(change.before.map(({ path }) => path)).toEqual([ 'src/greeting.ts' ]);
            expect(change.files).toEqual([]);
        });
    });

    it('commits as the harness, whoever runs it', () => {
        const start = repository().start(directory, []);

        expect(execFileSync('git', [ '--git-dir', join(repositories, 'run.git'), 'log', '--format=%an <%ae>', start.commit ], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_GLOBAL: '/dev/null' } }).trim()).toBe('skill-evaluator <skill-evaluator@localhost>');
    });
});

describe("what a run's diff leaves out", () => {

    it("is what the harness installed, the agents' own directories and the skills linked for them, and what the project's tests write, each at the top of the working copy", () => {
        const exclusions = exclusionsOf({ ignored: [ 'reports/' ], directories: { JOBS_DIR: 'jobs', RESULTS_DIR: 'job-results' } });

        expect([ ...exclusions ].sort()).toEqual([
            '.agents', '.claude', '.github/skills', '.kiro', 'job-results', 'jobs', 'node_modules', 'package-lock.json', 'reports', 'skills-lock.json',
        ]);
    });

    it("refuses a path that's the working copy itself, or leads out of it, which would leave out everything, or nothing", () => {
        for (const path of [ './', '/', '.', '', '..', 'src/../..', '/etc' ]) {
            expect(() => exclusionsOf({ ignored: [ path ] }), path).toThrow(`a run's diff can't leave out ${ JSON.stringify(path) }, which isn't a path inside the project`);
        }
    });

    it("names each once, and takes a project's paths as paths, not as patterns", () => {
        const exclusions = exclusionsOf({ ignored: [ 'jobs/', 'node_modules', '!keep', '#x', 'a*b' ], directories: { JOBS_DIR: 'jobs' } });

        expect(exclusions.length).toBe(new Set(exclusions).size);
        expect(exclusions).toEqual(expect.arrayContaining([ '!keep', '#x', 'a*b' ]));
    });
});
