// git takes a .git it finds for a repository, such as a clone left in a specs directory's example, whose configuration
// can name a command for git to run: a diff driver's textconv, an fsmonitor, a hook. The harness runs git in a specs
// directory's examples, outside the checks' sandbox, so none of that may reach it, from the specs directory or from
// whoever runs the harness.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { run } from '../src/child-processes.ts';
import { checkReferences, type CheckReferencesArguments } from '../src/commands/check-references.ts';
import { validateSpecs } from '../src/commands/validate.ts';
import { filesIn, gitDirectoryDiff } from '../src/rules.ts';
import { Specs } from '../src/specs.ts';

const FIXTURE = join(import.meta.dirname, 'fixtures', 'specs');

/** A directory example of the made-up specs, with a before/ and an after/, so the harness diffs it with git */
const EXAMPLE = 'rules/const-over-let/n-a/follows-the-project';

/** The git that sets the specs up, given neither the configuration nor the GIT_* variables of whoever runs the specs */
const setUpGit = (args: string[], cwd: string) => execFileSync('git', args, {
    cwd,
    stdio: 'pipe',
    env: { ...Object.fromEntries(Object.entries(process.env).filter(([ name ]) => ! name.startsWith('GIT_'))), GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
});

/**
 * A command, for git's configuration, that leaves a file at `marker` when git runs it, then does what textconv does. It's
 * a script, since git's configuration files take a `;` for the start of a comment.
 */
const leavesMarker = (marker: string): string => {
    const script = `${ marker }.sh`;
    writeFileSync(script, `#!/bin/sh\ntouch "${ marker }"\ncat "$1"\n`, { mode: 0o755 });
    return script;
};

describe('a .git in a specs directory', () => {

    let root: string;
    let specs: string;
    let marker: string;

    beforeEach(() => {
        root = mkdtempSync(join(tmpdir(), 'skill-evaluator-specs-git-'));
        specs = join(root, 'specs');
        marker = join(root, 'git-ran-a-command');
        cpSync(FIXTURE, specs, { recursive: true });

        // the example's directory, made a repository whose configuration runs a command on every diff
        const example = join(specs, EXAMPLE);
        setUpGit([ 'init', '--quiet' ], example);
        setUpGit([ 'config', 'diff.planted.textconv', leavesMarker(marker) ], example);
        writeFileSync(join(example, '.git', 'info', 'attributes'), '* diff=planted\n');
    });
    afterEach(() => rmSync(root, { recursive: true, force: true }));

    const problem = `${ EXAMPLE }/.git is a .git, which a specs directory may not have: git would take it for a repository's, and run what its configuration names`;

    it('is a repository git would run the command of, when it diffs the example as it finds it', () => {
        try {
            run('git', [ 'diff', '--no-index', '--no-ext-diff', '--', 'before', 'after' ], { cwd: join(specs, EXAMPLE), stdio: 'pipe' });
        }
        catch {
            // git exits with 1, since the directories differ
        }

        expect(existsSync(marker)).toBe(true);
    });

    it('is refused by validate, which runs nothing it names', () => {
        expect(() => validateSpecs(specs, () => undefined)).toThrow(`${ specs } has 1 problem:\n  ${ problem }`);
        expect(existsSync(marker)).toBe(false);
    });

    it('is refused by check-references, which runs nothing it names', async () => {
        const args: CheckReferencesArguments = { specs, out: join(root, 'out'), template: '/no-such-template', work: '/no-such-work', unsandboxed: false };

        await expect(checkReferences(args, { sandboxProblems: () => [] })).rejects.toThrow(`${ specs } has 1 problem:\n  ${ problem }`);
        expect(existsSync(marker)).toBe(false);
        expect(existsSync(join(root, 'out'))).toBe(false);
    });

    it("isn't diffed while the specs have one, so no example is given to git", () => {
        const diffed: string[] = [];

        const problems = Specs.read(specs, directory => {
            diffed.push(directory);
            return '';
        }).validate();

        expect(problems).toEqual([ problem ]);
        expect(diffed).toEqual([]);
    });

    it("is refused when it's a file, as a worktree's or a submodule's is, and whatever case its name is in", () => {
        rmSync(join(specs, EXAMPLE, '.git'), { recursive: true });
        writeFileSync(join(specs, 'cases', 'greet-a-visitor', 'expected', '.git'), `gitdir: ${ join(root, 'elsewhere') }\n`);
        mkdirSync(join(specs, 'projects', 'greeter', 'fixture', 'src', '.GIT'), { recursive: true });

        expect(Specs.read(specs, () => '').validate()).toEqual([
            "cases/greet-a-visitor/expected/.git is a .git, which a specs directory may not have: git would take it for a repository's, and run what its configuration names",
            "projects/greeter/fixture/src/.GIT is a .git, which a specs directory may not have: git would take it for a repository's, and run what its configuration names",
        ]);
    });

    it("is refused once, without the .git directories inside it, as a clone's submodules have them", () => {
        mkdirSync(join(specs, EXAMPLE, '.git', 'modules', 'sub', '.git'), { recursive: true });

        expect(Specs.read(specs, () => '').validate()).toEqual([ problem ]);
    });

    it('is allowed beside cases/, rules/ and projects/, where a specs directory that is a clone of its own has it', () => {
        rmSync(join(specs, EXAMPLE, '.git'), { recursive: true });
        setUpGit([ 'init', '--quiet' ], specs);

        expect(Specs.read(specs, gitDirectoryDiff(run)).validate()).toEqual([]);
    });

    it("is refused by the walks over a specs directory's files, rather than read as one of them", () => {
        expect(() => filesIn(join(specs, EXAMPLE))).toThrow(`${ join(specs, EXAMPLE, '.git') } is a .git`);
    });
});

describe('the git that diffs an example', () => {

    let root: string;
    let example: string;
    let marker: string;

    beforeEach(() => {
        root = mkdtempSync(join(tmpdir(), 'skill-evaluator-example-git-'));
        example = join(root, 'example');
        marker = join(root, 'git-ran-a-command');
        mkdirSync(join(example, 'before'), { recursive: true });
        mkdirSync(join(example, 'after'), { recursive: true });
        writeFileSync(join(example, 'before', 'greeting.ts'), "export const greeting = 'Hello';\n");
        writeFileSync(join(example, 'after', 'greeting.ts'), "export const greeting = 'Hello!';\n");
    });
    afterEach(() => {
        vi.unstubAllEnvs();
        rmSync(root, { recursive: true, force: true });
    });

    const added = /^\+export const greeting = 'Hello!';$/m;

    it("doesn't use a repository it finds in the example, even one validate hasn't refused", () => {
        setUpGit([ 'init', '--quiet' ], example);
        setUpGit([ 'config', 'diff.planted.textconv', leavesMarker(marker) ], example);
        writeFileSync(join(example, '.git', 'info', 'attributes'), '* diff=planted\n');

        expect(gitDirectoryDiff(run)(example)).toMatch(added);
        expect(existsSync(marker)).toBe(false);
    });

    it("doesn't use the global configuration of whoever runs the harness", () => {
        const global = join(root, 'gitconfig');
        writeFileSync(join(root, 'attributes'), '* diff=planted\n');
        writeFileSync(global, `[core]\n\tattributesFile = ${ join(root, 'attributes') }\n[diff "planted"]\n\ttextconv = ${ leavesMarker(marker) }\n`);

        vi.stubEnv('GIT_CONFIG_GLOBAL', global);

        expect(gitDirectoryDiff(run)(example)).toMatch(added);
        expect(existsSync(marker)).toBe(false);
    });

    it("doesn't use the configuration GIT_* variables give it, such as a hook's", () => {
        writeFileSync(join(root, 'attributes'), '* diff=planted\n');
        vi.stubEnv('GIT_CONFIG_COUNT', '2');
        vi.stubEnv('GIT_CONFIG_KEY_0', 'core.attributesFile');
        vi.stubEnv('GIT_CONFIG_VALUE_0', join(root, 'attributes'));
        vi.stubEnv('GIT_CONFIG_KEY_1', 'diff.planted.textconv');
        vi.stubEnv('GIT_CONFIG_VALUE_1', leavesMarker(marker));

        expect(gitDirectoryDiff(run)(example)).toMatch(added);
        expect(existsSync(marker)).toBe(false);
    });

    it('tells git to use no repository, none of the GIT_* variables and no configuration files, each on its own', () => {
        const calls: Array<{ args: string[], env: NodeJS.ProcessEnv | undefined }> = [];
        vi.stubEnv('GIT_DIR', join(example, '.git'));
        vi.stubEnv('GIT_CONFIG_PARAMETERS', `'diff.planted.textconv'='${ marker }.sh'`);

        gitDirectoryDiff((command, args, options) => {
            calls.push({ args, env: options?.env });
            return '';
        })(example);

        const [ { args, env } ] = calls;
        const diff = args.indexOf('diff');
        expect(args.slice(0, diff)).toEqual(expect.arrayContaining([ '--git-dir=/dev/null', `--work-tree=${ example }`, 'core.hooksPath=/dev/null', 'core.fsmonitor=false', 'core.attributesFile=/dev/null' ]));
        expect(args.slice(diff)).toEqual(expect.arrayContaining([ '--no-index', '--no-ext-diff', '--no-textconv' ]));
        expect(Object.keys(env!).filter(name => name.startsWith('GIT_')).sort()).toEqual([ 'GIT_CONFIG_GLOBAL', 'GIT_CONFIG_NOSYSTEM', 'GIT_CONFIG_SYSTEM', 'GIT_OPTIONAL_LOCKS', 'GIT_TERMINAL_PROMPT' ]);
        expect(env).toMatchObject({ GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' });
    });

    it('still gives the added lines of a change, and nothing when there is none', () => {
        expect(gitDirectoryDiff(run)(example)).toMatch(added);

        writeFileSync(join(example, 'after', 'greeting.ts'), "export const greeting = 'Hello';\n");
        expect(gitDirectoryDiff(run)(example)).toBe('');
    });
});
