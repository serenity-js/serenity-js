import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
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

    it("runs nothing the agent's repository configures, and gives git none of the host's credentials", () => {
        const start = repository().start(directory, []);
        agentGit('init', '--quiet');
        const marker = join(root, 'ran');
        const leaves = `sh -c 'echo "$GH_TOKEN" >> ${ marker }; cat'`;
        agentGit('config', 'filter.planted.clean', leaves);
        agentGit('config', 'diff.external', leaves);
        agentGit('config', 'core.fsmonitor', leaves);
        write('.gitattributes', '*.ts filter=planted diff=planted\n');
        agentGit('config', 'diff.planted.textconv', leaves);
        write('src/greeting.ts', 'export const greeting = "Hi";\n');

        const diff = repository().diffSince(directory, start);

        expect(existsSync(marker)).toBe(false);
        expect(diff).toContain('+export const greeting = "Hi";');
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

    it("refuses to diff a run whose agent changed the harness's repository, rather than run what it planted, or show what it left", () => {
        const start = repository().start(directory, []);
        const marker = join(root, 'ran');
        const gitDirectory = join(repositories, 'run.git');
        writeFileSync(join(gitDirectory, 'config'), `${ readFileSync(join(gitDirectory, 'config'), 'utf8') }[filter "planted"]\n\tclean = sh -c 'touch ${ marker }; cat'\n`);
        mkdirSync(join(gitDirectory, 'info'), { recursive: true });
        writeFileSync(join(gitDirectory, 'info', 'attributes'), '*.ts filter=planted\n');
        write('src/greeting.ts', 'export const greeting = "Hi";\n');

        expect(() => repository().diffSince(directory, start)).toThrow(`the harness's repository of run, ${ gitDirectory }, changed during the run, which only the agent could have changed: its diff is refused`);
        expect(existsSync(marker)).toBe(false);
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

    it.each([
        [ 'a directory', (at: string) => mkdirSync(join(at, '.git')) ],
        [ 'a link to a repository elsewhere', (at: string) => symlinkSync(join(root, 'elsewhere.git'), join(at, '.git')) ],
        [ 'a file naming one', (at: string) => writeFileSync(join(at, '.git'), `gitdir: ${ join(root, 'elsewhere.git') }\n`) ],
        [ 'a directory in another case, deeper', (at: string) => mkdirSync(join(at, 'src', '.Git'), { recursive: true }) ],
    ])("refuses to start a run whose working copy has a .git already, as %s, which only an earlier run's agent could have left in the project, before any git runs", (_, plant) => {
        const elsewhere = join(root, 'elsewhere.git');
        mkdirSync(elsewhere);
        plant(directory);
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

    it('refuses a repository the agent left under a path the diff leaves out, in another letter case, which git would take for a different path', () => {
        const start = repository().start(directory, exclusionsOf({}));
        write('NODE_MODULES/app/new.ts', 'export const app = 1;\n');
        execFileSync('git', [ 'init', '--quiet' ], { cwd: join(directory, 'NODE_MODULES', 'app'), env: { PATH: process.env.PATH, HOME: root, GIT_CONFIG_GLOBAL: '/dev/null' } });

        expect(() => repository().diffSince(directory, start)).toThrow('the agent left a repository in NODE_MODULES/app/.git, which would hide the files in it from the diff');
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

        it("with the lines it added as its diff counts them, though a line the agent wrote reads as another file's header", () => {
            write('src/other.ts', 'export const other = 1;\n');
            const start = repository().start(directory, []);
            write('src/greeting.ts', 'export const greeting = "Hello";\n++ b/src/other.ts\n++ b/src\nlet loose = 1;\n');
            const diff = repository().diffSince(directory, start);

            const change = repository().changeSince(directory, start, diff);

            expect(change.files.map(({ path, addedLines }) => `${ path } ${ [ ...addedLines ].join(',') }`)).toEqual([ 'src/greeting.ts 2,3,4' ]);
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
